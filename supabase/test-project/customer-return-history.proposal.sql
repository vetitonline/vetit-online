-- Read-only owner history, disposable marketplace rehearsal only. Requires
-- customer-return-progress.proposal.sql; no staff-only fields or writes.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$' or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required';end if;
end $guard$;
create index return_request_owner_history on vetit_return_intake.requests(customer_profile_id,requested_at desc,request_id desc);
create function public.vetit_my_return_history(p_before_at timestamptz default null,p_before_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare rows jsonb;more boolean;
begin
 if not vetit_return_intake.member() then return jsonb_build_object('state','restricted');end if;
 if (p_before_at is null)<>(p_before_id is null) then return jsonb_build_object('state','invalid_request');end if;
 -- Explicit owner scope even for trusted staff with broader table RLS.
 with candidates as (
  select r,r.requested_at,r.request_id from vetit_return_intake.requests r
  where r.customer_profile_id=auth.uid()
   and (p_before_at is null or (r.requested_at,r.request_id)<(p_before_at,p_before_id))
  order by r.requested_at desc,r.request_id desc limit 21
 ), page as (
  select *,row_number() over(order by requested_at desc,request_id desc) n from candidates
 )
 select coalesce(jsonb_agg(vetit_return_intake.request_json(r)||jsonb_build_object(
   'requestedAt',to_char(requested_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
   order by requested_at desc,request_id desc) filter(where n<=20),'[]'::jsonb),count(*)>20
 into rows,more from page;
 return jsonb_build_object('state','available','accountId',auth.uid(),'rows',rows,'more',more);
end $$;
grant create on schema public to vetit_return_intake_runtime;
alter function public.vetit_my_return_history(timestamptz,uuid) owner to vetit_return_intake_runtime;
revoke create on schema public from vetit_return_intake_runtime;
revoke all on function public.vetit_my_return_history(timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.vetit_my_return_history(timestamptz,uuid) to authenticated;
commit;
