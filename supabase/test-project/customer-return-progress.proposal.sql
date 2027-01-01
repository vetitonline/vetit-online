-- Disposable Test candidate; requires customer-return-decision.proposal.sql.
-- Record actual staff-confirmed evidence, not carrier events, money or stock.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$' or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required'; end if;
end $guard$;
create table vetit_return_intake.arrangements(
 request_id uuid primary key references vetit_return_intake.decisions(request_id) on delete restrict,
 staff_actor_id uuid not null references public.profiles(id) on delete restrict,
 method text not null check(method in ('collection_instructions','dropoff_instructions')),
 instruction_reference text not null unique check(instruction_reference ~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'),
 recorded_at timestamptz not null default clock_timestamp()
);
create table vetit_return_intake.inspections(
 request_id uuid primary key references vetit_return_intake.arrangements(request_id) on delete restrict,
 staff_actor_id uuid not null references public.profiles(id) on delete restrict,
 quantity_received integer not null check(quantity_received between 1 and 999),
 disposition text not null check(disposition in ('stock_review_candidate','do_not_restock','specialist_review','routine_condition_confirmed')),
 inspection_reference text not null unique check(inspection_reference ~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'),
 policy_reference text not null check(policy_reference ~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'),
 recorded_at timestamptz not null default clock_timestamp(),
 check(disposition<>'routine_condition_confirmed' or policy_reference='CM-CONDITION-TEST-V1')
);
alter table vetit_return_intake.arrangements enable row level security;
alter table vetit_return_intake.inspections enable row level security;
revoke all on vetit_return_intake.arrangements,vetit_return_intake.inspections from public,anon,authenticated,service_role;
grant select(request_id,method,instruction_reference,recorded_at),insert(request_id,staff_actor_id,method,instruction_reference) on vetit_return_intake.arrangements to vetit_return_intake_runtime;
grant select(request_id,quantity_received,disposition,inspection_reference,policy_reference,recorded_at),
 insert(request_id,staff_actor_id,quantity_received,disposition,inspection_reference,policy_reference) on vetit_return_intake.inspections to vetit_return_intake_runtime;
create policy return_arrangement_read on vetit_return_intake.arrangements for select to vetit_return_intake_runtime
 using(exists(select 1 from vetit_return_intake.requests r where r.request_id=arrangements.request_id));
create policy return_inspection_read on vetit_return_intake.inspections for select to vetit_return_intake_runtime
 using(exists(select 1 from vetit_return_intake.requests r where r.request_id=inspections.request_id));
create policy return_arrangement_insert on vetit_return_intake.arrangements for insert to vetit_return_intake_runtime
 with check(vetit_return_intake.staff() and staff_actor_id=auth.uid() and exists(
  select 1 from vetit_return_intake.requests r join vetit_return_intake.decisions d on d.request_id=r.request_id
  where r.request_id=arrangements.request_id and r.customer_profile_id<>auth.uid() and d.reason='policy_eligible'
   and arrangements.recorded_at>=d.decided_at and r.quantity<=vetit_return_intake.delivered_units(r.order_id,r.order_item_id)));
-- Current category is a conservative source-side constraint, not proof of
-- purchased policy. The payment planner still checks both purchase and current release.
grant select(listing_id) on public.order_items to vetit_return_intake_runtime;
grant select(id,category_id,business_id,kind) on public.listings to vetit_return_intake_runtime;
grant select(id,slug,kind) on public.categories to vetit_return_intake_runtime;
create policy routine_condition_listing_read on public.listings for select to vetit_return_intake_runtime
 using(vetit_return_intake.staff() and exists(select 1 from public.order_items i where i.listing_id=listings.id and i.business_id=listings.business_id));
create policy routine_condition_category_read on public.categories for select to vetit_return_intake_runtime using(vetit_return_intake.staff());
create function vetit_return_intake.routine_condition_category_allowed(p_order uuid,p_item uuid) returns boolean
language sql stable set search_path='' as $routine$
 select exists(select 1 from public.order_items i join public.listings l on l.id=i.listing_id and l.business_id=i.business_id and l.kind='product'
 join public.categories c on c.id=l.category_id and c.kind in ('product','both')
 where vetit_return_intake.staff() and i.order_id=p_order and i.id=p_item and c.slug in
 ('pet-toys','pet-walking','aquatic-tanks','aquatic-filtration','bird-housing','bird-enrichment','small-animal-housing','herp-lighting','farm-equipment','equine-tack','poultry-housing','poultry-feeding-equipment'))
$routine$;
revoke all on function vetit_return_intake.routine_condition_category_allowed(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function vetit_return_intake.routine_condition_category_allowed(uuid,uuid) to vetit_return_intake_runtime;
create policy return_inspection_insert on vetit_return_intake.inspections for insert to vetit_return_intake_runtime
 with check(vetit_return_intake.staff() and staff_actor_id=auth.uid() and exists(
  select 1 from vetit_return_intake.requests r join vetit_return_intake.decisions d on d.request_id=r.request_id
   join vetit_return_intake.arrangements a on a.request_id=r.request_id
  where r.request_id=inspections.request_id and r.customer_profile_id<>auth.uid() and d.reason='policy_eligible'
   and inspections.recorded_at>=a.recorded_at and inspections.quantity_received=r.quantity
   and (inspections.disposition<>'routine_condition_confirmed' or (r.reason='changed_mind' and inspections.policy_reference='CM-CONDITION-TEST-V1' and vetit_return_intake.routine_condition_category_allowed(r.order_id,r.order_item_id)))
   and r.quantity<=vetit_return_intake.delivered_units(r.order_id,r.order_item_id)));
create function vetit_return_intake.arrangement_json(p_request_id uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('method',a.method,'recordedAt',a.recorded_at) from vetit_return_intake.arrangements a where a.request_id=p_request_id
$$;
create function vetit_return_intake.inspection_json(p_request_id uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('quantityReceived',i.quantity_received,'recordedAt',i.recorded_at) from vetit_return_intake.inspections i where i.request_id=p_request_id
$$;
create function vetit_return_intake.staff_progress_json(p_request_id uuid) returns jsonb language sql stable set search_path='' as $$
 select case when not vetit_return_intake.staff() then '{}'::jsonb else
 coalesce((select jsonb_build_object('instructionReference',a.instruction_reference) from vetit_return_intake.arrangements a where a.request_id=p_request_id),'{}'::jsonb)
 ||coalesce((select jsonb_build_object('inspectionReference',i.inspection_reference,'inspectionDisposition',i.disposition,'inspectionPolicyReference',i.policy_reference) from vetit_return_intake.inspections i where i.request_id=p_request_id),'{}'::jsonb) end
$$;
revoke all on function vetit_return_intake.arrangement_json(uuid),vetit_return_intake.inspection_json(uuid),vetit_return_intake.staff_progress_json(uuid) from public,anon,authenticated,service_role;
grant execute on function vetit_return_intake.arrangement_json(uuid),vetit_return_intake.inspection_json(uuid),vetit_return_intake.staff_progress_json(uuid) to vetit_return_intake_runtime;
create or replace function vetit_return_intake.request_json(r vetit_return_intake.requests) returns jsonb language sql stable set search_path='' as $$
 select jsonb_strip_nulls(jsonb_build_object('requestId',r.request_id,'orderId',r.order_id,'orderItemId',r.order_item_id,
  'quantity',r.quantity,'reason',r.reason,'requestedAt',r.requested_at,'review',vetit_return_intake.review_json(r.request_id),
  'decision',vetit_return_intake.decision_json(r.request_id),'arrangement',vetit_return_intake.arrangement_json(r.request_id),'inspection',vetit_return_intake.inspection_json(r.request_id)))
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
 ||vetit_return_intake.staff_progress_json((r).request_id)
 order by requested_at,request_id) filter(where n<=25),'[]'::jsonb),count(*)>25 into rows,more from page;
 return jsonb_build_object('state','available','rows',rows,'more',more);
end $$;
create function public.vetit_record_return_progress(p_order_id uuid,p_item_id uuid,p_request_id uuid,p_expected_actor uuid,
 p_quantity integer,p_expected_at timestamptz,p_stage text,p_detail text,p_reference text,p_policy_reference text,p_confirmed boolean)
 returns jsonb language plpgsql security definer set search_path='' set row_security=on as $$
declare r vetit_return_intake.requests%rowtype; approved_at timestamptz; approved_policy text; arranged_at timestamptz; existing_detail text; existing_ref text; existing_policy text;
begin
 if not vetit_return_intake.staff() or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if p_confirmed is distinct from true or p_order_id is null or p_item_id is null or p_request_id is null or p_quantity is null or p_quantity not between 1 and 999
 or p_expected_at is null or p_stage is null or p_stage not in ('arrange','inspect') or p_detail is null
 or (p_stage='arrange' and p_detail not in ('collection_instructions','dropoff_instructions'))
 or (p_stage='inspect' and p_detail not in ('stock_review_candidate','do_not_restock','specialist_review','routine_condition_confirmed'))
 or p_reference is null or p_reference !~ '^[A-Z0-9][A-Z0-9._-]{2,63}$' or p_policy_reference is null or p_policy_reference !~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'
 then return jsonb_build_object('state','invalid_request');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-return-intake:'||p_item_id::text,0));
 select * into r from vetit_return_intake.requests where request_id=p_request_id and order_id=p_order_id and order_item_id=p_item_id and customer_profile_id<>auth.uid();
 if not found then return jsonb_build_object('state','not_found');end if;
 select d.decided_at,d.policy_reference into approved_at,approved_policy from vetit_return_intake.decisions d where d.request_id=r.request_id and d.reason='policy_eligible';
 if not found then return jsonb_build_object('state','not_available');end if;
 if p_quantity<>r.quantity then return jsonb_build_object('state','conflict');end if;
 if p_detail='routine_condition_confirmed' and (r.reason<>'changed_mind' or p_policy_reference<>'CM-CONDITION-TEST-V1' or not vetit_return_intake.routine_condition_category_allowed(r.order_id,r.order_item_id))
 then return jsonb_build_object('state','invalid_request');end if;
 if p_stage='arrange' then
  if p_expected_at<>approved_at or p_policy_reference<>approved_policy then return jsonb_build_object('state','conflict');end if;
  select a.method,a.instruction_reference into existing_detail,existing_ref from vetit_return_intake.arrangements a where a.request_id=r.request_id;
  if found then
   if existing_detail<>p_detail or existing_ref<>p_reference then return jsonb_build_object('state','conflict');end if;
  else
   if r.quantity>vetit_return_intake.delivered_units(r.order_id,r.order_item_id) then return jsonb_build_object('state','not_available');end if;
   insert into vetit_return_intake.arrangements(request_id,staff_actor_id,method,instruction_reference) values(r.request_id,auth.uid(),p_detail,p_reference) on conflict do nothing;
   if not found then return jsonb_build_object('state','conflict');end if;
  end if;
 else
  select a.recorded_at into arranged_at from vetit_return_intake.arrangements a where a.request_id=r.request_id;
  if not found then return jsonb_build_object('state','not_available');end if;
  if p_expected_at<>arranged_at then return jsonb_build_object('state','conflict');end if;
  select i.disposition,i.inspection_reference,i.policy_reference into existing_detail,existing_ref,existing_policy from vetit_return_intake.inspections i where i.request_id=r.request_id;
  if found then
   if existing_detail<>p_detail or existing_ref<>p_reference or existing_policy<>p_policy_reference then return jsonb_build_object('state','conflict');end if;
  else
   if r.quantity>vetit_return_intake.delivered_units(r.order_id,r.order_item_id) then return jsonb_build_object('state','not_available');end if;
   insert into vetit_return_intake.inspections(request_id,staff_actor_id,quantity_received,disposition,inspection_reference,policy_reference)
   values(r.request_id,auth.uid(),r.quantity,p_detail,p_reference,p_policy_reference) on conflict do nothing;
   if not found then return jsonb_build_object('state','conflict');end if;
  end if;
 end if;
 return vetit_return_intake.request_json(r)||vetit_return_intake.staff_progress_json(r.request_id)||jsonb_build_object('state','recorded','decisionPolicyReference',approved_policy);
end $$;
grant create on schema public to vetit_return_intake_runtime;
alter function public.vetit_record_return_progress(uuid,uuid,uuid,uuid,integer,timestamptz,text,text,text,text,boolean) owner to vetit_return_intake_runtime;
revoke create on schema public from vetit_return_intake_runtime;
revoke all on function public.vetit_record_return_progress(uuid,uuid,uuid,uuid,integer,timestamptz,text,text,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.vetit_record_return_progress(uuid,uuid,uuid,uuid,integer,timestamptz,text,text,text,text,boolean) to authenticated;
commit;
