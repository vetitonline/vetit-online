-- Private user-chosen in-app care reminders. Requires the disposable
-- customer-animal-profiles proposal first. No push, email, SMS or clinical scheduler.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$' or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required';end if;
 if to_regclass('vetit_animals.profiles') is null then raise exception 'Animal profile proposal required';end if;
end $guard$;
create table vetit_animals.reminders(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.profiles(id) on delete cascade,
 profile_id uuid not null references vetit_animals.profiles(id) on delete cascade,
 create_key uuid not null,
 category text,
 label text,
 due_on date,
 repeat_rule text,
 anchor_day smallint,
 status text not null default 'open' check(status in ('open','completed','removed')),
 revision integer not null default 1 check(revision>0),
 last_action text not null default 'create' check(last_action in ('create','update','complete','remove')),
 last_completed_at timestamptz,
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 removed_at timestamptz,
 unique(owner_id,create_key),
 check ((status='removed' and removed_at is not null and category is null and label is null and due_on is null and repeat_rule is null and anchor_day is null and last_completed_at is null)
 or (status in ('open','completed') and removed_at is null and category is not null and category in ('vet_visit','grooming','food_stock','routine_care','other')
  and (label is null or vetit_animals.safe_label(label)) and due_on is not null and due_on between date '1900-01-01' and date '2100-12-31'
  and repeat_rule is not null and repeat_rule in ('none','daily','weekly','monthly') and anchor_day is not null and anchor_day between 1 and 31
  and (status<>'completed' or (repeat_rule='none' and last_completed_at is not null))))
);
create index animal_reminders_owner_date on vetit_animals.reminders(owner_id,status,due_on,id) where status<>'removed';
create index animal_reminders_profile on vetit_animals.reminders(profile_id);
create index animal_reminders_rate on vetit_animals.reminders(owner_id,created_at);
alter table vetit_animals.reminders enable row level security;
revoke all on vetit_animals.reminders from public,anon,authenticated,service_role;
grant select on vetit_animals.reminders to vetit_animals_runtime;
grant insert(owner_id,profile_id,create_key,category,label,due_on,repeat_rule,anchor_day) on vetit_animals.reminders to vetit_animals_runtime;
grant update(profile_id,category,label,due_on,repeat_rule,anchor_day,status,revision,last_action,last_completed_at,updated_at,removed_at),delete on vetit_animals.reminders to vetit_animals_runtime;
create policy reminders_read on vetit_animals.reminders for select to vetit_animals_runtime using (vetit_animals.member() and owner_id=auth.uid());
create policy reminders_create on vetit_animals.reminders for insert to vetit_animals_runtime with check (
 vetit_animals.member() and owner_id=auth.uid() and status='open' and revision=1 and last_action='create'
 and exists(select 1 from vetit_animals.profiles p where p.id=profile_id and p.owner_id=auth.uid() and p.deleted_at is null)
);
create policy reminders_change on vetit_animals.reminders for update to vetit_animals_runtime
 using(vetit_animals.member() and owner_id=auth.uid() and status<>'removed' and exists(select 1 from vetit_animals.profiles p where p.id=profile_id and p.owner_id=auth.uid() and p.deleted_at is null))
 with check(vetit_animals.member() and owner_id=auth.uid() and exists(select 1 from vetit_animals.profiles p where p.id=profile_id and p.owner_id=auth.uid() and p.deleted_at is null));
-- Removing an animal erases all linked reminders, including replay tombstones.
-- Same per-owner advisory lock as profile commands serialises writes/removal.
create policy reminders_cleanup on vetit_animals.reminders for delete to vetit_animals_runtime using (
 vetit_animals.member() and owner_id=auth.uid() and exists(select 1 from vetit_animals.profiles p where p.id=profile_id and p.owner_id=auth.uid() and p.deleted_at is not null)
);
create function vetit_animals.cleanup_removed_profile() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if old.deleted_at is null and new.deleted_at is not null then
  delete from vetit_animals.reminders where profile_id=new.id and owner_id=new.owner_id;
 end if;
 return new;
end $$;
create trigger cleanup_removed_animal_reminders after update of deleted_at on vetit_animals.profiles for each row execute function vetit_animals.cleanup_removed_profile();

create function vetit_animals.reminder_today() returns date language sql stable set search_path='' as $$
 select (now() at time zone 'Asia/Kolkata')::date
$$;
create function vetit_animals.reminder_next(due date,rule text,anchor integer,today date) returns date language plpgsql immutable set search_path='' as $$
declare base date:=greatest(due,today); m date; candidate date;
begin
 if rule='daily' then return base+1;
 elsif rule='weekly' then return due+7*((base-due)/7+1);
 elsif rule='monthly' then
  m:=date_trunc('month',base::timestamp)::date;
  candidate:=m+least(anchor,extract(day from (m+interval '1 month'-interval '1 day'))::integer)-1;
  if candidate<=base then
   m:=(m+interval '1 month')::date;
   candidate:=m+least(anchor,extract(day from (m+interval '1 month'-interval '1 day'))::integer)-1;
  end if;
  return candidate;
 end if;
 return null;
end $$;
create function vetit_animals.reminder_fields(r vetit_animals.reminders) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('profileId',r.profile_id,'category',r.category,'label',r.label,'dueOn',r.due_on,'repeat',r.repeat_rule)
$$;
create function vetit_animals.reminder_entry(r vetit_animals.reminders) returns jsonb language sql stable set search_path='' as $$
 select vetit_animals.reminder_fields(r)||jsonb_build_object('id',r.id,'status',r.status,'revision',r.revision,'lastCompletedAt',r.last_completed_at,'createdAt',r.created_at,'updatedAt',r.updated_at)
$$;
create function public.vetit_my_animal_reminders() returns jsonb language plpgsql stable security definer set search_path='' set row_security=on as $$
declare today date:=vetit_animals.reminder_today(); animals jsonb; tasks jsonb;
begin
 if not vetit_animals.member() then return jsonb_build_object('state','restricted');end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'profileKind',p.profile_kind,'animalCount',p.animal_count) order by p.created_at desc,p.id desc),'[]'::jsonb) into animals
 from vetit_animals.profiles p where p.owner_id=auth.uid() and p.deleted_at is null;
 select coalesce(jsonb_agg(vetit_animals.reminder_entry(r) order by (r.status='completed'),r.due_on,r.id),'[]'::jsonb) into tasks
 from vetit_animals.reminders r join vetit_animals.profiles p on p.id=r.profile_id and p.owner_id=r.owner_id and p.deleted_at is null
 where r.owner_id=auth.uid() and r.status<>'removed';
 if jsonb_array_length(animals)>50 or jsonb_array_length(tasks)>200 then return jsonb_build_object('state','unavailable');end if;
 return jsonb_build_object('state','available','actorId',auth.uid(),'today',today,'maxDate',(today+interval '5 years')::date,'profiles',animals,'reminders',tasks,'limit',200);
end $$;
create function public.vetit_animal_reminder_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' set row_security=on as $$
declare a text:=p_command->>'action'; f jsonb; i uuid; request_key uuid; rev integer; r vetit_animals.reminders%rowtype;
 profile uuid; cat text; lbl text; due date; rule text; clean jsonb; next_due date; actor uuid:=auth.uid(); today date:=vetit_animals.reminder_today(); result_state text:='saved';
begin
 if not vetit_animals.member() then return jsonb_build_object('state','restricted');end if;
 if jsonb_typeof(p_command) is distinct from 'object' or a is null or a not in ('create','update','complete','remove') then return jsonb_build_object('state','invalid_request');end if;
 if a='create' then
  if p_command-'action'-'requestId'-'fields'<>'{}'::jsonb then return jsonb_build_object('state','invalid_request');end if;
  request_key:=(p_command->>'requestId')::uuid;if request_key is null then return jsonb_build_object('state','invalid_request');end if;
 else
  if (a='update' and p_command-'action'-'reminderId'-'revision'-'fields'<>'{}'::jsonb) or
   (a in ('complete','remove') and (p_command-'action'-'reminderId'-'revision'-'confirmed'<>'{}'::jsonb or p_command->'confirmed' is distinct from 'true'::jsonb))
   then return jsonb_build_object('state','invalid_request');end if;
  if jsonb_typeof(p_command->'revision') is distinct from 'number' or (p_command->>'revision')!~'^[1-9][0-9]{0,9}$' then return jsonb_build_object('state','invalid_request');end if;
  i:=(p_command->>'reminderId')::uuid;rev:=(p_command->>'revision')::integer;
  if i is null or rev is null or rev not between 1 and 2147483645 then return jsonb_build_object('state','invalid_request');end if;
 end if;
 if a in ('create','update') then
  f:=p_command->'fields';
  if jsonb_typeof(f) is distinct from 'object' or not (f ?& array['profileId','category','label','dueOn','repeat']) or f-'profileId'-'category'-'label'-'dueOn'-'repeat'<>'{}'::jsonb
   or jsonb_typeof(f->'profileId') is distinct from 'string' or jsonb_typeof(f->'category') is distinct from 'string'
   or jsonb_typeof(f->'dueOn') is distinct from 'string' or jsonb_typeof(f->'repeat') is distinct from 'string'
   or jsonb_typeof(f->'label') not in ('string','null') or (f->>'dueOn')!~'^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
   then return jsonb_build_object('state','invalid_request');end if;
  profile:=(f->>'profileId')::uuid;cat:=f->>'category';lbl:=f->>'label';due:=(f->>'dueOn')::date;rule:=f->>'repeat';
  if profile is null or cat not in ('vet_visit','grooming','food_stock','routine_care','other') or rule not in ('none','daily','weekly','monthly')
   or (lbl is not null and not vetit_animals.safe_label(lbl)) or due not between date '1900-01-01' and date '2100-12-31'
   then return jsonb_build_object('state','invalid_request');end if;
  clean:=jsonb_build_object('profileId',profile,'category',cat,'label',lbl,'dueOn',due,'repeat',rule);
 end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-animal-profiles:'||actor::text,0));
 if a='create' then
  if not exists(select 1 from vetit_animals.profiles p where p.id=profile and p.owner_id=actor and p.deleted_at is null) then return jsonb_build_object('state','not_found');end if;
  select * into r from vetit_animals.reminders where owner_id=actor and create_key=request_key;
  if found then
   if r.status='removed' then return jsonb_build_object('state','not_found');end if;
   if r.revision<>1 or vetit_animals.reminder_fields(r)<>clean then return jsonb_build_object('state','conflict');end if;
  else
   if due<today or due>(today+interval '5 years')::date then return jsonb_build_object('state','invalid_request');end if;
   if (select count(*) from vetit_animals.reminders where owner_id=actor and status='open')>=100
    or (select count(*) from vetit_animals.reminders where owner_id=actor and status<>'removed')>=200
    or (select count(*) from vetit_animals.reminders where owner_id=actor and created_at>=now()-interval '1 day')>=100
    or (select count(*) from vetit_animals.reminders where owner_id=actor)>=2000 then return jsonb_build_object('state','quota');end if;
   insert into vetit_animals.reminders(owner_id,profile_id,create_key,category,label,due_on,repeat_rule,anchor_day)
    values(actor,profile,request_key,cat,lbl,due,rule,extract(day from due)::integer) returning * into r;
  end if;
 else
  select * into r from vetit_animals.reminders where owner_id=actor and id=i;
  if not found or not exists(select 1 from vetit_animals.profiles p where p.id=r.profile_id and p.owner_id=actor and p.deleted_at is null) then return jsonb_build_object('state','not_found');end if;
  if r.status='removed' then
   if a='remove' and r.revision=rev+1 then return jsonb_build_object('state','removed','actorId',actor,'reminderId',r.id,'revision',r.revision);end if;
   return jsonb_build_object('state','not_found');
  end if;
  if r.revision<>rev then
   if a='update' and r.revision=rev+1 and r.last_action='update' and vetit_animals.reminder_fields(r)=clean then null;
   elsif a='complete' and r.revision=rev+1 and r.last_action='complete' then result_state:=case when r.status='completed' then 'completed' else 'rescheduled' end;
   else return jsonb_build_object('state','conflict');end if;
  elsif a='remove' then
   update vetit_animals.reminders set category=null,label=null,due_on=null,repeat_rule=null,anchor_day=null,last_completed_at=null,status='removed',removed_at=clock_timestamp(),
    revision=revision+1,last_action='remove',updated_at=clock_timestamp() where id=i and owner_id=actor returning * into r;
   return jsonb_build_object('state','removed','actorId',actor,'reminderId',r.id,'revision',r.revision);
  elsif r.status<>'open' then return jsonb_build_object('state','conflict');
  elsif a='update' then
   if not exists(select 1 from vetit_animals.profiles p where p.id=profile and p.owner_id=actor and p.deleted_at is null) then return jsonb_build_object('state','not_found');end if;
   if due<>r.due_on and (due<today or due>(today+interval '5 years')::date) then return jsonb_build_object('state','invalid_request');end if;
   update vetit_animals.reminders set profile_id=profile,category=cat,label=lbl,due_on=due,repeat_rule=rule,
    anchor_day=case when due=r.due_on and rule=r.repeat_rule then r.anchor_day else extract(day from due)::integer end,
    revision=revision+1,last_action='update',updated_at=clock_timestamp() where id=i and owner_id=actor returning * into r;
  elsif a='complete' then
   if r.repeat_rule='none' then
    result_state:='completed';
    update vetit_animals.reminders set status='completed',last_completed_at=clock_timestamp(),revision=revision+1,last_action='complete',updated_at=clock_timestamp() where id=i and owner_id=actor returning * into r;
   else
    next_due:=vetit_animals.reminder_next(r.due_on,r.repeat_rule,r.anchor_day,today);
    if next_due is null or next_due>date '2100-12-31' then return jsonb_build_object('state','not_available');end if;
    result_state:='rescheduled';
    update vetit_animals.reminders set due_on=next_due,last_completed_at=clock_timestamp(),revision=revision+1,last_action='complete',updated_at=clock_timestamp() where id=i and owner_id=actor returning * into r;
   end if;
  end if;
 end if;
 return jsonb_build_object('state',result_state,'actorId',actor,'reminderId',r.id,'revision',r.revision,'requestId',case when a='create' then request_key end,'reminder',vetit_animals.reminder_entry(r));
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then return jsonb_build_object('state','invalid_request');
end $$;
revoke all on function vetit_animals.cleanup_removed_profile(),vetit_animals.reminder_today(),vetit_animals.reminder_next(date,text,integer,date),vetit_animals.reminder_fields(vetit_animals.reminders),vetit_animals.reminder_entry(vetit_animals.reminders) from public,anon,authenticated,service_role;
grant execute on function vetit_animals.cleanup_removed_profile(),vetit_animals.reminder_today(),vetit_animals.reminder_next(date,text,integer,date),vetit_animals.reminder_fields(vetit_animals.reminders),vetit_animals.reminder_entry(vetit_animals.reminders) to vetit_animals_runtime;
grant create on schema public to vetit_animals_runtime;
alter function public.vetit_my_animal_reminders() owner to vetit_animals_runtime;
alter function public.vetit_animal_reminder_command(jsonb) owner to vetit_animals_runtime;
revoke create on schema public from vetit_animals_runtime;
revoke all on function public.vetit_my_animal_reminders(),public.vetit_animal_reminder_command(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vetit_my_animal_reminders(),public.vetit_animal_reminder_command(jsonb) to authenticated;
commit;
