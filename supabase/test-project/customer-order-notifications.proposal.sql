-- Disposable Test proposal only. Depends on the marketplace orders, fulfilments
-- and immutable fulfilment_events from 20261009100000. No hosted migration.
begin;
do $guard$ begin
 if current_database()<>'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback database required';end if;
end $guard$;
create schema vetit_order_notification;
revoke all on schema vetit_order_notification from public,anon,authenticated;
create role vetit_order_notifier nologin noinherit nobypassrls;
grant usage on schema public,auth,vetit_order_notification to vetit_order_notifier;
grant execute on function auth.uid() to vetit_order_notifier;
grant select(id,customer_profile_id,created_at) on public.orders to vetit_order_notifier;
grant select(id,order_id) on public.fulfilments to vetit_order_notifier;
grant select(id,fulfilment_id,previous_status,new_status,created_at) on public.fulfilment_events to vetit_order_notifier;
create policy order_notice_owner on public.orders for select to vetit_order_notifier
 using(customer_profile_id=(select auth.uid()));
create policy order_notice_parcel on public.fulfilments for select to vetit_order_notifier
 using(exists(select 1 from public.orders o where o.id=fulfilments.order_id and o.customer_profile_id=(select auth.uid())));
create policy order_notice_event on public.fulfilment_events for select to vetit_order_notifier
 using(((previous_status='pending' and new_status in ('packed','cancelled')) or (previous_status='packed' and new_status in ('shipped','cancelled')) or (previous_status='shipped' and new_status='delivered'))
 and exists(select 1 from public.fulfilments f join public.orders o on o.id=f.order_id where f.id=fulfilment_events.fulfilment_id and o.customer_profile_id=(select auth.uid())));
-- Existing customer/order and fulfilment timeline indexes serve these joins.
-- Two separately constrained read-marker tables avoid ambiguous polymorphic
-- references. No copied message, amount, provider reference or recipient data.
create table vetit_order_notification.order_reads(
 order_id uuid primary key references public.orders(id) on delete restrict,
 read_at timestamptz not null default clock_timestamp()
);
create table vetit_order_notification.parcel_reads(
 event_id uuid primary key references public.fulfilment_events(id) on delete restrict,
 read_at timestamptz not null default clock_timestamp()
);
alter table vetit_order_notification.order_reads enable row level security;
alter table vetit_order_notification.parcel_reads enable row level security;
revoke all on vetit_order_notification.order_reads,vetit_order_notification.parcel_reads from public,anon,authenticated;
grant select on vetit_order_notification.order_reads,vetit_order_notification.parcel_reads to vetit_order_notifier;
grant insert(order_id) on vetit_order_notification.order_reads to vetit_order_notifier;
grant insert(event_id) on vetit_order_notification.parcel_reads to vetit_order_notifier;
create policy order_notice_read_own on vetit_order_notification.order_reads for select to vetit_order_notifier
 using(exists(select 1 from public.orders o where o.id=order_reads.order_id and o.customer_profile_id=(select auth.uid())));
create policy order_notice_mark_own on vetit_order_notification.order_reads for insert to vetit_order_notifier
 with check(exists(select 1 from public.orders o where o.id=order_reads.order_id and o.customer_profile_id=(select auth.uid())));
create policy parcel_notice_read_own on vetit_order_notification.parcel_reads for select to vetit_order_notifier
 using(exists(select 1 from public.fulfilment_events e where e.id=parcel_reads.event_id));
create policy parcel_notice_mark_own on vetit_order_notification.parcel_reads for insert to vetit_order_notifier
 with check(exists(select 1 from public.fulfilment_events e where e.id=parcel_reads.event_id));
-- Fixed, private invoker projection choices. Order existence is only an
-- order-recorded notice, not proof of payment. Parcel events are historical
-- recorded transitions, not a statement about the whole order or refund.
create function vetit_order_notification.event_rows(p_before_at timestamptz,p_before_source text,p_before_id uuid,p_source text,p_reference_id uuid)
returns table(source text,reference_id uuid,order_id uuid,parcel_id uuid,status text,created_at timestamptz,read_at timestamptz)
language sql stable security invoker set search_path='' set row_security=on as $$
 select n.source,n.reference_id,n.order_id,n.parcel_id,n.status,n.created_at,n.read_at from (
  select 'order'::text source,o.id reference_id,o.id order_id,null::uuid parcel_id,'order_recorded'::text status,o.created_at,r.read_at
   from public.orders o left join vetit_order_notification.order_reads r on r.order_id=o.id
   where o.customer_profile_id=auth.uid() and (p_source is null or p_source='order') and (p_reference_id is null or o.id=p_reference_id)
    and (p_before_at is null or (o.created_at,'order'::text,o.id)<(p_before_at,p_before_source,p_before_id))
  union all
  select 'parcel'::text,e.id,o.id,f.id,'parcel_'||e.new_status,e.created_at,r.read_at
   from public.orders o join public.fulfilments f on f.order_id=o.id join public.fulfilment_events e on e.fulfilment_id=f.id
   left join vetit_order_notification.parcel_reads r on r.event_id=e.id
   where o.customer_profile_id=auth.uid() and (p_source is null or p_source='parcel') and (p_reference_id is null or e.id=p_reference_id)
    and ((e.previous_status='pending' and e.new_status in ('packed','cancelled')) or (e.previous_status='packed' and e.new_status in ('shipped','cancelled')) or (e.previous_status='shipped' and e.new_status='delivered'))
    and (p_before_at is null or (e.created_at,'parcel'::text,e.id)<(p_before_at,p_before_source,p_before_id))
 ) n order by n.created_at desc,n.source desc,n.reference_id desc limit 21
$$;
revoke all on function vetit_order_notification.event_rows(timestamptz,text,uuid,text,uuid) from public,anon,authenticated;
grant execute on function vetit_order_notification.event_rows(timestamptz,text,uuid,text,uuid) to vetit_order_notifier;
create function public.vetit_my_order_notifications(p_before_at timestamptz default null,p_before_source text default null,p_before_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare results jsonb; more boolean;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted');end if;
 if (p_before_at is null)<>(p_before_source is null) or (p_before_at is null)<>(p_before_id is null)
  or (p_before_source is not null and p_before_source not in ('order','parcel')) then return jsonb_build_object('state','invalid_request');end if;
 with page as (select *,row_number() over(order by created_at desc,source desc,reference_id desc) n from vetit_order_notification.event_rows(p_before_at,p_before_source,p_before_id,null,null))
 select coalesce(jsonb_agg(jsonb_build_object('source',source,'referenceId',reference_id,'orderId',order_id,'parcelId',parcel_id,'status',status,'createdAt',created_at,'readAt',read_at)
  order by created_at desc,source desc,reference_id desc) filter(where n<=20),'[]'::jsonb),count(*)>20 into results,more from page;
 return jsonb_build_object('state','available','accountId',auth.uid(),'rows',results,'more',more);
end $$;
create function public.vetit_my_order_notification(p_source text,p_reference_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare item jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted');end if;
 if p_source is null or p_source not in ('order','parcel') or p_reference_id is null then return jsonb_build_object('state','invalid_request');end if;
 select jsonb_build_object('source',source,'referenceId',reference_id,'orderId',order_id,'parcelId',parcel_id,'status',status,'createdAt',created_at,'readAt',read_at)
 into item from vetit_order_notification.event_rows(null,null,null,p_source,p_reference_id);
 if not found then return jsonb_build_object('state','not_found');end if;
 return jsonb_build_object('state','available','accountId',auth.uid(),'item',item);
end $$;
create function public.vetit_mark_order_notification_read(p_source text,p_reference_id uuid) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare observed jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted');end if;
 if p_source is null or p_source not in ('order','parcel') or p_reference_id is null then return jsonb_build_object('state','invalid_request');end if;
 observed:=public.vetit_my_order_notification(p_source,p_reference_id);
 if observed->>'state'<>'available' then return observed;end if;
 if p_source='order' then
  insert into vetit_order_notification.order_reads(order_id) values(p_reference_id) on conflict(order_id) do nothing;
 else
  insert into vetit_order_notification.parcel_reads(event_id) values(p_reference_id) on conflict(event_id) do nothing;
 end if;
 observed:=public.vetit_my_order_notification(p_source,p_reference_id);
 if observed->>'state'<>'available' or observed->'item'->>'readAt' is null then raise exception 'Notification read not confirmed';end if;
 return observed||jsonb_build_object('state','read');
end $$;
grant create on schema public to vetit_order_notifier;
alter function public.vetit_my_order_notifications(timestamptz,text,uuid) owner to vetit_order_notifier;
alter function public.vetit_my_order_notification(text,uuid) owner to vetit_order_notifier;
alter function public.vetit_mark_order_notification_read(text,uuid) owner to vetit_order_notifier;
revoke create on schema public from vetit_order_notifier;
revoke all on function public.vetit_my_order_notifications(timestamptz,text,uuid),public.vetit_my_order_notification(text,uuid),public.vetit_mark_order_notification_read(text,uuid) from public,anon,authenticated;
grant execute on function public.vetit_my_order_notifications(timestamptz,text,uuid),public.vetit_my_order_notification(text,uuid),public.vetit_mark_order_notification_read(text,uuid) to authenticated;
commit;
