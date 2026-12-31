-- Disposable read-only staff workload summary after customer-return-safety.proposal.sql.
-- Counts reflect durable workflow stage, never policy/refund eligibility.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$' or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required'; end if;
end $guard$;
create function public.vetit_return_intake_workload() returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare result jsonb;total bigint;
begin
 if not vetit_return_intake.staff() then return jsonb_build_object('state','restricted');end if;
 -- Same durable stage definition as the existing filtered keyset read.
 -- Full queue counts precede pagination. No customer/claim identifiers leave
 -- this function and no new underlying table grants are required.
 with stage_keys(stage,ordinal) as (values
   ('awaiting_review',1),('support_review',2),('awaiting_decision',3),
   ('awaiting_instructions',4),('awaiting_inspection',5),('inspected',6),('declined',7)),
 staged as (
  select r.requested_at,r.customer_profile_id=auth.uid() as own,
   case when v.request_id is null then 'awaiting_review'
    when v.disposition='support_review' then 'support_review'
    when d.request_id is null then 'awaiting_decision'
    when d.reason<>'policy_eligible' then 'declined'
    when a.request_id is null then 'awaiting_instructions'
    when i.request_id is null then 'awaiting_inspection'
    else 'inspected' end as stage
  from vetit_return_intake.requests r
  left join vetit_return_intake.reviews v on v.request_id=r.request_id
  left join vetit_return_intake.decisions d on d.request_id=r.request_id
  left join vetit_return_intake.arrangements a on a.request_id=r.request_id
  left join vetit_return_intake.inspections i on i.request_id=r.request_id
 ), summary as (
  select stage,count(*) as n,count(*) filter(where own) as own_count,min(requested_at) as oldest
  from staged group by stage
 )
 select jsonb_agg(jsonb_build_object('stage',k.stage,'count',coalesce(s.n,0),
  'ownCount',coalesce(s.own_count,0),'oldestRequestedAt',to_char(s.oldest at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
  order by k.ordinal),coalesce(sum(s.n),0)::bigint
 into result,total from stage_keys k left join summary s on s.stage=k.stage;
 return jsonb_build_object('state','available','total',total,'stages',result);
end $$;
grant create on schema public to vetit_return_intake_runtime;
alter function public.vetit_return_intake_workload() owner to vetit_return_intake_runtime;
revoke create on schema public from vetit_return_intake_runtime;
revoke all on function public.vetit_return_intake_workload() from public,anon,authenticated,service_role;
grant execute on function public.vetit_return_intake_workload() to authenticated;
commit;
