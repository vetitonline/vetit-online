-- Private pet and livestock profiles. Disposable Test only, not a hosted migration.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$' or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required';end if;
end $guard$;
create schema vetit_animals;
revoke all on schema vetit_animals from public,anon,authenticated,service_role;
create role vetit_animals_runtime nologin noinherit nobypassrls;
grant usage on schema vetit_animals,public,auth to vetit_animals_runtime;
grant execute on function auth.uid(),auth.jwt() to vetit_animals_runtime;
create function vetit_animals.member() returns boolean language sql stable set search_path='' as $$
 select auth.uid() is not null and coalesce(auth.jwt()->>'is_anonymous','false')<>'true'
$$;
create function vetit_animals.safe_label(v text) returns boolean language sql immutable set search_path='' as $$
 select coalesce(char_length(v) between 1 and 80 and v=btrim(v) and v !~ '[[:cntrl:]]' and v !~* '(https?:|www[.]|@|[<>]|[0-9][0-9 +().-]{6,}[0-9])',false)
$$;
grant select(id,display_name,slug,is_active) on public.animal_species to vetit_animals_runtime;
create policy animal_profile_active_taxonomy on public.animal_species for select to vetit_animals_runtime using (is_active);
create table vetit_animals.profiles(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.profiles(id) on delete cascade,
 create_key uuid not null,
 name text,
 species_id uuid references public.animal_species(id) on delete restrict,
 profile_kind text,
 animal_count integer,
 sex text,
 breed text,
 birth_month date,
 revision integer not null default 1 check(revision>0),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 deleted_at timestamptz,
 unique(owner_id,create_key),
 check (
  (deleted_at is not null and name is null and species_id is null and profile_kind is null and animal_count is null and sex is null and breed is null and birth_month is null)
  or
  (deleted_at is null and vetit_animals.safe_label(name) and species_id is not null and profile_kind is not null and animal_count is not null and sex is not null
   and (breed is null or vetit_animals.safe_label(breed))
   and ((profile_kind='individual' and animal_count=1 and sex in ('male','female','unknown')
        and (birth_month is null or (birth_month>=date '1900-01-01' and extract(day from birth_month)=1)))
     or (profile_kind='group' and animal_count between 2 and 100000 and sex in ('male','female','mixed','unknown') and birth_month is null)))
 )
);
create index private_animal_profiles_owner on vetit_animals.profiles(owner_id,created_at desc,id desc) where deleted_at is null;
create index private_animal_profiles_rate on vetit_animals.profiles(owner_id,created_at desc);
alter table vetit_animals.profiles enable row level security;
revoke all on vetit_animals.profiles from public,anon,authenticated,service_role;
grant select on vetit_animals.profiles to vetit_animals_runtime;
grant insert(owner_id,create_key,name,species_id,profile_kind,animal_count,sex,breed,birth_month) on vetit_animals.profiles to vetit_animals_runtime;
grant update(name,species_id,profile_kind,animal_count,sex,breed,birth_month,revision,updated_at,deleted_at) on vetit_animals.profiles to vetit_animals_runtime;
create policy private_animal_read on vetit_animals.profiles for select to vetit_animals_runtime using(vetit_animals.member() and owner_id=auth.uid());
create policy private_animal_create on vetit_animals.profiles for insert to vetit_animals_runtime with check (
 vetit_animals.member() and owner_id=auth.uid() and revision=1 and deleted_at is null
 and exists(select 1 from public.animal_species s where s.id=species_id and s.is_active)
);
create policy private_animal_update on vetit_animals.profiles for update to vetit_animals_runtime
 using(vetit_animals.member() and owner_id=auth.uid() and deleted_at is null)
 with check(vetit_animals.member() and owner_id=auth.uid() and (deleted_at is not null or exists(select 1 from public.animal_species s where s.id=species_id and s.is_active)));
create function vetit_animals.fields(r vetit_animals.profiles) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('name',r.name,'speciesId',r.species_id,'profileKind',r.profile_kind,'animalCount',r.animal_count,'sex',r.sex,'breed',r.breed,
  'birthMonth',case when r.birth_month is not null then to_char(r.birth_month,'YYYY-MM') end)
$$;
create function vetit_animals.entry(r vetit_animals.profiles) returns jsonb language sql stable set search_path='' as $$
 select vetit_animals.fields(r)||jsonb_build_object('id',r.id,'revision',r.revision,'createdAt',r.created_at,'updatedAt',r.updated_at,
 'speciesLabel',(select s.display_name from public.animal_species s where s.id=r.species_id and s.is_active))
$$;
create function public.vetit_my_animal_profiles() returns jsonb language plpgsql stable security definer set search_path='' set row_security=on as $$
declare taxa jsonb; entries jsonb;
begin
 if not vetit_animals.member() then return jsonb_build_object('state','restricted');end if;
 with taxonomy as (select id,display_name,slug from public.animal_species where is_active order by display_name,id limit 501)
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',display_name,'slug',slug) order by display_name,id),'[]'::jsonb) into taxa from taxonomy;
 if jsonb_array_length(taxa)>500 then return jsonb_build_object('state','unavailable');end if;
 select coalesce(jsonb_agg(vetit_animals.entry(r) order by r.created_at desc,r.id desc),'[]'::jsonb) into entries
 from vetit_animals.profiles r where r.owner_id=auth.uid() and r.deleted_at is null;
 if jsonb_array_length(entries)>50 then return jsonb_build_object('state','unavailable');end if;
 return jsonb_build_object('state','available','actorId',auth.uid(),'species',taxa,'profiles',entries,'limit',50);
end $$;
create function public.vetit_animal_profile_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' set row_security=on as $$
declare a text:=p_command->>'action'; f jsonb; i uuid; request_key uuid; rev integer; r vetit_animals.profiles%rowtype;
 n text; s uuid; k text; qty integer; sx text; br text; bm text; born date; clean jsonb; actor uuid:=auth.uid();
begin
 if not vetit_animals.member() then return jsonb_build_object('state','restricted');end if;
 if jsonb_typeof(p_command) is distinct from 'object' or a is null or a not in ('create','update','delete') then return jsonb_build_object('state','invalid_request');end if;
 if a='create' then
  if p_command-'action'-'requestId'-'fields'<>'{}'::jsonb then return jsonb_build_object('state','invalid_request');end if;
  request_key:=(p_command->>'requestId')::uuid;if request_key is null then return jsonb_build_object('state','invalid_request');end if;
 else
  if (a='update' and p_command-'action'-'profileId'-'revision'-'fields'<>'{}'::jsonb) or
   (a='delete' and (p_command-'action'-'profileId'-'revision'-'confirmed'<>'{}'::jsonb or p_command->'confirmed' is distinct from 'true'::jsonb)) then return jsonb_build_object('state','invalid_request');end if;
  if jsonb_typeof(p_command->'revision') is distinct from 'number' or (p_command->>'revision')!~'^[1-9][0-9]{0,9}$' then return jsonb_build_object('state','invalid_request');end if;
  i:=(p_command->>'profileId')::uuid;rev:=(p_command->>'revision')::integer;
  if i is null or rev is null or rev not between 1 and 2147483645 then return jsonb_build_object('state','invalid_request');end if;
 end if;
 if a<>'delete' then
  f:=p_command->'fields';
  if jsonb_typeof(f) is distinct from 'object' or not (f ?& array['name','speciesId','profileKind','animalCount','sex','breed','birthMonth'])
   or f-'name'-'speciesId'-'profileKind'-'animalCount'-'sex'-'breed'-'birthMonth'<>'{}'::jsonb
   or jsonb_typeof(f->'name') is distinct from 'string' or jsonb_typeof(f->'speciesId') is distinct from 'string'
   or jsonb_typeof(f->'profileKind') is distinct from 'string' or jsonb_typeof(f->'sex') is distinct from 'string'
   or jsonb_typeof(f->'animalCount') is distinct from 'number' or (f->>'animalCount')!~'^[1-9][0-9]{0,5}$'
   or jsonb_typeof(f->'breed') not in ('string','null') or jsonb_typeof(f->'birthMonth') not in ('string','null') then return jsonb_build_object('state','invalid_request');end if;
  n:=f->>'name';s:=(f->>'speciesId')::uuid;k:=f->>'profileKind';qty:=(f->>'animalCount')::integer;sx:=f->>'sex';br:=f->>'breed';bm:=f->>'birthMonth';
  if bm is not null then
   if bm!~'^[0-9]{4}-(0[1-9]|1[0-2])$' then return jsonb_build_object('state','invalid_request');end if;
   born:=(bm||'-01')::date;
   if born<date '1900-01-01' or born>date_trunc('month',now() at time zone 'Asia/Kolkata')::date then return jsonb_build_object('state','invalid_request');end if;
  end if;
  if not vetit_animals.safe_label(n) or (br is not null and not vetit_animals.safe_label(br)) or s is null
   or not ((k='individual' and qty=1 and sx in ('male','female','unknown')) or (k='group' and qty between 2 and 100000 and sx in ('male','female','mixed','unknown') and born is null))
   then return jsonb_build_object('state','invalid_request');end if;
  clean:=jsonb_build_object('name',n,'speciesId',s,'profileKind',k,'animalCount',qty,'sex',sx,'breed',br,'birthMonth',bm);
 end if;
 -- Per-account lock serialises creation cap and conflicting mutations. No
 -- caller-supplied owner, role override, service access or commerce grants.
 perform pg_advisory_xact_lock(hashtextextended('vetit-animal-profiles:'||actor::text,0));
 if a='create' then
  select * into r from vetit_animals.profiles where owner_id=actor and create_key=request_key;
  if found then
   if r.deleted_at is not null then return jsonb_build_object('state','not_found');end if;
   if r.revision<>1 or vetit_animals.fields(r)<>clean then return jsonb_build_object('state','conflict');end if;
  else
   if not exists(select 1 from public.animal_species where id=s and is_active) then return jsonb_build_object('state','not_available');end if;
   if (select count(*) from vetit_animals.profiles where owner_id=actor and deleted_at is null)>=50
    or (select count(*) from vetit_animals.profiles where owner_id=actor and created_at>=now()-interval '1 day')>=100
    or (select count(*) from vetit_animals.profiles where owner_id=actor)>=1000 then return jsonb_build_object('state','quota');end if;
   insert into vetit_animals.profiles(owner_id,create_key,name,species_id,profile_kind,animal_count,sex,breed,birth_month)
    values(actor,request_key,n,s,k,qty,sx,br,born) returning * into r;
  end if;
 else
  select * into r from vetit_animals.profiles where owner_id=actor and id=i;
  if not found then return jsonb_build_object('state','not_found');end if;
  if r.deleted_at is not null then
   if a='delete' and r.revision=rev+1 then return jsonb_build_object('state','deleted','actorId',actor,'profileId',r.id,'revision',r.revision);end if;
   return jsonb_build_object('state','not_found');
  end if;
  if r.revision<>rev then
   if not (a='update' and r.revision=rev+1 and vetit_animals.fields(r)=clean) then return jsonb_build_object('state','conflict');end if;
  elsif a='delete' then
   -- Retain only an owner-scoped replay tombstone, not animal content.
   update vetit_animals.profiles set name=null,species_id=null,profile_kind=null,animal_count=null,sex=null,breed=null,birth_month=null,
    deleted_at=clock_timestamp(),updated_at=clock_timestamp(),revision=revision+1 where id=i and owner_id=actor returning * into r;
   return jsonb_build_object('state','deleted','actorId',actor,'profileId',r.id,'revision',r.revision);
  else
   if not exists(select 1 from public.animal_species where id=s and is_active) then return jsonb_build_object('state','not_available');end if;
   update vetit_animals.profiles set name=n,species_id=s,profile_kind=k,animal_count=qty,sex=sx,breed=br,birth_month=born,
    revision=revision+1,updated_at=clock_timestamp() where id=i and owner_id=actor returning * into r;
  end if;
 end if;
 return jsonb_build_object('state','saved','actorId',actor,'profileId',r.id,'revision',r.revision,'requestId',case when a='create' then request_key end,'profile',vetit_animals.entry(r));
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then return jsonb_build_object('state','invalid_request');
end $$;
revoke all on all functions in schema vetit_animals from public,anon,authenticated,service_role;
grant execute on all functions in schema vetit_animals to vetit_animals_runtime;
grant create on schema public to vetit_animals_runtime;
alter function public.vetit_my_animal_profiles() owner to vetit_animals_runtime;
alter function public.vetit_animal_profile_command(jsonb) owner to vetit_animals_runtime;
revoke create on schema public from vetit_animals_runtime;
revoke all on function public.vetit_my_animal_profiles(),public.vetit_animal_profile_command(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vetit_my_animal_profiles(),public.vetit_animal_profile_command(jsonb) to authenticated;
commit;
