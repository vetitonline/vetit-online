-- Disposable marketplace only. Requires customer-return-progress.proposal.sql.
-- Evidence corroboration is NOT payment eligibility, a refund, or restocking.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$' or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required'; end if;
end $guard$;
create role vetit_return_evidence_runtime nologin noinherit nobypassrls;
grant usage on schema vetit_return_intake,public,auth to vetit_return_evidence_runtime;
grant execute on function auth.uid(),auth.jwt(),vetit_return_intake.member(),vetit_return_intake.staff() to vetit_return_evidence_runtime;
create function vetit_return_intake.evidence_staff() returns boolean language sql stable set search_path='' as $$
 select vetit_return_intake.staff() and coalesce(auth.jwt()->'app_metadata'->'vetit_return_evidence'='true'::jsonb,false)
$$;
revoke all on function vetit_return_intake.evidence_staff() from public,anon,authenticated,service_role;
grant execute on function vetit_return_intake.evidence_staff() to vetit_return_evidence_runtime;

-- This separate owner receives no commerce-table or payment privileges.
grant select(request_id,order_id,order_item_id,customer_profile_id,quantity,reason) on vetit_return_intake.requests to vetit_return_evidence_runtime;
grant select(request_id,decision_actor_id,reason,policy_reference,decided_at) on vetit_return_intake.decisions to vetit_return_evidence_runtime;
grant select(request_id,staff_actor_id,quantity_received,disposition,inspection_reference,policy_reference,recorded_at) on vetit_return_intake.inspections to vetit_return_evidence_runtime;
create policy evidence_request_read on vetit_return_intake.requests for select to vetit_return_evidence_runtime
 using(vetit_return_intake.evidence_staff() and customer_profile_id<>auth.uid());
create policy evidence_decision_read on vetit_return_intake.decisions for select to vetit_return_evidence_runtime
 using(exists(select 1 from vetit_return_intake.requests r where r.request_id=decisions.request_id));
create policy evidence_inspection_read on vetit_return_intake.inspections for select to vetit_return_evidence_runtime
 using(exists(select 1 from vetit_return_intake.requests r where r.request_id=inspections.request_id));

create table vetit_return_intake.evidence_reviews(
 request_id uuid primary key references vetit_return_intake.inspections(request_id) on delete restrict,
 evidence_id uuid not null unique default gen_random_uuid(),
 reviewer_id uuid not null references public.profiles(id) on delete restrict,
 reported_reason text not null check(reported_reason in ('damaged','wrong_item','not_as_described','changed_mind','other')),
 quantity_received integer not null check(quantity_received between 1 and 999),
 inspection_reference text not null,
 inspection_policy_reference text not null,
 inspection_disposition text not null check(inspection_disposition in ('stock_review_candidate','do_not_restock','specialist_review','routine_condition_confirmed')),
 inspected_at timestamptz not null,
 decision_policy_reference text not null,
 outcome text not null check(outcome in ('claim_corroborated','manual_review')),
 reviewed_at timestamptz not null default clock_timestamp(),
 check(reviewed_at>=inspected_at),
 check(inspection_disposition<>'routine_condition_confirmed' or (reported_reason='changed_mind' and inspection_policy_reference='CM-CONDITION-TEST-V1')),
 check(outcome<>'claim_corroborated' or ((reported_reason in ('damaged','wrong_item','not_as_described') and inspection_disposition in ('stock_review_candidate','do_not_restock'))
  or (reported_reason='changed_mind' and inspection_disposition='routine_condition_confirmed' and inspection_policy_reference='CM-CONDITION-TEST-V1')))
);
alter table vetit_return_intake.evidence_reviews enable row level security;
revoke all on vetit_return_intake.evidence_reviews from public,anon,authenticated,service_role,vetit_return_intake_runtime;
grant select on vetit_return_intake.evidence_reviews to vetit_return_evidence_runtime;
grant insert(request_id,reviewer_id,reported_reason,quantity_received,inspection_reference,inspection_policy_reference,inspection_disposition,inspected_at,decision_policy_reference,outcome)
 on vetit_return_intake.evidence_reviews to vetit_return_evidence_runtime;
create policy evidence_review_read on vetit_return_intake.evidence_reviews for select to vetit_return_evidence_runtime
 using(exists(select 1 from vetit_return_intake.requests r where r.request_id=evidence_reviews.request_id));
create policy evidence_review_insert on vetit_return_intake.evidence_reviews for insert to vetit_return_evidence_runtime
 with check(vetit_return_intake.evidence_staff() and reviewer_id=auth.uid() and exists(
  select 1 from vetit_return_intake.requests r
  join vetit_return_intake.decisions d on d.request_id=r.request_id
  join vetit_return_intake.inspections i on i.request_id=r.request_id
  where r.request_id=evidence_reviews.request_id and r.customer_profile_id<>auth.uid()
   and d.decision_actor_id<>auth.uid() and i.staff_actor_id<>auth.uid() and d.reason='policy_eligible'
   and r.reason=evidence_reviews.reported_reason and r.quantity=i.quantity_received and i.quantity_received=evidence_reviews.quantity_received
   and i.inspection_reference=evidence_reviews.inspection_reference and i.policy_reference=evidence_reviews.inspection_policy_reference
   and i.disposition=evidence_reviews.inspection_disposition and i.recorded_at=evidence_reviews.inspected_at
   and d.policy_reference=evidence_reviews.decision_policy_reference
   and i.recorded_at>=d.decided_at));

-- Only the dedicated trusted staff role can read this non-financial evidence.
-- No private actor IDs or customer profile IDs leave the database.
create function vetit_return_intake.evidence_json(p_request uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('state','recorded','evidenceId',e.evidence_id,'requestId',r.request_id,'orderId',r.order_id,
  'orderItemId',r.order_item_id,'reportedReason',e.reported_reason,'quantityReceived',e.quantity_received,
  'inspectionReference',e.inspection_reference,'inspectionPolicyReference',e.inspection_policy_reference,
  'inspectionDisposition',e.inspection_disposition,'inspectedAt',e.inspected_at,'decisionPolicyReference',e.decision_policy_reference,
  'outcome',e.outcome,'reviewedAt',e.reviewed_at)
 from vetit_return_intake.evidence_reviews e join vetit_return_intake.requests r on r.request_id=e.request_id
 where e.request_id=p_request
$$;
revoke all on function vetit_return_intake.evidence_json(uuid) from public,anon,authenticated,service_role;
grant execute on function vetit_return_intake.evidence_json(uuid) to vetit_return_evidence_runtime;

create function public.vetit_return_evidence(p_order uuid,p_item uuid,p_request uuid) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare receipt jsonb; snapshot jsonb;
begin
 if not vetit_return_intake.evidence_staff() then return jsonb_build_object('state','restricted');end if;
 if p_order is null or p_item is null or p_request is null then return jsonb_build_object('state','invalid_request');end if;
 if not exists(select 1 from vetit_return_intake.requests r where r.request_id=p_request and r.order_id=p_order and r.order_item_id=p_item)
 then return jsonb_build_object('state','not_found');end if;
 receipt:=vetit_return_intake.evidence_json(p_request);
 if receipt is not null then return receipt;end if;
 -- Exact pending snapshot from the database, never from URL fields or a
 -- currently visible queue page. Only expose a boolean about independence.
 select jsonb_build_object('state','pending','requestId',r.request_id,'orderId',r.order_id,'orderItemId',r.order_item_id,
  'reportedReason',r.reason,'quantityReceived',i.quantity_received,'inspectionReference',i.inspection_reference,
  'inspectionPolicyReference',i.policy_reference,'inspectionDisposition',i.disposition,'inspectedAt',i.recorded_at,
  'decisionPolicyReference',d.policy_reference,'mayReview',d.decision_actor_id<>auth.uid() and i.staff_actor_id<>auth.uid())
 into snapshot from vetit_return_intake.requests r join vetit_return_intake.decisions d using(request_id)
 join vetit_return_intake.inspections i using(request_id)
 where r.request_id=p_request and d.reason='policy_eligible' and r.quantity=i.quantity_received
  and i.recorded_at>=d.decided_at and i.recorded_at<=now();
 return coalesce(snapshot,jsonb_build_object('state','not_available'));
end $$;

create function public.vetit_record_return_evidence(p_order uuid,p_item uuid,p_request uuid,p_expected_actor uuid,
 p_reason text,p_quantity integer,p_inspected_at timestamptz,p_inspection_reference text,p_inspection_policy text,
 p_inspection_disposition text,p_decision_policy text,p_outcome text,p_confirmed boolean) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare r record; prior record;
begin
 if not vetit_return_intake.evidence_staff() or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if p_order is null or p_item is null or p_request is null or p_confirmed is distinct from true
  or p_reason is null or p_reason not in ('damaged','wrong_item','not_as_described','changed_mind','other')
  or p_quantity is null or p_quantity not between 1 and 999 or p_inspected_at is null
  or p_inspection_reference is null or p_inspection_reference !~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'
  or p_inspection_policy is null or p_inspection_policy !~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'
  or p_decision_policy is null or p_decision_policy !~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'
  or p_inspection_disposition is null or p_inspection_disposition not in ('stock_review_candidate','do_not_restock','specialist_review','routine_condition_confirmed')
  or p_outcome is null or p_outcome not in ('claim_corroborated','manual_review')
 then return jsonb_build_object('state','invalid_request');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-return-intake:'||p_item::text,0));
 if not exists(select 1 from vetit_return_intake.requests x where x.request_id=p_request and x.order_id=p_order and x.order_item_id=p_item)
 then return jsonb_build_object('state','not_found');end if;
 select x.reason,x.quantity,d.decision_actor_id,d.reason decision_reason,d.policy_reference decision_policy,d.decided_at,
 i.staff_actor_id,i.quantity_received,i.disposition,i.inspection_reference,i.policy_reference inspection_policy,i.recorded_at
 into r from vetit_return_intake.requests x join vetit_return_intake.decisions d using(request_id)
 join vetit_return_intake.inspections i using(request_id) where x.request_id=p_request;
 if not found then return jsonb_build_object('state','not_available');end if;
 if r.decision_actor_id=auth.uid() or r.staff_actor_id=auth.uid() then return jsonb_build_object('state','restricted');end if;
 if r.reason<>p_reason or r.quantity<>p_quantity or r.quantity_received<>p_quantity or r.recorded_at<>p_inspected_at
  or r.inspection_reference<>p_inspection_reference or r.inspection_policy<>p_inspection_policy
  or r.disposition<>p_inspection_disposition or r.decision_policy<>p_decision_policy
 then return jsonb_build_object('state','conflict');end if;
 if r.decision_reason<>'policy_eligible' or r.recorded_at<r.decided_at or r.recorded_at>clock_timestamp()
 then return jsonb_build_object('state','not_available');end if;
 if p_outcome='claim_corroborated' and not ((r.reason in ('damaged','wrong_item','not_as_described') and r.disposition in ('stock_review_candidate','do_not_restock'))
  or (r.reason='changed_mind' and r.disposition='routine_condition_confirmed' and r.inspection_policy='CM-CONDITION-TEST-V1'))
 then return jsonb_build_object('state','manual_review_required');end if;
 select reviewer_id,outcome into prior from vetit_return_intake.evidence_reviews where request_id=p_request;
 if found then
  if prior.reviewer_id<>auth.uid() or prior.outcome<>p_outcome then return jsonb_build_object('state','conflict');end if;
 else
  insert into vetit_return_intake.evidence_reviews(request_id,reviewer_id,reported_reason,quantity_received,inspection_reference,inspection_policy_reference,inspection_disposition,inspected_at,decision_policy_reference,outcome)
   values(p_request,auth.uid(),r.reason,r.quantity_received,r.inspection_reference,r.inspection_policy,r.disposition,r.recorded_at,r.decision_policy,p_outcome)
   on conflict do nothing;
  if not found then return jsonb_build_object('state','conflict');end if;
 end if;
 return vetit_return_intake.evidence_json(p_request);
end $$;

grant create on schema public to vetit_return_evidence_runtime;
alter function public.vetit_return_evidence(uuid,uuid,uuid) owner to vetit_return_evidence_runtime;
alter function public.vetit_record_return_evidence(uuid,uuid,uuid,uuid,text,integer,timestamptz,text,text,text,text,text,boolean) owner to vetit_return_evidence_runtime;
revoke create on schema public from vetit_return_evidence_runtime;
revoke all on function public.vetit_return_evidence(uuid,uuid,uuid),public.vetit_record_return_evidence(uuid,uuid,uuid,uuid,text,integer,timestamptz,text,text,text,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.vetit_return_evidence(uuid,uuid,uuid),public.vetit_record_return_evidence(uuid,uuid,uuid,uuid,text,integer,timestamptz,text,text,text,text,text,boolean) to authenticated;
commit;
