-- Unapplied disposable-loopback proposal. Private staff intake, NOT publication.
begin;
do $guard$ begin
 if current_database() <> 'vetit_directory_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback directory database required';end if;
end $guard$;
create schema vetit_directory_intake;
revoke all on schema vetit_directory_intake from public,anon,authenticated;
create role vetit_directory_writer nologin noinherit nobypassrls;
grant usage on schema vetit_directory_intake,auth to vetit_directory_writer;
grant execute on function auth.uid(),auth.jwt() to vetit_directory_writer;
create table vetit_directory_intake.records(
 request_id uuid primary key,
 actor_id uuid not null,
 batch_fingerprint text not null check(batch_fingerprint ~ '^[0-9a-f]{64}$'),
 row_number integer not null check(row_number between 1 and 500),
 candidate_fingerprint text not null unique check(candidate_fingerprint ~ '^[0-9a-f]{64}$'),
 candidate jsonb not null check(jsonb_typeof(candidate)='object' and octet_length(candidate::text)<=8192),
 created_at timestamptz not null default clock_timestamp(),
 unique(batch_fingerprint,row_number)
);
alter table vetit_directory_intake.records enable row level security;
revoke all on vetit_directory_intake.records from public,anon,authenticated;
grant select on vetit_directory_intake.records to vetit_directory_writer;
grant insert(request_id,actor_id,batch_fingerprint,row_number,candidate_fingerprint,candidate) on vetit_directory_intake.records to vetit_directory_writer;
create policy directory_staff_read on vetit_directory_intake.records for select to vetit_directory_writer
 using(auth.uid() is not null and coalesce(auth.jwt()->'app_metadata'->'vetit_admin'='true'::jsonb,false));
create policy directory_staff_insert on vetit_directory_intake.records for insert to vetit_directory_writer
 with check(actor_id=auth.uid() and coalesce(auth.jwt()->'app_metadata'->'vetit_admin'='true'::jsonb,false));
create function vetit_directory_intake.is_admin() returns boolean language sql stable security invoker set search_path='' as $$
 select auth.uid() is not null and coalesce(auth.jwt()->'app_metadata'->'vetit_admin'='true'::jsonb,false)
$$;
create function vetit_directory_intake.project(r vetit_directory_intake.records) returns jsonb
 language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('scope','private-intake-only','requestId',r.request_id,'savedBy',r.actor_id,
 'batchFingerprint',r.batch_fingerprint,'rowNumber',r.row_number,'candidateFingerprint',r.candidate_fingerprint,
 'candidate',r.candidate,'savedAt',r.created_at,'published',false,'ownershipVerified',false,'bookingEnabled',false)
$$;
revoke all on function vetit_directory_intake.is_admin(),vetit_directory_intake.project(vetit_directory_intake.records) from public,anon,authenticated;
grant execute on function vetit_directory_intake.is_admin(),vetit_directory_intake.project(vetit_directory_intake.records) to vetit_directory_writer;

-- A reviewed candidate is still an unverified private intake record. Explicit
-- strict fields prevent smuggling prices, state transitions, reviews or credentials.
create function vetit_directory_intake.valid_candidate(c jsonb) returns boolean
 language plpgsql stable security invoker set search_path='' as $$
declare k text; checked date;
begin
 if c is null or jsonb_typeof(c)<>'object' or octet_length(c::text)>8192 then return false; end if;
 if not (c ?& array['name','category','city','state','countryCode','businessPhone','website','sourceUrl','sourceType','checkedOn','reuseBasis'])
 or (select count(*) from jsonb_object_keys(c))<>11 then return false; end if;
 foreach k in array array['name','category','city','state','countryCode','sourceUrl','sourceType','checkedOn','reuseBasis'] loop
  if jsonb_typeof(c->k) is distinct from 'string' or length(btrim(c->>k))<1 or (c->>k) ~ '[[:cntrl:]]' then return false; end if;
 end loop;
 if length(c->>'name')>160 or length(c->>'city')>100 or length(c->>'state')>100 or c->>'countryCode'<>'IN'
 or c->>'category' not in ('veterinary-clinic','animal-hospital','grooming','daycare','boarding','dog-walking','pet-training','livestock-veterinary')
 or c->>'sourceType' not in ('business-website','business-provided','licensed-feed')
 or c->>'reuseBasis' not in ('business-authorised','license-reviewed')
 or length(c->>'sourceUrl')>2048 or (c->>'sourceUrl') !~ '^https://[A-Za-z0-9.-]+\.[A-Za-z0-9.-]+(/[^?#[:space:]]*)?$'
 or (c->>'checkedOn') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return false; end if;
 begin checked:=(c->>'checkedOn')::date;
 exception when invalid_datetime_format or datetime_field_overflow then return false; end;
 if to_char(checked,'YYYY-MM-DD')<>c->>'checkedOn' or checked>current_date then return false; end if;
 if jsonb_typeof(c->'businessPhone') not in ('null','string') or jsonb_typeof(c->'website') not in ('null','string') then return false; end if;
 if c->>'businessPhone' is null and c->>'website' is null then return false;end if;
 if c->>'businessPhone' is not null and (c->>'businessPhone') !~ '^\+91[1-9][0-9]{9}$' then return false;end if;
 if c->>'website' is not null and (length(c->>'website')>2048 or (c->>'website') !~ '^https://[A-Za-z0-9.-]+\.[A-Za-z0-9.-]+(/[^?#[:space:]]*)?$') then return false;end if;
 return true;
end $$;
revoke all on function vetit_directory_intake.valid_candidate(jsonb) from public,anon,authenticated;
grant execute on function vetit_directory_intake.valid_candidate(jsonb) to vetit_directory_writer;

-- Definer routines live in the unexposed schema and use a no-login role with
-- only SELECT/INSERT on this table. Public wrappers are security invoker.
create function vetit_directory_intake.save_record(p_expected_actor uuid,p_request_id uuid,p_batch text,p_row integer,p_fingerprint text,p_candidate jsonb,p_confirmed boolean) returns jsonb
 language plpgsql security definer set search_path='' set row_security=on as $$
declare r vetit_directory_intake.records%rowtype;
begin
 if not vetit_directory_intake.is_admin() or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if p_request_id is null or p_batch is null or p_batch !~ '^[0-9a-f]{64}$' or p_row is null or p_row not between 1 and 500
 or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' or p_confirmed is distinct from true
 or not vetit_directory_intake.valid_candidate(p_candidate) then return jsonb_build_object('state','invalid_request');end if;
 insert into vetit_directory_intake.records(request_id,actor_id,batch_fingerprint,row_number,candidate_fingerprint,candidate)
 values(p_request_id,auth.uid(),p_batch,p_row,p_fingerprint,p_candidate)
 on conflict do nothing returning * into r;
 if not found then
  select * into r from vetit_directory_intake.records where request_id=p_request_id;
  if not found or r.actor_id is distinct from auth.uid() or r.batch_fingerprint is distinct from p_batch or r.row_number is distinct from p_row
  or r.candidate_fingerprint is distinct from p_fingerprint or r.candidate is distinct from p_candidate then return jsonb_build_object('state','conflict');end if;
 end if;
 return jsonb_build_object('state','recorded','item',vetit_directory_intake.project(r));
end $$;
create function vetit_directory_intake.read_record(p_request_id uuid) returns jsonb
 language plpgsql stable security definer set search_path='' set row_security=on as $$
declare r vetit_directory_intake.records%rowtype;
begin
 if not vetit_directory_intake.is_admin() then return jsonb_build_object('state','restricted');end if;
 select * into r from vetit_directory_intake.records where request_id=p_request_id;
 if not found then return jsonb_build_object('state','not_found');end if;
 return jsonb_build_object('state','available','item',vetit_directory_intake.project(r));
end $$;
grant create on schema vetit_directory_intake to vetit_directory_writer;
alter function vetit_directory_intake.save_record(uuid,uuid,text,integer,text,jsonb,boolean) owner to vetit_directory_writer;
alter function vetit_directory_intake.read_record(uuid) owner to vetit_directory_writer;
revoke create on schema vetit_directory_intake from vetit_directory_writer;
revoke all on function vetit_directory_intake.save_record(uuid,uuid,text,integer,text,jsonb,boolean),vetit_directory_intake.read_record(uuid) from public,anon,authenticated;
grant usage on schema vetit_directory_intake to authenticated;
grant execute on function vetit_directory_intake.save_record(uuid,uuid,text,integer,text,jsonb,boolean),vetit_directory_intake.read_record(uuid) to authenticated;
create function public.vetit_admin_record_directory_intake(p_expected_actor uuid,p_request_id uuid,p_batch text,p_row integer,p_fingerprint text,p_candidate jsonb,p_confirmed boolean) returns jsonb
 language sql security invoker set search_path='' as $$
 select vetit_directory_intake.save_record(p_expected_actor,p_request_id,p_batch,p_row,p_fingerprint,p_candidate,p_confirmed)
$$;
create function public.vetit_admin_directory_intake(p_request_id uuid) returns jsonb
 language sql stable security invoker set search_path='' as $$
 select vetit_directory_intake.read_record(p_request_id)
$$;
revoke all on function public.vetit_admin_record_directory_intake(uuid,uuid,text,integer,text,jsonb,boolean),public.vetit_admin_directory_intake(uuid) from public,anon,authenticated;
grant execute on function public.vetit_admin_record_directory_intake(uuid,uuid,text,integer,text,jsonb,boolean),public.vetit_admin_directory_intake(uuid) to authenticated;
commit;
