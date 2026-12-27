-- Disposable Test proposal; staff read only. No order/refund/shipping actions.
begin;
do $guard$ begin
 if current_database()<>'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' then raise exception 'Disposable loopback database required'; end if;
end $guard$;
create role vetit_support_parcel_reader nologin noinherit nobypassrls;
grant usage on schema vetit_support_intake,public,auth to vetit_support_parcel_reader;
grant execute on function auth.uid(),auth.jwt() to vetit_support_parcel_reader;
grant select(case_id,account_id,topic,message) on vetit_support_intake.cases to vetit_support_parcel_reader;
grant select(case_id,generation,assignee) on vetit_support_intake.assignment_events to vetit_support_parcel_reader;
grant select(id,customer_profile_id,market_code,order_status) on public.orders to vetit_support_parcel_reader;
grant select(id,order_id,status) on public.fulfilments to vetit_support_parcel_reader;
create policy parcel_case_read on vetit_support_intake.cases for select to vetit_support_parcel_reader
 using(topic='delivery' and account_id<>(select auth.uid()) and coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false)
 and (select ae.assignee from vetit_support_intake.assignment_events ae where ae.case_id=cases.case_id order by ae.generation desc limit 1)=(select auth.uid()));
create policy parcel_assignment_read on vetit_support_intake.assignment_events for select to vetit_support_parcel_reader
 using(coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false));
create policy parcel_order_read on public.orders for select to vetit_support_parcel_reader
 using(market_code='IN' and exists(select 1 from vetit_support_intake.cases c where c.account_id=orders.customer_profile_id
 and starts_with(c.message,'Order '||orders.id::text||'; parcel ')));
create policy parcel_fulfilment_read on public.fulfilments for select to vetit_support_parcel_reader
 using(exists(select 1 from public.orders o join vetit_support_intake.cases c on c.account_id=o.customer_profile_id
 where o.id=fulfilments.order_id and starts_with(c.message,'Order '||o.id::text||'; parcel '||fulfilments.id::text||'; ')));
-- Only a case ID crosses the RPC boundary; target IDs are parsed from the
-- immutable original delivery case. The scoped role has no mutation grants.
create function public.vetit_staff_support_parcel_context(p_case_id uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog set row_security=on as $fn$
declare c record; refs text[]; found_order record;
begin
 if auth.uid() is null or not coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false) then
  return jsonb_build_object('state','restricted'); end if;
 select case_id,account_id,message into c from vetit_support_intake.cases where case_id=p_case_id;
 if not found then return jsonb_build_object('state','restricted'); end if;
 refs:=regexp_match(c.message,'^Order ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}); parcel ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}); ');
 if refs is null then return jsonb_build_object('state','not_applicable'); end if;
 select o.id as order_id,f.id as parcel_id,o.order_status,f.status as parcel_status into found_order
 from public.orders o join public.fulfilments f on f.order_id=o.id
 where o.id=refs[1]::uuid and f.id=refs[2]::uuid and o.customer_profile_id=c.account_id and o.market_code='IN';
 if not found or found_order.order_status not in ('pending','confirmed','processing','fulfilled','cancelled','refunded')
 or found_order.parcel_status not in ('pending','packed','shipped','delivered','cancelled') then
  return jsonb_build_object('state','unverified'); end if;
 return jsonb_build_object('state','verified','caseId',p_case_id,'orderId',found_order.order_id,'parcelId',found_order.parcel_id,
 'orderStatus',found_order.order_status,'parcelStatus',found_order.parcel_status);
end $fn$;
grant create on schema public to vetit_support_parcel_reader;
alter function public.vetit_staff_support_parcel_context(uuid) owner to vetit_support_parcel_reader;
revoke create on schema public from vetit_support_parcel_reader;
revoke all on function public.vetit_staff_support_parcel_context(uuid) from public,anon,authenticated;
grant execute on function public.vetit_staff_support_parcel_context(uuid) to authenticated;
commit;
