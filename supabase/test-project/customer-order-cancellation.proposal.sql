-- Unapplied disposable Test intake. A request is NOT cancellation/refund approval.
begin;
do $guard$ begin
 if current_database()<>'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback database required'; end if;
end $guard$;
create schema vetit_customer_care;
revoke all on schema vetit_customer_care from public,anon,authenticated;
create role vetit_cancel_intake_reader nologin noinherit nobypassrls;
grant usage on schema vetit_customer_care,public,auth to vetit_cancel_intake_reader;
grant execute on function auth.uid(),auth.jwt() to vetit_cancel_intake_reader;
create table vetit_customer_care.cancellation_intakes (
 request_id uuid primary key default gen_random_uuid(),
 order_id uuid not null unique references public.orders(id) on delete restrict,
 customer_profile_id uuid not null,
 reason text not null check(reason in ('changed_mind','incorrect_order','delivery_concern','other')),
 requested_at timestamptz not null default clock_timestamp()
);
alter table vetit_customer_care.cancellation_intakes enable row level security;
revoke all on vetit_customer_care.cancellation_intakes from public,anon,authenticated;
grant select on vetit_customer_care.cancellation_intakes to vetit_cancel_intake_reader;
grant insert(order_id,customer_profile_id,reason) on vetit_customer_care.cancellation_intakes to vetit_cancel_intake_reader;
grant select(id,customer_profile_id,order_status,market_code,currency_code) on public.orders to vetit_cancel_intake_reader;
grant select(order_id,status,shipped_at,delivered_at) on public.fulfilments to vetit_cancel_intake_reader;
create policy cancel_order_read on public.orders for select to vetit_cancel_intake_reader
 using(customer_profile_id=(select auth.uid()) or coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false));
create policy cancel_fulfilment_read on public.fulfilments for select to vetit_cancel_intake_reader
 using(exists(select 1 from public.orders o where o.id=fulfilments.order_id));
create policy cancel_intake_read on vetit_customer_care.cancellation_intakes for select to vetit_cancel_intake_reader
 using(customer_profile_id=(select auth.uid()) or coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false));
-- This helper is private and uses RLS. The intake is eligible only on an
-- existing owned confirmation with at least one entirely unshipped parcel.
create function vetit_customer_care.unshipped_order(p_order_id uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.orders o where o.id=p_order_id
  and o.order_status in ('confirmed','processing') and o.market_code='IN' and o.currency_code='INR')
 and exists(select 1 from public.fulfilments f where f.order_id=p_order_id)
 and not exists(select 1 from public.fulfilments f where f.order_id=p_order_id
    and (f.status not in ('pending','packed') or f.shipped_at is not null or f.delivered_at is not null))
$$;
revoke all on function vetit_customer_care.unshipped_order(uuid) from public,anon,authenticated;
grant execute on function vetit_customer_care.unshipped_order(uuid) to vetit_cancel_intake_reader;
create policy cancel_intake_insert on vetit_customer_care.cancellation_intakes for insert to vetit_cancel_intake_reader
 with check(customer_profile_id=(select auth.uid())
 and exists(select 1 from public.orders o where o.id=order_id and o.customer_profile_id=(select auth.uid()))
 and vetit_customer_care.unshipped_order(order_id));
-- Immutable staff triage only; this is neither cancellation approval nor a refund.
create table vetit_customer_care.cancellation_reviews (
 request_id uuid primary key references vetit_customer_care.cancellation_intakes(request_id) on delete restrict,
 reviewer_profile_id uuid not null,
 disposition text not null check(disposition in ('refer_for_validation','support_review')),
 reviewed_at timestamptz not null default clock_timestamp()
);
alter table vetit_customer_care.cancellation_reviews enable row level security;
revoke all on vetit_customer_care.cancellation_reviews from public,anon,authenticated;
grant select(request_id,disposition,reviewed_at) on vetit_customer_care.cancellation_reviews to vetit_cancel_intake_reader;
grant insert(request_id,reviewer_profile_id,disposition) on vetit_customer_care.cancellation_reviews to vetit_cancel_intake_reader;
create policy cancel_review_read on vetit_customer_care.cancellation_reviews for select to vetit_cancel_intake_reader
 using(exists(select 1 from vetit_customer_care.cancellation_intakes c where c.request_id=cancellation_reviews.request_id));
create policy cancel_review_insert on vetit_customer_care.cancellation_reviews for insert to vetit_cancel_intake_reader
 with check(reviewer_profile_id=(select auth.uid())
 and coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false)
 and exists(select 1 from vetit_customer_care.cancellation_intakes c
 where c.request_id=cancellation_reviews.request_id and c.customer_profile_id<>auth.uid()
 and (disposition='support_review' or vetit_customer_care.unshipped_order(c.order_id))));
create function vetit_customer_care.cancellation_review_summary(p_request_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('disposition',r.disposition,'reviewedAt',r.reviewed_at)
 from vetit_customer_care.cancellation_reviews r where r.request_id=p_request_id
$$;
revoke all on function vetit_customer_care.cancellation_review_summary(uuid) from public,anon,authenticated;
grant execute on function vetit_customer_care.cancellation_review_summary(uuid) to vetit_cancel_intake_reader;
-- Customer-facing status excludes any staff/other-customer data. A recorded
-- request remains visible if eligibility changes after shipment or cancellation.
create function public.vetit_buyer_cancellation_status(p_order_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare r vetit_customer_care.cancellation_intakes%rowtype;
begin
 if auth.uid() is null or not exists(select 1 from public.orders o where o.id=p_order_id and o.customer_profile_id=auth.uid())
 then return jsonb_build_object('state','not_found'); end if;
 select * into r from vetit_customer_care.cancellation_intakes c where c.order_id=p_order_id and c.customer_profile_id=auth.uid();
 if found then return jsonb_strip_nulls(jsonb_build_object('state','requested','orderId',p_order_id,'requestId',r.request_id,'reason',r.reason,'requestedAt',r.requested_at,'review',vetit_customer_care.cancellation_review_summary(r.request_id))); end if;
 return jsonb_build_object('state',case when vetit_customer_care.unshipped_order(p_order_id) then 'eligible' else 'not_eligible' end,'orderId',p_order_id);
end $$;
create function public.vetit_request_order_cancellation(p_order_id uuid,p_reason text) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare r vetit_customer_care.cancellation_intakes%rowtype;
begin
 if auth.uid() is null or not exists(select 1 from public.orders o where o.id=p_order_id and o.customer_profile_id=auth.uid())
 then return jsonb_build_object('state','not_found'); end if;
 if p_reason is null or p_reason not in ('changed_mind','incorrect_order','delivery_concern','other') then
   return jsonb_build_object('state','invalid_request'); end if;
 -- Retries return the one committed original request, never edit the reason.
 select * into r from vetit_customer_care.cancellation_intakes c where c.order_id=p_order_id and c.customer_profile_id=auth.uid();
 if found then return public.vetit_buyer_cancellation_status(p_order_id); end if;
 if not vetit_customer_care.unshipped_order(p_order_id) then return jsonb_build_object('state','not_eligible','orderId',p_order_id); end if;
 insert into vetit_customer_care.cancellation_intakes(order_id,customer_profile_id,reason)
 values(p_order_id,auth.uid(),p_reason) on conflict(order_id) do nothing returning * into r;
 if not found then select * into r from vetit_customer_care.cancellation_intakes c where c.order_id=p_order_id and c.customer_profile_id=auth.uid(); end if;
 if not found then return jsonb_build_object('state','unavailable'); end if;
 return jsonb_strip_nulls(jsonb_build_object('state','requested','orderId',p_order_id,'requestId',r.request_id,'reason',r.reason,'requestedAt',r.requested_at,'review',vetit_customer_care.cancellation_review_summary(r.request_id)));
end $$;
-- Staff record one verified review disposition. Repeated identical requests
-- return the original receipt; conflicting decisions cannot overwrite it.
create function public.vetit_admin_review_cancellation(p_request_id uuid,p_order_id uuid,p_disposition text) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare c vetit_customer_care.cancellation_intakes%rowtype; outcome jsonb;
begin
 if auth.uid() is null or not coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false)
 then return jsonb_build_object('state','restricted'); end if;
 if p_disposition is null or p_disposition not in ('refer_for_validation','support_review')
 then return jsonb_build_object('state','invalid_request'); end if;
 select * into c from vetit_customer_care.cancellation_intakes r where r.request_id=p_request_id and r.order_id=p_order_id;
 if not found or c.customer_profile_id=auth.uid() then return jsonb_build_object('state','not_found'); end if;
 outcome:=vetit_customer_care.cancellation_review_summary(p_request_id);
 if outcome is null then
  if p_disposition='refer_for_validation' and not vetit_customer_care.unshipped_order(p_order_id)
  then return jsonb_build_object('state','not_eligible'); end if;
  insert into vetit_customer_care.cancellation_reviews(request_id,reviewer_profile_id,disposition)
   values(p_request_id,auth.uid(),p_disposition) on conflict(request_id) do nothing;
  outcome:=vetit_customer_care.cancellation_review_summary(p_request_id);
 end if;
 if outcome is null then return jsonb_build_object('state','unavailable'); end if;
 if outcome->>'disposition'<>p_disposition then return jsonb_build_object('state','conflict'); end if;
 return jsonb_build_object('state','reviewed','requestId',p_request_id,'orderId',p_order_id,'review',outcome);
end $$;
-- Bounded keyset staff queue; no buyer/contact/payment details. Eligibility
-- is a fresh read, not a freeze or authority for money/stock movements.
create function public.vetit_admin_cancellation_queue(p_after_at timestamptz default null,p_after_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare results jsonb; more boolean;
begin
 if auth.uid() is null or not coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false)
 then return jsonb_build_object('state','restricted'); end if;
 if (p_after_at is null)<>(p_after_id is null) then return jsonb_build_object('state','invalid_request'); end if;
 with page as (
   select c.request_id,c.order_id,c.reason,c.requested_at,o.order_status,
      vetit_customer_care.unshipped_order(c.order_id) as eligible,vetit_customer_care.cancellation_review_summary(c.request_id) as review
   from vetit_customer_care.cancellation_intakes c join public.orders o on o.id=c.order_id
   where p_after_at is null or (c.requested_at,c.request_id)>(p_after_at,p_after_id)
   order by c.requested_at,c.request_id limit 26
 ), numbered as (select *,row_number() over(order by requested_at,request_id) n from page)
 select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('requestId',request_id,'orderId',order_id,'reason',reason,
   'requestedAt',requested_at,'orderStatus',order_status,'eligibleNow',eligible,'review',review)) order by requested_at,request_id) filter(where n<=25),'[]'::jsonb),
   count(*)>25 into results,more from numbered;
 return jsonb_build_object('state','available','rows',results,'more',more);
end $$;
create index cancel_intake_queue_idx on vetit_customer_care.cancellation_intakes(requested_at,request_id);
grant create on schema public to vetit_cancel_intake_reader;
alter function public.vetit_buyer_cancellation_status(uuid) owner to vetit_cancel_intake_reader;
alter function public.vetit_request_order_cancellation(uuid,text) owner to vetit_cancel_intake_reader;
alter function public.vetit_admin_cancellation_queue(timestamptz,uuid) owner to vetit_cancel_intake_reader;
alter function public.vetit_admin_review_cancellation(uuid,uuid,text) owner to vetit_cancel_intake_reader;
revoke create on schema public from vetit_cancel_intake_reader;
revoke all on function public.vetit_buyer_cancellation_status(uuid),public.vetit_request_order_cancellation(uuid,text),public.vetit_admin_cancellation_queue(timestamptz,uuid),public.vetit_admin_review_cancellation(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.vetit_buyer_cancellation_status(uuid),public.vetit_request_order_cancellation(uuid,text),public.vetit_admin_cancellation_queue(timestamptz,uuid),public.vetit_admin_review_cancellation(uuid,uuid,text) to authenticated;
commit;
