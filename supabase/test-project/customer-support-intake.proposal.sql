-- Disposable Test proposal only; no hosted migration or contact delivery.
begin;
do $guard$ begin
 if current_database()<>'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback database required'; end if;
end $guard$;
create schema vetit_support_intake;
revoke all on schema vetit_support_intake from public,anon,authenticated;
create role vetit_support_writer nologin noinherit nobypassrls;
grant usage on schema vetit_support_intake,public,auth to vetit_support_writer;
grant execute on function auth.uid(),auth.jwt() to vetit_support_writer;
create table vetit_support_intake.cases(
 case_id uuid primary key default gen_random_uuid(),
 account_id uuid not null,
 client_request_id uuid not null,
 topic text not null check(topic in ('order','delivery','payment','appointment','account','listing','other')),
 message text not null check(char_length(message) between 10 and 500 and message=btrim(message) and message !~ '[[:cntrl:]]' and message !~ ('['||chr(127)||'-'||chr(159)||']')),
 created_at timestamptz not null default clock_timestamp(),
 unique(account_id,client_request_id)
);
alter table vetit_support_intake.cases enable row level security;
revoke all on vetit_support_intake.cases from public,anon,authenticated;
grant select on vetit_support_intake.cases to vetit_support_writer;
grant insert(account_id,client_request_id,topic,message) on vetit_support_intake.cases to vetit_support_writer;
create policy support_read on vetit_support_intake.cases for select to vetit_support_writer
 using(account_id=(select auth.uid()) or coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false));
create policy support_write on vetit_support_intake.cases for insert to vetit_support_writer
 with check(account_id=(select auth.uid()));
create index support_owner_recent on vetit_support_intake.cases(account_id,created_at desc,case_id desc);
create index support_queue on vetit_support_intake.cases(created_at,case_id);
-- A separate narrowly privileged role can append staff updates, not alter
-- the original submission or another update. The chain enforces legal transitions.
create role vetit_support_staff nologin noinherit nobypassrls;
grant usage on schema vetit_support_intake,public,auth to vetit_support_staff;
grant execute on function auth.uid(),auth.jwt() to vetit_support_staff;
grant select(case_id,account_id) on vetit_support_intake.cases to vetit_support_staff;
create policy support_staff_case_read on vetit_support_intake.cases for select to vetit_support_staff
 using(coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false));
create table vetit_support_intake.case_events(
 event_id uuid primary key default gen_random_uuid(),
 case_id uuid not null references vetit_support_intake.cases(case_id),
 generation integer not null check(generation>=1),
 previous_event_id uuid,
 previous_generation integer generated always as (generation-1) stored,
 previous_status text,
 status text not null check(status in ('acknowledged','escalated','resolved','customer_replied','reopened')),
 actor_id uuid not null,
 message text not null check(char_length(message) between 10 and 500 and message=btrim(message) and message !~ '[[:cntrl:]]' and message !~ ('['||chr(127)||'-'||chr(159)||']')),
 created_at timestamptz not null default clock_timestamp(),
 unique(case_id,generation),
 unique(case_id,event_id,generation,status),
 foreign key(case_id,previous_event_id,previous_generation,previous_status) references vetit_support_intake.case_events(case_id,event_id,generation,status),
 check((generation=1 and previous_event_id is null and previous_status is null) or (generation>1 and previous_event_id is not null and previous_status is not null)),
 check(case when previous_status is null then status in ('acknowledged','escalated')
            when previous_status='acknowledged' then status in ('escalated','resolved','customer_replied')
            when previous_status='escalated' then status in ('resolved','customer_replied')
            when previous_status='resolved' then status='reopened'
            when previous_status='customer_replied' then status in ('acknowledged','escalated','resolved')
            when previous_status='reopened' then status in ('acknowledged','escalated') else false end)
);
create index support_customer_event_recent on vetit_support_intake.case_events(case_id,created_at desc) where status in ('customer_replied','reopened');
alter table vetit_support_intake.case_events enable row level security;
revoke all on vetit_support_intake.case_events from public,anon,authenticated;
grant select on vetit_support_intake.case_events to vetit_support_staff;
grant select(case_id,event_id,status,created_at,message,generation) on vetit_support_intake.case_events to vetit_support_writer;
grant insert(case_id,generation,previous_event_id,previous_status,status,actor_id,message) on vetit_support_intake.case_events to vetit_support_staff;
create policy support_event_read on vetit_support_intake.case_events for select to vetit_support_staff,vetit_support_writer
 using(exists(select 1 from vetit_support_intake.cases c where c.case_id=case_events.case_id
 and (c.account_id=(select auth.uid()) or coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false))));
create policy support_event_write on vetit_support_intake.case_events for insert to vetit_support_staff
 with check(status in ('acknowledged','escalated','resolved') and actor_id=(select auth.uid()) and coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false)
 and exists(select 1 from vetit_support_intake.cases c where c.case_id=case_events.case_id and c.account_id<>(select auth.uid())));
-- Internal case ownership is an independent, immutable staff-only ledger.
-- No caller can select another assignee. Supervisors may release a stranded
-- claim, not assign it to an arbitrary identity. Case status and ownership
-- use the same advisory lock; ownership survives resolution until released.
create role vetit_support_assigner nologin noinherit nobypassrls;
grant usage on schema vetit_support_intake,public,auth to vetit_support_assigner;
grant execute on function auth.uid(),auth.jwt() to vetit_support_assigner;
grant select(case_id,account_id) on vetit_support_intake.cases to vetit_support_assigner;
create policy support_assigner_case_read on vetit_support_intake.cases for select to vetit_support_assigner
 using(coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false));
grant select(case_id,generation,status) on vetit_support_intake.case_events to vetit_support_assigner;
create policy support_assigner_event_read on vetit_support_intake.case_events for select to vetit_support_assigner
 using(coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false));
create table vetit_support_intake.assignment_events(
 case_id uuid not null references vetit_support_intake.cases(case_id),
 generation integer not null check(generation>=1),
 previous_generation integer generated always as (nullif(generation-1,0)) stored,
 action text not null check(action in ('claim','release','supervisor_release')),
 assignee uuid,
 actor_id uuid not null,
 reason text,
 created_at timestamptz not null default clock_timestamp(),
 primary key(case_id,generation),
 foreign key(case_id,previous_generation) references vetit_support_intake.assignment_events(case_id,generation),
 check((action='claim' and assignee is not null and assignee=actor_id and reason is null)
    or (action='release' and assignee is null and reason is null)
    or (action='supervisor_release' and assignee is null and reason is not null and char_length(reason) between 10 and 500
       and reason=btrim(reason) and reason !~ '[[:cntrl:]]' and reason !~ ('['||chr(127)||'-'||chr(159)||']')))
);
alter table vetit_support_intake.assignment_events enable row level security;
revoke all on vetit_support_intake.assignment_events from public,anon,authenticated;
grant select(case_id,generation,assignee) on vetit_support_intake.assignment_events to vetit_support_writer,vetit_support_staff;
grant select on vetit_support_intake.assignment_events to vetit_support_assigner;
grant insert(case_id,generation,action,assignee,actor_id,reason) on vetit_support_intake.assignment_events to vetit_support_assigner;
create policy support_assignment_read on vetit_support_intake.assignment_events for select to vetit_support_writer,vetit_support_staff,vetit_support_assigner
 using(coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false));
create policy support_assignment_append on vetit_support_intake.assignment_events for insert to vetit_support_assigner
 with check(actor_id=(select auth.uid()) and coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false)
  and (action<>'supervisor_release' or coalesce((select auth.jwt()->'app_metadata'->>'vetit_support_supervisor')='true',false))
  and exists(select 1 from vetit_support_intake.cases c where c.case_id=assignment_events.case_id and c.account_id<>(select auth.uid())));
-- The staff status writer may append only while its caller owns the latest claim.
drop policy support_event_write on vetit_support_intake.case_events;
create policy support_event_write on vetit_support_intake.case_events for insert to vetit_support_staff
 with check(status in ('acknowledged','escalated','resolved') and actor_id=(select auth.uid()) and coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false)
 and exists(select 1 from vetit_support_intake.cases c where c.case_id=case_events.case_id and c.account_id<>(select auth.uid()))
 and (select a.assignee from vetit_support_intake.assignment_events a where a.case_id=case_events.case_id order by a.generation desc limit 1)=(select auth.uid()));
-- Only a relative ownership label and version leave the ledger.
create function vetit_support_intake.assignment_view(p_case_id uuid) returns jsonb
language sql stable security invoker set search_path='' set row_security=on as $$
 select jsonb_build_object('version',coalesce(a.generation,0),'ownership',case when a.assignee is null then 'unassigned' when a.assignee=auth.uid() then 'mine' else 'other' end)
 from (select 1) x left join lateral (select generation,assignee from vetit_support_intake.assignment_events where case_id=p_case_id order by generation desc limit 1) a on true
$$;
revoke all on function vetit_support_intake.assignment_view(uuid) from public,anon,authenticated;
grant execute on function vetit_support_intake.assignment_view(uuid) to vetit_support_writer;
create function public.vetit_staff_assign_support_case(p_case_id uuid,p_expected_assignment_version integer,p_action text,p_reason text default null) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare subject uuid; prior vetit_support_intake.assignment_events%rowtype; result vetit_support_intake.assignment_events%rowtype; current_version integer; latest_status text;
begin
 if auth.uid() is null or not coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false) then return jsonb_build_object('state','restricted'); end if;
 if p_case_id is null or p_expected_assignment_version is null or p_expected_assignment_version<0 or p_expected_assignment_version>=2147483647
 or p_action is null or p_action not in ('claim','release','supervisor_release')
 or (p_action<>'supervisor_release' and p_reason is not null)
 or (p_action='supervisor_release' and (p_reason is null or char_length(p_reason) not between 10 and 500 or p_reason<>btrim(p_reason) or p_reason ~ '[[:cntrl:]]' or p_reason ~ ('['||chr(127)||'-'||chr(159)||']')))
 then return jsonb_build_object('state','invalid_request'); end if;
 if p_action='supervisor_release' and not coalesce(auth.jwt()->'app_metadata'->>'vetit_support_supervisor'='true',false) then return jsonb_build_object('state','restricted');end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_case_id::text,74063143));
 select c.account_id into subject from vetit_support_intake.cases c where c.case_id=p_case_id;
 if not found then return jsonb_build_object('state','not_found');end if;
 if subject=auth.uid() then return jsonb_build_object('state','restricted');end if;
 select * into prior from vetit_support_intake.assignment_events where case_id=p_case_id order by generation desc limit 1;
 current_version:=coalesce(prior.generation,0);
 if current_version<>p_expected_assignment_version then
  if current_version=p_expected_assignment_version+1 and prior.actor_id=auth.uid() and prior.action=p_action and prior.reason is not distinct from p_reason then result:=prior;
  else return jsonb_build_object('state','stale');end if;
 else
  if p_action='claim' then
   if prior.assignee is not null then return jsonb_build_object('state','assigned');end if;
   select status into latest_status from vetit_support_intake.case_events where case_id=p_case_id order by generation desc limit 1;
   if latest_status='resolved' then return jsonb_build_object('state','invalid_transition');end if;
  elsif prior.assignee is null then return jsonb_build_object('state','invalid_transition');
  elsif p_action='release' and prior.assignee<>auth.uid() then return jsonb_build_object('state','restricted');
  elsif p_action='supervisor_release' and prior.assignee=auth.uid() then return jsonb_build_object('state','invalid_transition');
  end if;
  insert into vetit_support_intake.assignment_events(case_id,generation,action,assignee,actor_id,reason)
   values(p_case_id,current_version+1,p_action,case when p_action='claim' then auth.uid() else null end,auth.uid(),p_reason) returning * into result;
 end if;
 return jsonb_build_object('state','updated','caseId',result.case_id,'actorId',result.actor_id,'previousVersion',result.generation-1,'action',result.action,
  'assignment',jsonb_build_object('version',result.generation,'ownership',case when result.assignee is null then 'unassigned' else 'mine' end));
end $$;
grant create on schema public to vetit_support_assigner;
alter function public.vetit_staff_assign_support_case(uuid,integer,text,text) owner to vetit_support_assigner;
revoke create on schema public from vetit_support_assigner;
revoke all on function public.vetit_staff_assign_support_case(uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.vetit_staff_assign_support_case(uuid,integer,text,text) to authenticated;
-- Owner follow-up has an independent role. It cannot see or impersonate staff
-- identities, modify cases, or insert any staff disposition.
create role vetit_support_customer nologin noinherit nobypassrls;
grant usage on schema vetit_support_intake,public,auth to vetit_support_customer;
grant execute on function auth.uid() to vetit_support_customer;
grant select(case_id,account_id) on vetit_support_intake.cases to vetit_support_customer;
create policy support_customer_case_read on vetit_support_intake.cases for select to vetit_support_customer
 using(account_id=(select auth.uid()));
grant select(case_id,event_id,generation,status,created_at,message) on vetit_support_intake.case_events to vetit_support_customer;
grant insert(case_id,generation,previous_event_id,previous_status,status,actor_id,message) on vetit_support_intake.case_events to vetit_support_customer;
create policy support_customer_event_read on vetit_support_intake.case_events for select to vetit_support_customer
 using(exists(select 1 from vetit_support_intake.cases c where c.case_id=case_events.case_id and c.account_id=(select auth.uid())));
create policy support_customer_event_write on vetit_support_intake.case_events for insert to vetit_support_customer
 with check(status in ('customer_replied','reopened') and actor_id=(select auth.uid())
 and exists(select 1 from vetit_support_intake.cases c where c.case_id=case_events.case_id and c.account_id=(select auth.uid())));
-- RPC role cannot alter existing cases, access Auth contact data, or alter commerce.
-- User text is plain text only; never execute, log, interpolate into queries or render as markup.
create function public.vetit_my_support_cases() returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare results jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted'); end if;
 select coalesce(jsonb_agg(jsonb_build_object('caseId',c.case_id,'clientRequestId',c.client_request_id,'topic',c.topic,'createdAt',c.created_at,
  'caseVersion',coalesce(e.generation,0),'caseStatus',coalesce(e.status,'received'),'latestUpdate',case when e.event_id is null then null else jsonb_build_object('updatedAt',e.created_at,'message',e.message) end)
  order by c.created_at desc,c.case_id desc),'[]'::jsonb)
 into results from (select case_id,client_request_id,topic,created_at from vetit_support_intake.cases where account_id=auth.uid() order by created_at desc,case_id desc limit 20) c
 left join lateral (select event_id,status,created_at,message,generation from vetit_support_intake.case_events where case_id=c.case_id order by generation desc limit 1) e on true;
 return jsonb_build_object('state','available','accountId',auth.uid(),'rows',results);
end $$;
create function public.vetit_submit_support_case(p_client_request_id uuid,p_topic text,p_message text) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare r vetit_support_intake.cases%rowtype; recent integer;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted'); end if;
 if p_client_request_id is null or p_topic is null or p_topic not in ('order','delivery','payment','appointment','account','listing','other')
 or p_message is null or char_length(p_message) not between 10 and 500 or p_message<>btrim(p_message) or p_message ~ '[[:cntrl:]]' or p_message ~ ('['||chr(127)||'-'||chr(159)||']')
 then return jsonb_build_object('state','invalid_request'); end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text,74063142));
 select * into r from vetit_support_intake.cases where account_id=auth.uid() and client_request_id=p_client_request_id;
 if found then
  if r.topic<>p_topic or r.message<>p_message then return jsonb_build_object('state','conflict'); end if;
 else
  select count(*) into recent from vetit_support_intake.cases where account_id=auth.uid() and created_at>=clock_timestamp()-interval '24 hours';
  if recent>=5 then return jsonb_build_object('state','limited'); end if;
  insert into vetit_support_intake.cases(account_id,client_request_id,topic,message) values(auth.uid(),p_client_request_id,p_topic,p_message) returning * into r;
 end if;
 return jsonb_build_object('state','received','accountId',r.account_id,'caseId',r.case_id,'clientRequestId',r.client_request_id,'topic',r.topic,'createdAt',r.created_at);
end $$;
create function public.vetit_admin_support_queue(p_after_at timestamptz default null,p_after_id uuid default null,p_view text default 'active') returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare results jsonb; more boolean;
begin
 if auth.uid() is null or not coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false) then return jsonb_build_object('state','restricted'); end if;
 if (p_after_at is null)<>(p_after_id is null) or p_view is null or p_view not in ('active','resolved','mine','unassigned','escalated') then return jsonb_build_object('state','invalid_request'); end if;
 with page as (
  select c.case_id,c.account_id,c.topic,c.message,c.created_at,coalesce(e.status,'received') status,
   jsonb_build_object('version',coalesce(a.generation,0),'ownership',case when a.assignee is null then 'unassigned' when a.assignee=auth.uid() then 'mine' else 'other' end) assignment
  from vetit_support_intake.cases c
  left join lateral (select status from vetit_support_intake.case_events where case_id=c.case_id order by generation desc limit 1) e on true
  left join lateral (select generation,assignee from vetit_support_intake.assignment_events where case_id=c.case_id order by generation desc limit 1) a on true
  where (p_after_at is null or (c.created_at,c.case_id)>(p_after_at,p_after_id))
    and case p_view when 'resolved' then e.status='resolved'
         when 'escalated' then e.status='escalated'
         when 'mine' then e.status is distinct from 'resolved' and a.assignee=auth.uid()
         when 'unassigned' then e.status is distinct from 'resolved' and a.assignee is null
         else e.status is distinct from 'resolved' end
  order by c.created_at,c.case_id limit 26
 ), numbered as (select *,row_number() over(order by created_at,case_id) n from page)
 select coalesce(jsonb_agg(jsonb_build_object('caseId',c.case_id,'accountId',c.account_id,'topic',c.topic,'message',c.message,'createdAt',c.created_at,
  'assignment',c.assignment,'caseStatus',c.status,'latestUpdate',case when e.event_id is null then null else jsonb_build_object('eventId',e.event_id,'updatedAt',e.created_at,'message',e.message) end)
  order by c.created_at,c.case_id) filter(where c.n<=25),'[]'::jsonb),count(*)>25 into results,more from numbered c
 left join lateral (select event_id,created_at,message from vetit_support_intake.case_events where case_id=c.case_id order by generation desc limit 1) e on true;
 return jsonb_build_object('state','available','rows',results,'more',more);
end $$;
-- Staff updates are intentionally independent of commerce/finance operations.
-- Expected prior event is a compare-and-append token. Identical retries of
-- the current event are idempotent; stale or mismatched actions cannot advance.
create function public.vetit_staff_update_support_case(p_case_id uuid,p_previous_event_id uuid,p_status text,p_message text,p_assignment_version integer) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare subject uuid; prior vetit_support_intake.case_events%rowtype; result vetit_support_intake.case_events%rowtype; next_generation integer; previous_status text; assignment record;
begin
 if auth.uid() is null or not coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false) then return jsonb_build_object('state','restricted'); end if;
 if p_case_id is null or p_assignment_version is null or p_assignment_version<1 or p_status is null or p_status not in ('acknowledged','escalated','resolved') or p_message is null
 or char_length(p_message) not between 10 and 500 or p_message<>btrim(p_message) or p_message ~ '[[:cntrl:]]' or p_message ~ ('['||chr(127)||'-'||chr(159)||']')
 then return jsonb_build_object('state','invalid_request'); end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_case_id::text,74063143));
 select c.account_id into subject from vetit_support_intake.cases c where c.case_id=p_case_id;
 if not found then return jsonb_build_object('state','not_found'); end if;
 if subject=auth.uid() then return jsonb_build_object('state','restricted'); end if;
 select generation,assignee into assignment from vetit_support_intake.assignment_events where case_id=p_case_id order by generation desc limit 1;
 if not found or assignment.assignee is null then return jsonb_build_object('state','assignment_required');end if;
 if assignment.assignee<>auth.uid() then return jsonb_build_object('state','assigned_elsewhere');end if;
 if assignment.generation<>p_assignment_version then return jsonb_build_object('state','stale');end if;
 select * into prior from vetit_support_intake.case_events e where e.case_id=p_case_id order by e.generation desc limit 1;
 if not found then
  if p_previous_event_id is not null then return jsonb_build_object('state','stale'); end if;
  next_generation:=1;previous_status:=null;
 else
  if prior.event_id is distinct from p_previous_event_id then
   if prior.previous_event_id is not distinct from p_previous_event_id and prior.actor_id=auth.uid() and prior.status=p_status and prior.message=p_message then
    return jsonb_build_object('state','updated','caseId',prior.case_id,'previousEventId',prior.previous_event_id,'assignmentVersion',p_assignment_version,'caseStatus',prior.status,
      'latestUpdate',jsonb_build_object('eventId',prior.event_id,'updatedAt',prior.created_at,'message',prior.message));
   end if;
   return jsonb_build_object('state','stale');
  end if;
  next_generation:=prior.generation+1;previous_status:=prior.status;
 end if;
 if not (case when previous_status is null then p_status in ('acknowledged','escalated')
              when previous_status='acknowledged' then p_status in ('escalated','resolved')
              when previous_status='escalated' then p_status='resolved'
              when previous_status='customer_replied' then p_status in ('acknowledged','escalated','resolved')
              when previous_status='reopened' then p_status in ('acknowledged','escalated') else false end)
 then return jsonb_build_object('state','invalid_transition'); end if;
 insert into vetit_support_intake.case_events(case_id,generation,previous_event_id,previous_status,status,actor_id,message)
 values(p_case_id,next_generation,p_previous_event_id,previous_status,p_status,auth.uid(),p_message) returning * into result;
 return jsonb_build_object('state','updated','caseId',result.case_id,'previousEventId',result.previous_event_id,'assignmentVersion',p_assignment_version,'caseStatus',result.status,
   'latestUpdate',jsonb_build_object('eventId',result.event_id,'updatedAt',result.created_at,'message',result.message));
end $$;
-- Same case lock as staff updates, plus a per-owner follow-up quota lock.
-- The caller supplies only the case, exact version, and text. Status is derived.
create function public.vetit_followup_support_case(p_case_id uuid,p_expected_version integer,p_message text) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare prior record; result record; next_status text; recent integer;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted'); end if;
 if p_case_id is null or p_expected_version is null or p_expected_version<1 or p_expected_version>=2147483647 or p_message is null
 or char_length(p_message) not between 10 and 500 or p_message<>btrim(p_message) or p_message ~ '[[:cntrl:]]' or p_message ~ ('['||chr(127)||'-'||chr(159)||']')
 then return jsonb_build_object('state','invalid_request'); end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text,74063144));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_case_id::text,74063143));
 if not exists(select 1 from vetit_support_intake.cases c where c.case_id=p_case_id and c.account_id=auth.uid())
 then return jsonb_build_object('state','not_found'); end if;
 select event_id,generation,status,created_at,message into prior from vetit_support_intake.case_events e where e.case_id=p_case_id order by e.generation desc limit 1;
 if not found then return jsonb_build_object('state','stale'); end if;
 if prior.generation<>p_expected_version then
  if prior.generation=p_expected_version+1 and prior.status in ('customer_replied','reopened') and prior.message=p_message then
   return jsonb_build_object('state','updated','accountId',auth.uid(),'caseId',p_case_id,'caseVersion',prior.generation,
    'caseStatus',prior.status,'latestUpdate',jsonb_build_object('updatedAt',prior.created_at,'message',prior.message));
  end if;
  return jsonb_build_object('state','stale');
 end if;
 next_status:=case when prior.status in ('acknowledged','escalated') then 'customer_replied' when prior.status='resolved' then 'reopened' else null end;
 if next_status is null then return jsonb_build_object('state','invalid_transition'); end if;
 select count(*) into recent from vetit_support_intake.case_events e join vetit_support_intake.cases c on c.case_id=e.case_id
 where c.account_id=auth.uid() and e.status in ('customer_replied','reopened') and e.created_at>=clock_timestamp()-interval '24 hours';
 if recent>=5 then return jsonb_build_object('state','limited'); end if;
 insert into vetit_support_intake.case_events(case_id,generation,previous_event_id,previous_status,status,actor_id,message)
 values(p_case_id,prior.generation+1,prior.event_id,prior.status,next_status,auth.uid(),p_message)
 returning generation,status,created_at,message into result;
 return jsonb_build_object('state','updated','accountId',auth.uid(),'caseId',p_case_id,'caseVersion',result.generation,
  'caseStatus',result.status,'latestUpdate',jsonb_build_object('updatedAt',result.created_at,'message',result.message));
end $$;
grant create on schema public to vetit_support_customer;
alter function public.vetit_followup_support_case(uuid,integer,text) owner to vetit_support_customer;
revoke create on schema public from vetit_support_customer;
revoke all on function public.vetit_followup_support_case(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.vetit_followup_support_case(uuid,integer,text) to authenticated;
grant create on schema public to vetit_support_staff;
alter function public.vetit_staff_update_support_case(uuid,uuid,text,text,integer) owner to vetit_support_staff;
revoke create on schema public from vetit_support_staff;
revoke all on function public.vetit_staff_update_support_case(uuid,uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.vetit_staff_update_support_case(uuid,uuid,text,text,integer) to authenticated;
-- Bounded, private history separate from the write/intake path. Case pages
-- expose only summary fields; full plain-text conversation requires exact case scope.
create function public.vetit_my_support_case_page(p_before_at timestamptz default null,p_before_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare result jsonb; more boolean;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted'); end if;
 if (p_before_at is null)<>(p_before_id is null) then return jsonb_build_object('state','invalid_request'); end if;
 with page as (
  select c.case_id,c.topic,c.created_at from vetit_support_intake.cases c
  where c.account_id=auth.uid() and (p_before_at is null or (c.created_at,c.case_id)<(p_before_at,p_before_id))
  order by c.created_at desc,c.case_id desc limit 21
 ), numbered as (select *,row_number() over(order by created_at desc,case_id desc) n from page)
 select coalesce(jsonb_agg(jsonb_build_object('caseId',c.case_id,'topic',c.topic,'createdAt',c.created_at,
   'caseVersion',coalesce(e.generation,0),'caseStatus',coalesce(e.status,'received'))
   order by c.created_at desc,c.case_id desc) filter(where c.n<=20),'[]'::jsonb),count(*)>20 into result,more
 from numbered c left join lateral (
  select generation,status from vetit_support_intake.case_events where case_id=c.case_id order by generation desc limit 1
 ) e on true;
 return jsonb_build_object('state','available','accountId',auth.uid(),'rows',result,'more',more);
end $$;
-- Private invoker helper is only executable by the narrow reader/writer role.
-- Public wrappers choose their respective fixed audience; no caller-supplied
-- boolean can elevate a customer into the administrator view.
create function vetit_support_intake.read_case_thread(p_case_id uuid,p_before_version integer,p_staff boolean) returns jsonb
language plpgsql stable security invoker set search_path='' set row_security=on as $$
declare c record; latest integer; current_status text; result jsonb; more boolean;
begin
 if auth.uid() is null or (p_staff and not coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false)) then
  return jsonb_build_object('state','restricted');
 end if;
 if p_case_id is null or (p_before_version is not null and p_before_version<=1) then return jsonb_build_object('state','invalid_request'); end if;
 select x.case_id,x.account_id,x.topic,x.message,x.created_at into c from vetit_support_intake.cases x
 where x.case_id=p_case_id and (p_staff or x.account_id=auth.uid());
 if not found then return jsonb_build_object('state','not_found'); end if;
 select generation,status into latest,current_status from vetit_support_intake.case_events e where e.case_id=p_case_id order by generation desc limit 1;
 if not found then latest:=0;current_status:='received';end if;
 if p_before_version is not null and p_before_version>latest then return jsonb_build_object('state','invalid_request'); end if;
 with page as (
  select generation,status,message,created_at from vetit_support_intake.case_events e
  where e.case_id=p_case_id and (p_before_version is null or generation<p_before_version)
  order by generation desc limit 21
 ), numbered as (select *,row_number() over(order by generation desc) n from page)
 select coalesce(jsonb_agg(jsonb_build_object('version',generation,'status',status,'message',message,'createdAt',created_at)
  order by generation desc) filter(where n<=20),'[]'::jsonb),count(*)>20 into result,more from numbered;
 return jsonb_build_object('state','available','accountId',c.account_id,'caseId',c.case_id,'topic',c.topic,'createdAt',c.created_at,
  'caseVersion',latest,'caseStatus',current_status,'initialMessage',c.message,'events',result,'more',more);
end $$;
revoke all on function vetit_support_intake.read_case_thread(uuid,integer,boolean) from public,anon,authenticated;
grant execute on function vetit_support_intake.read_case_thread(uuid,integer,boolean) to vetit_support_writer;
create function public.vetit_my_support_case_thread(p_case_id uuid,p_before_version integer default null) returns jsonb
language sql stable security definer set search_path='' set row_security=on as $$
 select vetit_support_intake.read_case_thread(p_case_id,p_before_version,false)
$$;
create function public.vetit_admin_support_case_thread(p_case_id uuid,p_before_version integer default null) returns jsonb
language sql stable security definer set search_path='' set row_security=on as $$
 with thread as (select vetit_support_intake.read_case_thread(p_case_id,p_before_version,true) data)
 select case when data->>'state'='available' then data||jsonb_build_object('assignment',vetit_support_intake.assignment_view(p_case_id)) else data end from thread
$$;
grant create on schema public to vetit_support_writer;
alter function public.vetit_my_support_cases() owner to vetit_support_writer;
alter function public.vetit_my_support_case_page(timestamptz,uuid) owner to vetit_support_writer;
alter function public.vetit_my_support_case_thread(uuid,integer) owner to vetit_support_writer;
alter function public.vetit_admin_support_case_thread(uuid,integer) owner to vetit_support_writer;
revoke all on function public.vetit_my_support_case_page(timestamptz,uuid),public.vetit_my_support_case_thread(uuid,integer),public.vetit_admin_support_case_thread(uuid,integer) from public,anon,authenticated;
grant execute on function public.vetit_my_support_case_page(timestamptz,uuid),public.vetit_my_support_case_thread(uuid,integer),public.vetit_admin_support_case_thread(uuid,integer) to authenticated;
alter function public.vetit_submit_support_case(uuid,text,text) owner to vetit_support_writer;
alter function public.vetit_admin_support_queue(timestamptz,uuid,text) owner to vetit_support_writer;
revoke create on schema public from vetit_support_writer;
revoke all on function public.vetit_my_support_cases(),public.vetit_submit_support_case(uuid,text,text),public.vetit_admin_support_queue(timestamptz,uuid,text) from public,anon,authenticated;
grant execute on function public.vetit_my_support_cases(),public.vetit_submit_support_case(uuid,text,text),public.vetit_admin_support_queue(timestamptz,uuid,text) to authenticated;
-- Private, in-app customer notifications. Derive exactly one notification for
-- each immutable customer-facing staff event: no copied message, staff actor,
-- duplicate outbox, external recipient, delivery claim or provider integration.
create role vetit_support_notifier nologin noinherit nobypassrls;
grant usage on schema vetit_support_intake,public,auth to vetit_support_notifier;
grant execute on function auth.uid() to vetit_support_notifier;
grant select(case_id,account_id) on vetit_support_intake.cases to vetit_support_notifier;
create policy support_notify_case_read on vetit_support_intake.cases for select to vetit_support_notifier
 using(account_id=(select auth.uid()));
grant select(case_id,generation,status,created_at) on vetit_support_intake.case_events to vetit_support_notifier;
create policy support_notify_event_read on vetit_support_intake.case_events for select to vetit_support_notifier
 using(status in ('acknowledged','escalated','resolved') and exists(select 1 from vetit_support_intake.cases c where c.case_id=case_events.case_id and c.account_id=(select auth.uid())));
create index support_notification_events on vetit_support_intake.case_events(case_id,created_at desc,generation desc) where status in ('acknowledged','escalated','resolved');
create table vetit_support_intake.notification_reads(
 case_id uuid not null,
 generation integer not null check(generation>=1),
 read_at timestamptz not null default clock_timestamp(),
 primary key(case_id,generation),
 foreign key(case_id,generation) references vetit_support_intake.case_events(case_id,generation)
);
alter table vetit_support_intake.notification_reads enable row level security;
revoke all on vetit_support_intake.notification_reads from public,anon,authenticated;
grant select on vetit_support_intake.notification_reads to vetit_support_notifier;
grant insert(case_id,generation) on vetit_support_intake.notification_reads to vetit_support_notifier;
create policy support_notification_read_own on vetit_support_intake.notification_reads for select to vetit_support_notifier
 using(exists(select 1 from vetit_support_intake.case_events e where e.case_id=notification_reads.case_id and e.generation=notification_reads.generation and e.status in ('acknowledged','escalated','resolved')));
create policy support_notification_mark_own on vetit_support_intake.notification_reads for insert to vetit_support_notifier
 with check(exists(select 1 from vetit_support_intake.case_events e where e.case_id=notification_reads.case_id and e.generation=notification_reads.generation and e.status in ('acknowledged','escalated','resolved')));
create function public.vetit_my_support_notifications(p_before_at timestamptz default null,p_before_case_id uuid default null,p_before_version integer default null) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare results jsonb; more boolean;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted');end if;
 if (p_before_at is null)<>(p_before_case_id is null) or (p_before_at is null)<>(p_before_version is null) or p_before_version<1 then return jsonb_build_object('state','invalid_request');end if;
 with page as (
  select e.case_id,e.generation,e.status,e.created_at from vetit_support_intake.cases c join vetit_support_intake.case_events e on e.case_id=c.case_id
  where c.account_id=auth.uid() and e.status in ('acknowledged','escalated','resolved')
   and (p_before_at is null or (e.created_at,e.case_id,e.generation)<(p_before_at,p_before_case_id,p_before_version))
  order by e.created_at desc,e.case_id desc,e.generation desc limit 21
 ), numbered as (select *,row_number() over(order by created_at desc,case_id desc,generation desc) n from page)
 select coalesce(jsonb_agg(jsonb_build_object('caseId',p.case_id,'version',p.generation,'status',p.status,'createdAt',p.created_at,'readAt',r.read_at)
  order by p.created_at desc,p.case_id desc,p.generation desc) filter(where p.n<=20),'[]'::jsonb),count(*)>20 into results,more
 from numbered p left join vetit_support_intake.notification_reads r on r.case_id=p.case_id and r.generation=p.generation;
 return jsonb_build_object('state','available','accountId',auth.uid(),'rows',results,'more',more);
end $$;
create function public.vetit_my_support_notification(p_case_id uuid,p_version integer) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare item jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted');end if;
 if p_case_id is null or p_version is null or p_version<1 then return jsonb_build_object('state','invalid_request');end if;
 select jsonb_build_object('caseId',e.case_id,'version',e.generation,'status',e.status,'createdAt',e.created_at,'readAt',r.read_at) into item
 from vetit_support_intake.case_events e join vetit_support_intake.cases c on c.case_id=e.case_id
 left join vetit_support_intake.notification_reads r on r.case_id=e.case_id and r.generation=e.generation
 where c.account_id=auth.uid() and e.case_id=p_case_id and e.generation=p_version and e.status in ('acknowledged','escalated','resolved');
 if not found then return jsonb_build_object('state','not_found');end if;
 return jsonb_build_object('state','available','accountId',auth.uid(),'item',item);
end $$;
create function public.vetit_mark_support_notification_read(p_case_id uuid,p_version integer) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare observed jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted');end if;
 if p_case_id is null or p_version is null or p_version<1 then return jsonb_build_object('state','invalid_request');end if;
 if not exists(select 1 from vetit_support_intake.case_events e join vetit_support_intake.cases c on c.case_id=e.case_id
  where c.account_id=auth.uid() and e.case_id=p_case_id and e.generation=p_version and e.status in ('acknowledged','escalated','resolved'))
 then return jsonb_build_object('state','not_found');end if;
 insert into vetit_support_intake.notification_reads(case_id,generation) values(p_case_id,p_version) on conflict(case_id,generation) do nothing;
 observed:=public.vetit_my_support_notification(p_case_id,p_version);
 if observed->>'state'<>'available' or observed->'item'->>'readAt' is null then raise exception 'Notification read not confirmed';end if;
 return observed||jsonb_build_object('state','read');
end $$;
grant create on schema public to vetit_support_notifier;
alter function public.vetit_my_support_notifications(timestamptz,uuid,integer) owner to vetit_support_notifier;
alter function public.vetit_my_support_notification(uuid,integer) owner to vetit_support_notifier;
alter function public.vetit_mark_support_notification_read(uuid,integer) owner to vetit_support_notifier;
revoke create on schema public from vetit_support_notifier;
revoke all on function public.vetit_my_support_notifications(timestamptz,uuid,integer),public.vetit_my_support_notification(uuid,integer),public.vetit_mark_support_notification_read(uuid,integer) from public,anon,authenticated;
grant execute on function public.vetit_my_support_notifications(timestamptz,uuid,integer),public.vetit_my_support_notification(uuid,integer),public.vetit_mark_support_notification_read(uuid,integer) to authenticated;
commit;
