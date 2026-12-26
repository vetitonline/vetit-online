-- Disposable Test proposal only, after the combined private payment ledger.
-- No provider calls, payment initiation, refund issuance, or order/stock writes.
begin;
do $guard$ begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback database required';end if;
end $guard$;
create schema vetit_payment_notification;
revoke all on schema vetit_payment_notification from public,anon,authenticated;
create role vetit_payment_notifier nologin noinherit nobypassrls;
grant usage on schema public,auth,vetit_payments,vetit_payment_notification to vetit_payment_notifier;
grant execute on function auth.uid() to vetit_payment_notifier;
grant select(id,customer_profile_id,total_minor,currency_code) on public.orders to vetit_payment_notifier;
grant select(provider,environment,account_id,provider_order_id,order_id,hold_attempt,created_at_ms) on vetit_payments.order_receipts to vetit_payment_notifier;
grant select(provider,environment,account_id,provider_order_id,buyer_id,hold_attempt,total_minor) on vetit_payments.checkout_bindings to vetit_payment_notifier;
grant select(provider,environment,account_id,provider_order_id,amount_minor,recorded_at_ms) on vetit_payments.capture_evidence to vetit_payment_notifier;
grant select(provider,environment,account_id,provider_order_id,request_id,capture_kind,state,amount_minor,processed_at_ms,provider_refunded_minor) on vetit_payments.refund_requests to vetit_payment_notifier;
create policy payment_notice_owner on public.orders for select to vetit_payment_notifier
 using(customer_profile_id=(select auth.uid()));
create policy payment_notice_receipt on vetit_payments.order_receipts for select to vetit_payment_notifier
 using(exists(select 1 from public.orders o where o.id=order_receipts.order_id and o.customer_profile_id=(select auth.uid())));
create policy payment_notice_binding on vetit_payments.checkout_bindings for select to vetit_payment_notifier
 using(buyer_id=(select auth.uid())::text and exists(select 1 from vetit_payments.order_receipts r where (r.provider,r.environment,r.account_id,r.provider_order_id)=(checkout_bindings.provider,checkout_bindings.environment,checkout_bindings.account_id,checkout_bindings.provider_order_id)));
create policy payment_notice_capture on vetit_payments.capture_evidence for select to vetit_payment_notifier
 using(exists(select 1 from vetit_payments.order_receipts r where (r.provider,r.environment,r.account_id,r.provider_order_id)=(capture_evidence.provider,capture_evidence.environment,capture_evidence.account_id,capture_evidence.provider_order_id)));
create policy payment_notice_refund on vetit_payments.refund_requests for select to vetit_payment_notifier
 using(capture_kind='bound' and state='processed' and exists(select 1 from vetit_payments.order_receipts r where (r.provider,r.environment,r.account_id,r.provider_order_id)=(refund_requests.provider,refund_requests.environment,refund_requests.account_id,refund_requests.provider_order_id)));
-- The same request UUID can occur in different provider-account scopes.
-- The order UUID plus source plus request UUID is the public identity.
create table vetit_payment_notification.reads(
 order_id uuid not null references public.orders(id) on delete restrict,
 source text not null check(source in ('payment','refund')),
 reference_id uuid not null,
 read_at timestamptz not null default clock_timestamp(),
 primary key(order_id,source,reference_id),
 check(source<>'payment' or order_id=reference_id)
);
alter table vetit_payment_notification.reads enable row level security;
revoke all on vetit_payment_notification.reads from public,anon,authenticated;
grant select on vetit_payment_notification.reads to vetit_payment_notifier;
grant insert(order_id,source,reference_id) on vetit_payment_notification.reads to vetit_payment_notifier;
create policy payment_notice_read_own on vetit_payment_notification.reads for select to vetit_payment_notifier
 using(exists(select 1 from public.orders o where o.id=reads.order_id and o.customer_profile_id=(select auth.uid())));
create policy payment_notice_mark_own on vetit_payment_notification.reads for insert to vetit_payment_notifier
 with check(exists(select 1 from public.orders o where o.id=reads.order_id and o.customer_profile_id=(select auth.uid())) and
 ((source='payment' and reference_id=order_id and exists(select 1 from vetit_payments.order_receipts r where r.order_id=reads.order_id))
 or (source='refund' and exists(select 1 from vetit_payments.order_receipts r join vetit_payments.refund_requests f using(provider,environment,account_id,provider_order_id) where r.order_id=reads.order_id and f.request_id=reads.reference_id))));
-- The recorded receipt proves the independently reconciled capture became an
-- actual order; a verified processed bound refund is one refund, never a claim
-- about funds reaching a bank account or about the whole order being refunded.
create function vetit_payment_notification.event_rows(p_before_at timestamptz,p_before_source text,p_before_order uuid,p_before_id uuid,p_source text,p_order_id uuid,p_reference_id uuid)
returns table(source text,reference_id uuid,order_id uuid,status text,amount_minor bigint,created_at timestamptz,read_at timestamptz)
language sql stable security invoker set search_path='' set row_security=on as $$
 with owned as (
  select r.provider,r.environment,r.account_id,r.provider_order_id,r.order_id,r.created_at_ms,c.amount_minor
  from public.orders o join vetit_payments.order_receipts r on r.order_id=o.id
  join vetit_payments.capture_evidence c using(provider,environment,account_id,provider_order_id)
  join vetit_payments.checkout_bindings b using(provider,environment,account_id,provider_order_id)
  where o.customer_profile_id=auth.uid() and r.provider='razorpay' and r.environment='test'
   and b.buyer_id=o.customer_profile_id::text and b.hold_attempt=r.hold_attempt::text
   and o.currency_code='INR' and o.total_minor=b.total_minor and b.total_minor=c.amount_minor
   and c.amount_minor between 1 and 9007199254740991
   and r.created_at_ms>=c.recorded_at_ms and r.created_at_ms between 0 and 253402300799999
   and (p_order_id is null or r.order_id=p_order_id)
 ), events as (
  select 'payment'::text source,o.order_id reference_id,o.order_id,'capture_recorded'::text status,o.amount_minor,
   to_timestamp(o.created_at_ms/1000.0) created_at
  from owned o where (p_source is null or p_source='payment') and (p_reference_id is null or p_reference_id=o.order_id)
  union all
  select 'refund',f.request_id,o.order_id,'refund_processed',f.amount_minor,to_timestamp(f.processed_at_ms/1000.0)
  from owned o join vetit_payments.refund_requests f using(provider,environment,account_id,provider_order_id)
  where f.capture_kind='bound' and f.state='processed' and f.amount_minor between 1 and o.amount_minor
   and f.provider_refunded_minor between f.amount_minor and o.amount_minor
   and f.processed_at_ms between o.created_at_ms and 253402300799999
   and (p_source is null or p_source='refund') and (p_reference_id is null or p_reference_id=f.request_id)
 )
 select e.source,e.reference_id,e.order_id,e.status,e.amount_minor,e.created_at,r.read_at
 from events e left join vetit_payment_notification.reads r using(order_id,source,reference_id)
 where p_before_at is null or (e.created_at,e.source,e.order_id,e.reference_id)<(p_before_at,p_before_source,p_before_order,p_before_id)
 order by e.created_at desc,e.source desc,e.order_id desc,e.reference_id desc limit 21
$$;
revoke all on function vetit_payment_notification.event_rows(timestamptz,text,uuid,uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function vetit_payment_notification.event_rows(timestamptz,text,uuid,uuid,text,uuid,uuid) to vetit_payment_notifier;
create function public.vetit_my_payment_notifications(p_before_at timestamptz default null,p_before_source text default null,p_before_order uuid default null,p_before_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare results jsonb; more boolean;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted');end if;
 if (p_before_at is null)<>(p_before_source is null) or (p_before_at is null)<>(p_before_order is null) or (p_before_at is null)<>(p_before_id is null)
  or (p_before_source is not null and p_before_source not in ('payment','refund')) then return jsonb_build_object('state','invalid_request');end if;
 with page as (select *,row_number() over(order by created_at desc,source desc,order_id desc,reference_id desc) n from vetit_payment_notification.event_rows(p_before_at,p_before_source,p_before_order,p_before_id,null,null,null))
 select coalesce(jsonb_agg(jsonb_build_object('source',source,'referenceId',reference_id,'orderId',order_id,'status',status,'amountMinor',amount_minor,'currency','INR','createdAt',created_at,'readAt',read_at)
  order by created_at desc,source desc,order_id desc,reference_id desc) filter(where n<=20),'[]'::jsonb),count(*)>20 into results,more from page;
 return jsonb_build_object('state','available','accountId',auth.uid(),'rows',results,'more',more);
end $$;
create function public.vetit_my_payment_notification(p_source text,p_order_id uuid,p_reference_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare item jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted');end if;
 if p_source is null or p_source not in ('payment','refund') or p_reference_id is null or p_order_id is null then return jsonb_build_object('state','invalid_request');end if;
 select jsonb_build_object('source',source,'referenceId',reference_id,'orderId',order_id,'status',status,'amountMinor',amount_minor,'currency','INR','createdAt',created_at,'readAt',read_at)
 into item from vetit_payment_notification.event_rows(null,null,null,null,p_source,p_order_id,p_reference_id);
 if not found then return jsonb_build_object('state','not_found');end if;
 return jsonb_build_object('state','available','accountId',auth.uid(),'item',item);
end $$;
create function public.vetit_mark_payment_notification_read(p_source text,p_order_id uuid,p_reference_id uuid) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare observed jsonb;
begin
 observed:=public.vetit_my_payment_notification(p_source,p_order_id,p_reference_id);
 if observed->>'state'<>'available' then return observed;end if;
 insert into vetit_payment_notification.reads(order_id,source,reference_id) values(p_order_id,p_source,p_reference_id) on conflict(order_id,source,reference_id) do nothing;
 observed:=public.vetit_my_payment_notification(p_source,p_order_id,p_reference_id);
 if observed->>'state'<>'available' or observed->'item'->>'readAt' is null then raise exception 'Notification read not confirmed';end if;
 return observed||jsonb_build_object('state','read');
end $$;
grant create on schema public to vetit_payment_notifier;
alter function public.vetit_my_payment_notifications(timestamptz,text,uuid,uuid) owner to vetit_payment_notifier;
alter function public.vetit_my_payment_notification(text,uuid,uuid) owner to vetit_payment_notifier;
alter function public.vetit_mark_payment_notification_read(text,uuid,uuid) owner to vetit_payment_notifier;
revoke create on schema public from vetit_payment_notifier;
revoke all on function public.vetit_my_payment_notifications(timestamptz,text,uuid,uuid),public.vetit_my_payment_notification(text,uuid,uuid),public.vetit_mark_payment_notification_read(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.vetit_my_payment_notifications(timestamptz,text,uuid,uuid),public.vetit_my_payment_notification(text,uuid,uuid),public.vetit_mark_payment_notification_read(text,uuid,uuid) to authenticated;
commit;
