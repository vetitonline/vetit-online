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
-- RPC role cannot alter existing cases, access Auth contact data, or alter commerce.
-- User text is plain text only; never execute, log, interpolate into queries or render as markup.
create function public.vetit_my_support_cases() returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare results jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted'); end if;
 select coalesce(jsonb_agg(jsonb_build_object('caseId',case_id,'clientRequestId',client_request_id,'topic',topic,'createdAt',created_at) order by created_at desc,case_id desc),'[]'::jsonb)
 into results from (select case_id,client_request_id,topic,created_at from vetit_support_intake.cases where account_id=auth.uid() order by created_at desc,case_id desc limit 20) c;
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
create function public.vetit_admin_support_queue(p_after_at timestamptz default null,p_after_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare results jsonb; more boolean;
begin
 if auth.uid() is null or not coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false) then return jsonb_build_object('state','restricted'); end if;
 if (p_after_at is null)<>(p_after_id is null) then return jsonb_build_object('state','invalid_request'); end if;
 with page as (
  select case_id,account_id,topic,message,created_at from vetit_support_intake.cases
  where p_after_at is null or (created_at,case_id)>(p_after_at,p_after_id)
  order by created_at,case_id limit 26
 ), numbered as (select *,row_number() over(order by created_at,case_id) n from page)
 select coalesce(jsonb_agg(jsonb_build_object('caseId',case_id,'accountId',account_id,'topic',topic,'message',message,'createdAt',created_at) order by created_at,case_id) filter(where n<=25),'[]'::jsonb),count(*)>25 into results,more from numbered;
 return jsonb_build_object('state','available','rows',results,'more',more);
end $$;
grant create on schema public to vetit_support_writer;
alter function public.vetit_my_support_cases() owner to vetit_support_writer;
alter function public.vetit_submit_support_case(uuid,text,text) owner to vetit_support_writer;
alter function public.vetit_admin_support_queue(timestamptz,uuid) owner to vetit_support_writer;
revoke create on schema public from vetit_support_writer;
revoke all on function public.vetit_my_support_cases(),public.vetit_submit_support_case(uuid,text,text),public.vetit_admin_support_queue(timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.vetit_my_support_cases(),public.vetit_submit_support_case(uuid,text,text),public.vetit_admin_support_queue(timestamptz,uuid) to authenticated;
commit;
