-- Disposable Test only after customer-return-progress.proposal.sql.
-- Category signal for staff triage; does not classify historic purchases, deny
-- claims, create purchase snapshots, authorize returns, refund or restock.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$' or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required'; end if;
end $guard$;
grant select(listing_id) on public.order_items to vetit_return_intake_runtime;
grant select(id,category_id,business_id,kind) on public.listings to vetit_return_intake_runtime;
grant select(id,slug,kind) on public.categories to vetit_return_intake_runtime;
create policy return_safety_listing_read on public.listings for select to vetit_return_intake_runtime
 using(vetit_return_intake.staff() and exists(select 1 from public.order_items i where i.listing_id=listings.id and i.business_id=listings.business_id));
create policy return_safety_category_read on public.categories for select to vetit_return_intake_runtime using(vetit_return_intake.staff());
create function vetit_return_intake.current_category_slug(p_order_id uuid,p_item_id uuid) returns text language sql stable set search_path='' as $$
 select c.slug from public.order_items i join public.listings l on l.id=i.listing_id and l.business_id=i.business_id and l.kind='product'
 join public.categories c on c.id=l.category_id and c.kind in ('product','both')
 where vetit_return_intake.staff() and i.order_id=p_order_id and i.id=p_item_id
$$;
revoke all on function vetit_return_intake.current_category_slug(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function vetit_return_intake.current_category_slug(uuid,uuid) to vetit_return_intake_runtime;
create or replace function public.vetit_return_intake_queue(p_after_at timestamptz default null,p_after_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare rows jsonb;more boolean;
begin
 if not vetit_return_intake.staff() then return jsonb_build_object('state','restricted');end if;
 if (p_after_at is null)<>(p_after_id is null) then return jsonb_build_object('state','invalid_request');end if;
 with candidates as (select r,r.requested_at,r.request_id from vetit_return_intake.requests r
 where p_after_at is null or (r.requested_at,r.request_id)>(p_after_at,p_after_id) order by r.requested_at,r.request_id limit 26),
 page as(select *,row_number() over(order by requested_at,request_id) n from candidates)
 select coalesce(jsonb_agg(vetit_return_intake.request_json(r)||jsonb_build_object('recordedDeliveredQuantity',vetit_return_intake.delivered_units((r).order_id,(r).order_item_id),'own',(r).customer_profile_id=auth.uid(),
 'currentCategorySlug',vetit_return_intake.current_category_slug((r).order_id,(r).order_item_id))
 ||coalesce((select jsonb_build_object('decisionPolicyReference',d.policy_reference) from vetit_return_intake.decisions d where d.request_id=(r).request_id),'{}'::jsonb)
 ||vetit_return_intake.staff_progress_json((r).request_id)
 order by requested_at,request_id) filter(where n<=25),'[]'::jsonb),count(*)>25 into rows,more from page;
 return jsonb_build_object('state','available','rows',rows,'more',more);
end $$;
-- Separate filtered staff read; the original unfiltered contract remains intact.
-- The stage is determined from durable workflow evidence before the bounded
-- keyset page, never from a current catalogue signal or financial eligibility.
create function public.vetit_return_intake_queue_stage(p_stage text,p_after_at timestamptz,p_after_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare rows jsonb;more boolean;
begin
 if not vetit_return_intake.staff() then return jsonb_build_object('state','restricted');end if;
 if p_stage is null or p_stage not in ('awaiting_review','support_review','awaiting_decision','awaiting_instructions','awaiting_inspection','inspected','declined')
  or (p_after_at is null)<>(p_after_id is null) then return jsonb_build_object('state','invalid_request');end if;
 with candidates as (
  select r,r.requested_at,r.request_id from vetit_return_intake.requests r
  left join vetit_return_intake.reviews v on v.request_id=r.request_id
  left join vetit_return_intake.decisions d on d.request_id=r.request_id
  left join vetit_return_intake.arrangements a on a.request_id=r.request_id
  left join vetit_return_intake.inspections i on i.request_id=r.request_id
  where (p_after_at is null or (r.requested_at,r.request_id)>(p_after_at,p_after_id))
   and p_stage=case when v.request_id is null then 'awaiting_review'
    when v.disposition='support_review' then 'support_review'
    when d.request_id is null then 'awaiting_decision'
    when d.reason<>'policy_eligible' then 'declined'
    when a.request_id is null then 'awaiting_instructions'
    when i.request_id is null then 'awaiting_inspection'
    else 'inspected' end
  order by r.requested_at,r.request_id limit 26),
 page as(select *,row_number() over(order by requested_at,request_id) n from candidates)
 select coalesce(jsonb_agg(vetit_return_intake.request_json(r)||jsonb_build_object('recordedDeliveredQuantity',vetit_return_intake.delivered_units((r).order_id,(r).order_item_id),'own',(r).customer_profile_id=auth.uid(),
 'currentCategorySlug',vetit_return_intake.current_category_slug((r).order_id,(r).order_item_id))
 ||coalesce((select jsonb_build_object('decisionPolicyReference',d.policy_reference) from vetit_return_intake.decisions d where d.request_id=(r).request_id),'{}'::jsonb)
 ||vetit_return_intake.staff_progress_json((r).request_id)
 order by requested_at,request_id) filter(where n<=25),'[]'::jsonb),count(*)>25 into rows,more from page;
 return jsonb_build_object('state','available','stage',p_stage,'rows',rows,'more',more);
end $$;
grant create on schema public to vetit_return_intake_runtime;
alter function public.vetit_return_intake_queue_stage(text,timestamptz,uuid) owner to vetit_return_intake_runtime;
revoke create on schema public from vetit_return_intake_runtime;
revoke all on function public.vetit_return_intake_queue_stage(text,timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.vetit_return_intake_queue_stage(text,timestamptz,uuid) to authenticated;
commit;
