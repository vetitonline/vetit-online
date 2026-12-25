-- Unapplied disposable Test proposal. Request intake only: no Auth deletion,
-- data purge, account suspension, session revocation or finance operations.
begin;
do $guard$ begin
 if current_database()<>'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback database required'; end if;
end $guard$;
create schema vetit_privacy_intake;
revoke all on schema vetit_privacy_intake from public,anon,authenticated;
create role vetit_privacy_intake_writer nologin noinherit nobypassrls;
grant usage on schema vetit_privacy_intake,public,auth to vetit_privacy_intake_writer;
grant execute on function auth.uid(),auth.jwt() to vetit_privacy_intake_writer;
-- One durable, minimal immutable receipt per verified Auth subject. No
-- contact details, typed text, tokens or other customer records are copied.
-- Retention/erasure of this receipt is a separate approved lifecycle task.
create table vetit_privacy_intake.deletion_requests(
 request_id uuid primary key default gen_random_uuid(),
 account_id uuid not null unique,
 requested_at timestamptz not null default clock_timestamp()
);
alter table vetit_privacy_intake.deletion_requests enable row level security;
revoke all on vetit_privacy_intake.deletion_requests from public,anon,authenticated;
grant select on vetit_privacy_intake.deletion_requests to vetit_privacy_intake_writer;
grant insert(account_id) on vetit_privacy_intake.deletion_requests to vetit_privacy_intake_writer;
create policy privacy_intake_read on vetit_privacy_intake.deletion_requests for select to vetit_privacy_intake_writer
 using(account_id=(select auth.uid()) or coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false));
create policy privacy_intake_write on vetit_privacy_intake.deletion_requests for insert to vetit_privacy_intake_writer
 with check(account_id=(select auth.uid()));
create index privacy_intake_queue_idx on vetit_privacy_intake.deletion_requests(requested_at,request_id);
create function public.vetit_my_deletion_request_status() returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare r vetit_privacy_intake.deletion_requests%rowtype;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted'); end if;
 select * into r from vetit_privacy_intake.deletion_requests d where d.account_id=auth.uid();
 if found then return jsonb_build_object('state','requested','accountId',r.account_id,'requestId',r.request_id,'requestedAt',r.requested_at); end if;
 return jsonb_build_object('state','not_requested','accountId',auth.uid());
end $$;
create function public.vetit_request_account_deletion(p_confirmation text) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare r vetit_privacy_intake.deletion_requests%rowtype;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted'); end if;
 if p_confirmation is distinct from 'REQUEST DELETION' then return jsonb_build_object('state','invalid_request'); end if;
 insert into vetit_privacy_intake.deletion_requests(account_id) values(auth.uid())
 on conflict(account_id) do nothing returning * into r;
 if not found then select * into r from vetit_privacy_intake.deletion_requests d where d.account_id=auth.uid(); end if;
 if not found then return jsonb_build_object('state','unavailable'); end if;
 return jsonb_build_object('state','requested','accountId',r.account_id,'requestId',r.request_id,'requestedAt',r.requested_at);
end $$;
-- Minimal staff-only bounded intake queue. This does not certify the
-- account is eligible for execution or permit staff to erase any record.
create function public.vetit_admin_deletion_request_queue(p_after_at timestamptz default null,p_after_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare results jsonb; more boolean;
begin
 if auth.uid() is null or not coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false)
 then return jsonb_build_object('state','restricted'); end if;
 if (p_after_at is null)<>(p_after_id is null) then return jsonb_build_object('state','invalid_request'); end if;
 with page as (
 select request_id,account_id,requested_at from vetit_privacy_intake.deletion_requests
 where p_after_at is null or (requested_at,request_id)>(p_after_at,p_after_id)
 order by requested_at,request_id limit 26
 ), numbered as (select *,row_number() over(order by requested_at,request_id) n from page)
 select coalesce(jsonb_agg(jsonb_build_object('requestId',request_id,'accountId',account_id,'requestedAt',requested_at)
  order by requested_at,request_id) filter(where n<=25),'[]'::jsonb),count(*)>25 into results,more from numbered;
 return jsonb_build_object('state','available','rows',results,'more',more);
end $$;
grant create on schema public to vetit_privacy_intake_writer;
alter function public.vetit_my_deletion_request_status() owner to vetit_privacy_intake_writer;
alter function public.vetit_request_account_deletion(text) owner to vetit_privacy_intake_writer;
alter function public.vetit_admin_deletion_request_queue(timestamptz,uuid) owner to vetit_privacy_intake_writer;
revoke create on schema public from vetit_privacy_intake_writer;
revoke all on function public.vetit_my_deletion_request_status(),public.vetit_request_account_deletion(text),public.vetit_admin_deletion_request_queue(timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.vetit_my_deletion_request_status(),public.vetit_request_account_deletion(text),public.vetit_admin_deletion_request_queue(timestamptz,uuid) to authenticated;
commit;
