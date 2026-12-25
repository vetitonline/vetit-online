-- UNAPPLIED disposable Test proposal. Only the exact dispatch address of an
-- eligible, allocated, undelivered seller parcel is returned. No phone,
-- coordinates, buyer identifier, full order, mutable address book or writes.
begin;
do $guard$ begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' then
  raise exception 'Disposable loopback database required';
 end if;
end $guard$;
create role vetit_dispatch_address_reader nologin noinherit nobypassrls;
grant usage on schema public,auth to vetit_dispatch_address_reader;
grant execute on function auth.uid() to vetit_dispatch_address_reader;
grant select(id,is_active,archived_at,verification_status) on public.businesses to vetit_dispatch_address_reader;
grant select(business_id,profile_id,membership_status,member_role) on public.business_memberships to vetit_dispatch_address_reader;
grant select(id,order_id,business_id,status) on public.fulfilments to vetit_dispatch_address_reader;
grant select(id,fulfilment_id,order_item_id,quantity_shipped) on public.fulfilment_items to vetit_dispatch_address_reader;
grant select(id,order_id,business_id,quantity) on public.order_items to vetit_dispatch_address_reader;
grant select(id,order_status,market_code,currency_code,delivery_address_snapshot) on public.orders to vetit_dispatch_address_reader;
create policy dispatch_membership_read on public.business_memberships for select to vetit_dispatch_address_reader
 using(profile_id=(select auth.uid()) and membership_status='active' and member_role in ('owner','admin','fulfillment_manager'));
create policy dispatch_business_read on public.businesses for select to vetit_dispatch_address_reader
 using(is_active and archived_at is null and verification_status='verified'
  and exists(select 1 from public.business_memberships m where m.business_id=businesses.id));
create policy dispatch_fulfilment_read on public.fulfilments for select to vetit_dispatch_address_reader
 using(status in ('pending','packed') and exists(select 1 from public.businesses b where b.id=fulfilments.business_id));
create policy dispatch_item_read on public.order_items for select to vetit_dispatch_address_reader
 using(exists(select 1 from public.businesses b where b.id=order_items.business_id));
create policy dispatch_allocation_read on public.fulfilment_items for select to vetit_dispatch_address_reader
 using(exists(select 1 from public.fulfilments f where f.id=fulfilment_items.fulfilment_id));
create policy dispatch_order_read on public.orders for select to vetit_dispatch_address_reader
 using(order_status in ('confirmed','processing') and market_code='IN' and currency_code='INR'
  and exists(select 1 from public.fulfilments f where f.order_id=orders.id));

create function public.vetit_seller_dispatch_address(p_fulfilment_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $body$
declare s jsonb; field text; value text; max_length int; selected_order uuid; selected_business uuid;
begin
 if auth.uid() is null or p_fulfilment_id is null then return jsonb_build_object('state','not_found'); end if;
 select o.delivery_address_snapshot,f.order_id,f.business_id into s,selected_order,selected_business
 from public.fulfilments f join public.orders o on o.id=f.order_id
 join public.businesses b on b.id=f.business_id
 join public.business_memberships m on m.business_id=b.id
 where f.id=p_fulfilment_id and f.status in ('pending','packed') and o.order_status in ('confirmed','processing')
 and o.market_code='IN' and o.currency_code='INR' and b.is_active and b.archived_at is null and b.verification_status='verified'
 and m.profile_id=auth.uid() and m.membership_status='active' and m.member_role in ('owner','admin','fulfillment_manager');
 if not found or s is null or jsonb_typeof(s)<>'object' then return jsonb_build_object('state','not_found'); end if;
 -- Left join deliberately retains an allocation whose foreign seller line
 -- is invisible to the reader, so inconsistent allocations fail closed.
 if not exists(select 1 from public.fulfilment_items a where a.fulfilment_id=p_fulfilment_id)
 or exists(select 1 from public.fulfilment_items a left join public.order_items i on i.id=a.order_item_id
   where a.fulfilment_id=p_fulfilment_id and (i.id is null or i.order_id<>selected_order or i.business_id<>selected_business
    or a.quantity_shipped<1 or a.quantity_shipped>i.quantity))
 then return jsonb_build_object('state','not_found'); end if;
 foreach field in array array['recipientName','addressLine1','addressLine2','locality','city','stateRegion','postalCode','countryCode'] loop
  value:=s->>field;
  max_length:=case when field in ('addressLine1','addressLine2') then 200 when field='postalCode' then 6 when field='countryCode' then 2 else 120 end;
  if field in ('addressLine2','locality') and (not (s ? field) or s->field='null'::jsonb) then continue; end if;
  if jsonb_typeof(s->field) is distinct from 'string' or value is null or btrim(value)='' or length(value)>max_length or value~'[[:cntrl:]]'
   then return jsonb_build_object('state','not_found'); end if;
 end loop;
 if s->>'countryCode'<>'IN' or s->>'postalCode'!~'^[0-9]{6}$' then return jsonb_build_object('state','not_found'); end if;
 return jsonb_build_object('state','available','fulfilmentId',p_fulfilment_id,
  'address',jsonb_build_object('recipientName',s->>'recipientName','addressLine1',s->>'addressLine1','addressLine2',s->>'addressLine2',
  'locality',s->>'locality','city',s->>'city','stateRegion',s->>'stateRegion','postalCode',s->>'postalCode','countryCode','IN'));
end $body$;
grant create on schema public to vetit_dispatch_address_reader;
alter function public.vetit_seller_dispatch_address(uuid) owner to vetit_dispatch_address_reader;
revoke create on schema public from vetit_dispatch_address_reader;
revoke all on function public.vetit_seller_dispatch_address(uuid) from public,anon,authenticated;
grant execute on function public.vetit_seller_dispatch_address(uuid) to authenticated;
commit;
