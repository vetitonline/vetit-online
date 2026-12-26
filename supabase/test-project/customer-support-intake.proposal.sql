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
 if (p_after_at is null)<>(p_after_id is null) or p_view is null or p_view not in ('active','resolved') then return jsonb_build_object('state','invalid_request'); end if;
 with page as (
  select c.case_id,c.account_id,c.topic,c.message,c.created_at from vetit_support_intake.cases c
  where (p_after_at is null or (c.created_at,c.case_id)>(p_after_at,p_after_id))
    and ((p_view='resolved')=coalesce((select e.status='resolved' from vetit_support_intake.case_events e where e.case_id=c.case_id order by e.generation desc limit 1),false))
  order by created_at,case_id limit 26
 ), numbered as (select *,row_number() over(order by created_at,case_id) n from page)
 select coalesce(jsonb_agg(jsonb_build_object('caseId',c.case_id,'accountId',c.account_id,'topic',c.topic,'message',c.message,'createdAt',c.created_at,
  'caseStatus',coalesce(e.status,'received'),'latestUpdate',case when e.event_id is null then null else jsonb_build_object('eventId',e.event_id,'updatedAt',e.created_at,'message',e.message) end)
  order by c.created_at,c.case_id) filter(where c.n<=25),'[]'::jsonb),count(*)>25 into results,more from numbered c
 left join lateral (select event_id,status,created_at,message from vetit_support_intake.case_events where case_id=c.case_id order by generation desc limit 1) e on true;
 return jsonb_build_object('state','available','rows',results,'more',more);
end $$;
-- Staff updates are intentionally independent of commerce/finance operations.
-- Expected prior event is a compare-and-append token. Identical retries of
-- the current event are idempotent; stale or mismatched actions cannot advance.
create function public.vetit_staff_update_support_case(p_case_id uuid,p_previous_event_id uuid,p_status text,p_message text) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare subject uuid; prior vetit_support_intake.case_events%rowtype; result vetit_support_intake.case_events%rowtype; next_generation integer; previous_status text;
begin
 if auth.uid() is null or not coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false) then return jsonb_build_object('state','restricted'); end if;
 if p_case_id is null or p_status is null or p_status not in ('acknowledged','escalated','resolved') or p_message is null
 or char_length(p_message) not between 10 and 500 or p_message<>btrim(p_message) or p_message ~ '[[:cntrl:]]' or p_message ~ ('['||chr(127)||'-'||chr(159)||']')
 then return jsonb_build_object('state','invalid_request'); end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_case_id::text,74063143));
 select c.account_id into subject from vetit_support_intake.cases c where c.case_id=p_case_id;
 if not found then return jsonb_build_object('state','not_found'); end if;
 if subject=auth.uid() then return jsonb_build_object('state','restricted'); end if;
 select * into prior from vetit_support_intake.case_events e where e.case_id=p_case_id order by e.generation desc limit 1;
 if not found then
  if p_previous_event_id is not null then return jsonb_build_object('state','stale'); end if;
  next_generation:=1;previous_status:=null;
 else
  if prior.event_id is distinct from p_previous_event_id then
   if prior.previous_event_id is not distinct from p_previous_event_id and prior.actor_id=auth.uid() and prior.status=p_status and prior.message=p_message then
    return jsonb_build_object('state','updated','caseId',prior.case_id,'previousEventId',prior.previous_event_id,'caseStatus',prior.status,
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
 return jsonb_build_object('state','updated','caseId',result.case_id,'previousEventId',result.previous_event_id,'caseStatus',result.status,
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
alter function public.vetit_staff_update_support_case(uuid,uuid,text,text) owner to vetit_support_staff;
revoke create on schema public from vetit_support_staff;
revoke all on function public.vetit_staff_update_support_case(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.vetit_staff_update_support_case(uuid,uuid,text,text) to authenticated;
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
 select vetit_support_intake.read_case_thread(p_case_id,p_before_version,true)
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
commit;
