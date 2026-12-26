-- Disposable, Test-only return request and staff referral. No payment,
-- inventory, shipment, return authorisation or inspection mutations.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$' or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required'; end if;
end $guard$;
create schema vetit_return_intake;
revoke all on schema vetit_return_intake from public,anon,authenticated,service_role;
create role vetit_return_intake_runtime nologin noinherit nobypassrls;
grant usage on schema vetit_return_intake,public,auth to vetit_return_intake_runtime;
grant execute on function auth.uid(),auth.jwt() to vetit_return_intake_runtime;
create function vetit_return_intake.member() returns boolean language sql stable set search_path='' as $$
 select auth.uid() is not null and coalesce(auth.jwt()->>'is_anonymous','false')<>'true'
$$;
create function vetit_return_intake.staff() returns boolean language sql stable set search_path='' as $$
 select vetit_return_intake.member() and coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false)
$$;
grant select(id,customer_profile_id,order_status,market_code,currency_code) on public.orders to vetit_return_intake_runtime;
grant select(id,order_id,business_id,product_variant_id,quantity,currency_code) on public.order_items to vetit_return_intake_runtime;
grant select(id,order_id,business_id,status,shipped_at,delivered_at) on public.fulfilments to vetit_return_intake_runtime;
grant select(fulfilment_id,order_item_id,quantity_shipped) on public.fulfilment_items to vetit_return_intake_runtime;
create policy return_intake_order_read on public.orders for select to vetit_return_intake_runtime
 using(vetit_return_intake.member() and (customer_profile_id=auth.uid() or vetit_return_intake.staff()));
create policy return_intake_item_read on public.order_items for select to vetit_return_intake_runtime
 using(exists(select 1 from public.orders o where o.id=order_items.order_id));
create policy return_intake_fulfilment_read on public.fulfilments for select to vetit_return_intake_runtime
 using(exists(select 1 from public.orders o where o.id=fulfilments.order_id));
-- See allocations for a visible item even when the linked parcel is not
-- visible. The LEFT JOIN in delivered_units then rejects a foreign parcel.
create policy return_intake_allocation_read on public.fulfilment_items for select to vetit_return_intake_runtime
 using(exists(select 1 from public.order_items i where i.id=fulfilment_items.order_item_id));
create function vetit_return_intake.delivered_units(p_order_id uuid,p_item_id uuid) returns integer
language sql stable security invoker set search_path='' as $$
 select coalesce((
  select case
   when count(a.fulfilment_id)>500
    or coalesce(bool_or(f.id is null or f.order_id<>i.order_id or f.business_id<>i.business_id
      or a.quantity_shipped not between 1 and i.quantity
      or (f.status='delivered' and (f.shipped_at is null or f.delivered_at is null or f.delivered_at<f.shipped_at or f.delivered_at>now()))
      or (f.status<>'delivered' and f.delivered_at is not null)
      or (f.status='shipped' and f.shipped_at is null)),false)
    or coalesce(sum(a.quantity_shipped) filter(where f.status<>'cancelled'),0)>i.quantity
   then 0 else coalesce(sum(a.quantity_shipped) filter(where f.status='delivered'),0)::integer end
  from public.order_items i join public.orders o on o.id=i.order_id
  join public.fulfilment_items a on a.order_item_id=i.id
  left join public.fulfilments f on f.id=a.fulfilment_id
  where i.id=p_item_id and i.order_id=p_order_id and o.market_code='IN' and o.currency_code='INR' and i.currency_code='INR'
    and i.product_variant_id is not null and o.order_status in ('confirmed','processing','fulfilled')
  group by i.id,i.quantity
 ),0)
$$;
create table vetit_return_intake.requests(
 request_id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.orders(id) on delete restrict,
 order_item_id uuid not null unique references public.order_items(id) on delete restrict,
 customer_profile_id uuid not null references public.profiles(id) on delete restrict,
 quantity integer not null check(quantity between 1 and 999),
 reason text not null check(reason in ('damaged','wrong_item','not_as_described','changed_mind','other')),
 requested_at timestamptz not null default clock_timestamp()
);
create table vetit_return_intake.reviews(
 request_id uuid primary key references vetit_return_intake.requests(request_id) on delete restrict,
 reviewer_profile_id uuid not null references public.profiles(id) on delete restrict,
 disposition text not null check(disposition in ('refer_for_return_validation','support_review')),
 reviewed_at timestamptz not null default clock_timestamp()
);
create index return_intake_order on vetit_return_intake.requests(order_id,order_item_id);
create index return_intake_queue on vetit_return_intake.requests(requested_at,request_id);
-- The allocation lookup is item-scoped; existing unique fulfilment/item
-- index has the reverse leading column.
create index return_intake_allocations on public.fulfilment_items(order_item_id);
alter table vetit_return_intake.requests enable row level security;
alter table vetit_return_intake.reviews enable row level security;
revoke all on vetit_return_intake.requests,vetit_return_intake.reviews from public,anon,authenticated,service_role;
grant select on vetit_return_intake.requests to vetit_return_intake_runtime;
grant insert(order_id,order_item_id,customer_profile_id,quantity,reason) on vetit_return_intake.requests to vetit_return_intake_runtime;
grant select(request_id,disposition,reviewed_at),insert(request_id,reviewer_profile_id,disposition) on vetit_return_intake.reviews to vetit_return_intake_runtime;
create policy return_request_read on vetit_return_intake.requests for select to vetit_return_intake_runtime
 using(vetit_return_intake.member() and (customer_profile_id=auth.uid() or vetit_return_intake.staff()));
create policy return_request_insert on vetit_return_intake.requests for insert to vetit_return_intake_runtime
 with check(vetit_return_intake.member() and customer_profile_id=auth.uid()
  and exists(select 1 from public.orders o where o.id=order_id and o.customer_profile_id=auth.uid())
  and quantity<=vetit_return_intake.delivered_units(order_id,order_item_id));
create policy return_review_read on vetit_return_intake.reviews for select to vetit_return_intake_runtime
 using(exists(select 1 from vetit_return_intake.requests r where r.request_id=reviews.request_id));
create policy return_review_insert on vetit_return_intake.reviews for insert to vetit_return_intake_runtime
 with check(vetit_return_intake.staff() and reviewer_profile_id=auth.uid() and exists(
   select 1 from vetit_return_intake.requests r where r.request_id=reviews.request_id and r.customer_profile_id<>auth.uid()
    and (disposition='support_review' or r.quantity<=vetit_return_intake.delivered_units(r.order_id,r.order_item_id))));
create function vetit_return_intake.review_json(p_request_id uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('disposition',r.disposition,'reviewedAt',r.reviewed_at) from vetit_return_intake.reviews r where r.request_id=p_request_id
$$;
create function vetit_return_intake.request_json(r vetit_return_intake.requests) returns jsonb language sql stable set search_path='' as $$
 select jsonb_strip_nulls(jsonb_build_object('requestId',r.request_id,'orderId',r.order_id,'orderItemId',r.order_item_id,
  'quantity',r.quantity,'reason',r.reason,'requestedAt',r.requested_at,'review',vetit_return_intake.review_json(r.request_id)))
$$;
revoke all on all functions in schema vetit_return_intake from public,anon,authenticated,service_role;
grant execute on all functions in schema vetit_return_intake to vetit_return_intake_runtime;
create function public.vetit_buyer_return_intakes(p_order_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare rows jsonb;
begin
 if not vetit_return_intake.member() or not exists(select 1 from public.orders o where o.id=p_order_id and o.customer_profile_id=auth.uid())
 then return jsonb_build_object('state','not_found');end if;
 if (select count(*) from public.order_items where order_id=p_order_id)>100 then return jsonb_build_object('state','unavailable');end if;
 select coalesce(jsonb_agg(jsonb_build_object('orderItemId',i.id,'recordedDeliveredQuantity',vetit_return_intake.delivered_units(p_order_id,i.id),
  'request',case when r.request_id is null then null else vetit_return_intake.request_json(r) end) order by i.id),'[]'::jsonb)
 into rows from public.order_items i left join vetit_return_intake.requests r on r.order_item_id=i.id and r.order_id=i.order_id and r.customer_profile_id=auth.uid()
 where i.order_id=p_order_id;
 return jsonb_build_object('state','available','orderId',p_order_id,'rows',rows);
end $$;
create function public.vetit_request_item_return(p_order_id uuid,p_item_id uuid,p_quantity integer,p_reason text) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare r vetit_return_intake.requests%rowtype;
begin
 if not vetit_return_intake.member() or not exists(select 1 from public.orders o join public.order_items i on i.order_id=o.id
 where o.id=p_order_id and i.id=p_item_id and o.customer_profile_id=auth.uid()) then return jsonb_build_object('state','not_found');end if;
 if p_quantity is null or p_quantity not between 1 and 999 or p_reason is null or p_reason not in ('damaged','wrong_item','not_as_described','changed_mind','other')
 then return jsonb_build_object('state','invalid_request');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-return-intake:'||p_item_id::text,0));
 select * into r from vetit_return_intake.requests where order_item_id=p_item_id and order_id=p_order_id and customer_profile_id=auth.uid();
 if not found then
  if (select count(*) from public.order_items where order_id=p_order_id)>100 or p_quantity>vetit_return_intake.delivered_units(p_order_id,p_item_id)
  then return jsonb_build_object('state','not_available');end if;
  insert into vetit_return_intake.requests(order_id,order_item_id,customer_profile_id,quantity,reason)
  values(p_order_id,p_item_id,auth.uid(),p_quantity,p_reason) returning * into r;
 end if;
 if r.quantity<>p_quantity or r.reason<>p_reason then return jsonb_build_object('state','conflict');end if;
 return vetit_return_intake.request_json(r)||jsonb_build_object('state','requested');
end $$;
create function public.vetit_review_item_return(p_order_id uuid,p_item_id uuid,p_request_id uuid,p_disposition text) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare r vetit_return_intake.requests%rowtype; outcome jsonb;
begin
 if not vetit_return_intake.staff() then return jsonb_build_object('state','restricted');end if;
 if p_disposition is null or p_disposition not in ('refer_for_return_validation','support_review') then return jsonb_build_object('state','invalid_request');end if;
 select * into r from vetit_return_intake.requests where request_id=p_request_id and order_id=p_order_id and order_item_id=p_item_id and customer_profile_id<>auth.uid();
 if not found then return jsonb_build_object('state','not_found');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-return-intake:'||p_item_id::text,0));
 outcome:=vetit_return_intake.review_json(p_request_id);
 if outcome is null then
  if p_disposition='refer_for_return_validation' and r.quantity>vetit_return_intake.delivered_units(r.order_id,r.order_item_id) then return jsonb_build_object('state','not_available');end if;
  insert into vetit_return_intake.reviews(request_id,reviewer_profile_id,disposition) values(p_request_id,auth.uid(),p_disposition);
  outcome:=vetit_return_intake.review_json(p_request_id);
 end if;
 if outcome->>'disposition'<>p_disposition then return jsonb_build_object('state','conflict');end if;
 return vetit_return_intake.request_json(r)||jsonb_build_object('state','reviewed');
end $$;
create function public.vetit_return_intake_queue(p_after_at timestamptz default null,p_after_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare rows jsonb;more boolean;
begin
 if not vetit_return_intake.staff() then return jsonb_build_object('state','restricted');end if;
 if (p_after_at is null)<>(p_after_id is null) then return jsonb_build_object('state','invalid_request');end if;
 with candidates as (select r,r.requested_at,r.request_id from vetit_return_intake.requests r
 where p_after_at is null or (r.requested_at,r.request_id)>(p_after_at,p_after_id) order by r.requested_at,r.request_id limit 26),
 page as(select *,row_number() over(order by requested_at,request_id) n from candidates)
 select coalesce(jsonb_agg(vetit_return_intake.request_json(r)||jsonb_build_object('recordedDeliveredQuantity',vetit_return_intake.delivered_units((r).order_id,(r).order_item_id),'own',(r).customer_profile_id=auth.uid()) order by requested_at,request_id) filter(where n<=25),'[]'::jsonb),count(*)>25 into rows,more from page;
 return jsonb_build_object('state','available','rows',rows,'more',more);
end $$;
grant create on schema public to vetit_return_intake_runtime;
alter function public.vetit_buyer_return_intakes(uuid) owner to vetit_return_intake_runtime;
alter function public.vetit_request_item_return(uuid,uuid,integer,text) owner to vetit_return_intake_runtime;
alter function public.vetit_review_item_return(uuid,uuid,uuid,text) owner to vetit_return_intake_runtime;
alter function public.vetit_return_intake_queue(timestamptz,uuid) owner to vetit_return_intake_runtime;
revoke create on schema public from vetit_return_intake_runtime;
revoke all on function public.vetit_buyer_return_intakes(uuid),public.vetit_request_item_return(uuid,uuid,integer,text),public.vetit_review_item_return(uuid,uuid,uuid,text),public.vetit_return_intake_queue(timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.vetit_buyer_return_intakes(uuid),public.vetit_request_item_return(uuid,uuid,integer,text),public.vetit_review_item_return(uuid,uuid,uuid,text),public.vetit_return_intake_queue(timestamptz,uuid) to authenticated;
commit;
