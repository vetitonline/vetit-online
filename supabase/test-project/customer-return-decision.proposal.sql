-- Disposable Test candidate; requires customer-item-return-intake.proposal.sql.
-- Decision only: no pickup, shipment, inspection, monetary or stock mutation.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$' or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required'; end if;
end $guard$;
create table vetit_return_intake.decisions(
 request_id uuid primary key references vetit_return_intake.reviews(request_id) on delete restrict,
 decision_actor_id uuid not null references public.profiles(id) on delete restrict,
 reason text not null check(reason in ('policy_eligible','policy_ineligible','previously_resolved')),
 policy_reference text not null check(policy_reference ~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'),
 decided_at timestamptz not null default clock_timestamp()
);
alter table vetit_return_intake.decisions enable row level security;
revoke all on vetit_return_intake.decisions from public,anon,authenticated,service_role;
grant select(request_id,reason,policy_reference,decided_at),insert(request_id,decision_actor_id,reason,policy_reference)
 on vetit_return_intake.decisions to vetit_return_intake_runtime;
create policy return_decision_read on vetit_return_intake.decisions for select to vetit_return_intake_runtime
 using(exists(select 1 from vetit_return_intake.requests r where r.request_id=decisions.request_id));
create policy return_decision_insert on vetit_return_intake.decisions for insert to vetit_return_intake_runtime
 with check(vetit_return_intake.staff() and decision_actor_id=auth.uid() and exists(
   select 1 from vetit_return_intake.requests r join vetit_return_intake.reviews v on v.request_id=r.request_id
   where r.request_id=decisions.request_id and r.customer_profile_id<>auth.uid() and v.disposition='refer_for_return_validation'
    and (decisions.reason<>'policy_eligible' or r.quantity<=vetit_return_intake.delivered_units(r.order_id,r.order_item_id))));
create function vetit_return_intake.decision_json(p_request_id uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('outcome',case when d.reason='policy_eligible' then 'arrange_return' else 'declined' end,
    'reason',d.reason,'decidedAt',d.decided_at)
 from vetit_return_intake.decisions d where d.request_id=p_request_id
$$;
revoke all on function vetit_return_intake.decision_json(uuid) from public,anon,authenticated,service_role;
grant execute on function vetit_return_intake.decision_json(uuid) to vetit_return_intake_runtime;
-- Existing buyer and staff read contracts reuse this safe projection.
create or replace function vetit_return_intake.request_json(r vetit_return_intake.requests) returns jsonb language sql stable set search_path='' as $$
 select jsonb_strip_nulls(jsonb_build_object('requestId',r.request_id,'orderId',r.order_id,'orderItemId',r.order_item_id,
  'quantity',r.quantity,'reason',r.reason,'requestedAt',r.requested_at,'review',vetit_return_intake.review_json(r.request_id),
  'decision',vetit_return_intake.decision_json(r.request_id)))
$$;
create or replace function public.vetit_return_intake_queue(p_after_at timestamptz default null,p_after_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare rows jsonb;more boolean;
begin
 if not vetit_return_intake.staff() then return jsonb_build_object('state','restricted');end if;
 if (p_after_at is null)<>(p_after_id is null) then return jsonb_build_object('state','invalid_request');end if;
 with candidates as (select r,r.requested_at,r.request_id from vetit_return_intake.requests r
 where p_after_at is null or (r.requested_at,r.request_id)>(p_after_at,p_after_id) order by r.requested_at,r.request_id limit 26),
 page as(select *,row_number() over(order by requested_at,request_id) n from candidates)
 select coalesce(jsonb_agg(vetit_return_intake.request_json(r)||jsonb_build_object('recordedDeliveredQuantity',vetit_return_intake.delivered_units((r).order_id,(r).order_item_id),'own',(r).customer_profile_id=auth.uid())
 ||coalesce((select jsonb_build_object('decisionPolicyReference',d.policy_reference) from vetit_return_intake.decisions d where d.request_id=(r).request_id),'{}'::jsonb)
 order by requested_at,request_id) filter(where n<=25),'[]'::jsonb),count(*)>25 into rows,more from page;
 return jsonb_build_object('state','available','rows',rows,'more',more);
end $$;
-- Existing private, no-login, no-BYPASSRLS function owner. The decision
-- never grants the runtime any new privilege on commerce tables.
create function public.vetit_decide_item_return(p_order_id uuid,p_item_id uuid,p_request_id uuid,p_expected_actor uuid,
 p_expected_quantity integer,p_expected_reason text,p_expected_reviewed_at timestamptz,p_reason text,p_policy_reference text,p_confirmed boolean)
 returns jsonb language plpgsql security definer set search_path='' set row_security=on as $$
declare r vetit_return_intake.requests%rowtype; review jsonb; recorded_reason text; recorded_policy text;
begin
 if not vetit_return_intake.staff() or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if p_confirmed is distinct from true or p_order_id is null or p_item_id is null or p_request_id is null
  or p_expected_quantity is null or p_expected_quantity not between 1 and 999 or p_expected_reason is null
  or p_expected_reason not in ('damaged','wrong_item','not_as_described','changed_mind','other') or p_expected_reviewed_at is null
  or p_reason is null or p_reason not in ('policy_eligible','policy_ineligible','previously_resolved')
  or p_policy_reference is null or p_policy_reference !~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'
 then return jsonb_build_object('state','invalid_request');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-return-intake:'||p_item_id::text,0));
 select * into r from vetit_return_intake.requests where request_id=p_request_id and order_id=p_order_id and order_item_id=p_item_id and customer_profile_id<>auth.uid();
 if not found then return jsonb_build_object('state','not_found');end if;
 review:=vetit_return_intake.review_json(p_request_id);
 if review is null or review->>'disposition'<>'refer_for_return_validation' then return jsonb_build_object('state','not_available');end if;
 if r.quantity<>p_expected_quantity or r.reason<>p_expected_reason or (review->>'reviewedAt')::timestamptz<>p_expected_reviewed_at then return jsonb_build_object('state','conflict');end if;
 select d.reason,d.policy_reference into recorded_reason,recorded_policy from vetit_return_intake.decisions d where d.request_id=p_request_id;
 if found then
  if recorded_reason<>p_reason or recorded_policy<>p_policy_reference then return jsonb_build_object('state','conflict');end if;
 else
  if p_reason='policy_eligible' and r.quantity>vetit_return_intake.delivered_units(r.order_id,r.order_item_id) then return jsonb_build_object('state','not_available');end if;
  insert into vetit_return_intake.decisions(request_id,decision_actor_id,reason,policy_reference) values(p_request_id,auth.uid(),p_reason,p_policy_reference);
 end if;
 return vetit_return_intake.request_json(r)||jsonb_build_object('state','decided','policyReference',p_policy_reference);
end $$;
grant create on schema public to vetit_return_intake_runtime;
alter function public.vetit_decide_item_return(uuid,uuid,uuid,uuid,integer,text,timestamptz,text,text,boolean) owner to vetit_return_intake_runtime;
revoke create on schema public from vetit_return_intake_runtime;
revoke all on function public.vetit_decide_item_return(uuid,uuid,uuid,uuid,integer,text,timestamptz,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.vetit_decide_item_return(uuid,uuid,uuid,uuid,integer,text,timestamptz,text,text,boolean) to authenticated;
commit;
