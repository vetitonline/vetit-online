-- Disposable lifecycle-composition proposal only. No payment provider or
-- refund mutation; exact recorded payment state and cancellation review.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$'
  or host(inet_server_addr()) not in ('127.0.0.1','::1') or inet_server_addr() is null
 then raise exception 'Disposable loopback marketplace database required';end if;
end $guard$;
create function vetit_appointments.finance_record(p_booking_id uuid) returns jsonb
language plpgsql stable security invoker set search_path='' set row_security=on as $$
declare b record; p record; r record; payment_count integer:=0; payment_state text:='not_recorded'; amount bigint:=null;
 refund jsonb:=null; review_required boolean:=false; amounts_ok boolean;
begin
 select id,customer_profile_id,provider_business_id,status,price_minor,currency_code,lifecycle_revision into b from public.bookings where id=p_booking_id;
 if not found then return null;end if;
 -- At most two rows are needed: multiple attempts are ambiguous even if
 -- they happen to sum to the agreed price. Never aggregate captures.
 for p in select customer_profile_id,order_id,status,amount_minor,currency_code from public.payments where booking_id=b.id limit 2 loop
  payment_count:=payment_count+1;
  if payment_count>1 or p.customer_profile_id is distinct from b.customer_profile_id or p.order_id is not null
   or p.currency_code is distinct from b.currency_code or p.amount_minor<>b.price_minor or p.amount_minor not between 1 and 9007199254740991
   or p.status not in ('pending','authorized','captured','failed','refunded','cancelled')
  then payment_state:='review_required';amount:=null;review_required:=true;
  else payment_state:=p.status;amount:=p.amount_minor;end if;
 end loop;
 if b.price_minor not between 0 and 9007199254740991 then payment_state:='review_required';amount:=null;review_required:=true;end if;
 select customer_profile_id,business_id,refund_minor,proposed_retained_minor,charge_status,currency_code,action,status
 into r from vetit_appointments.refund_requests where booking_id=b.id;
 if found then
  if r.customer_profile_id is distinct from b.customer_profile_id or r.business_id is distinct from b.provider_business_id
   or r.currency_code is distinct from b.currency_code or b.status<>'cancelled'
   or r.refund_minor not between 0 and 9007199254740991 or r.proposed_retained_minor not between 0 and 9007199254740991
   or r.action not in ('none','refund','void','review') or r.status not in ('not_required','review_required','processing','completed','failed')
  then refund:=jsonb_build_object('action','review','status','review_required','requestedMinor',null,'retainedMinor',null);review_required:=true;
  else
   -- Only expose a proposed refund/retained amount when it reconciles to a
   -- single recorded capture. Zero is not proof of an absent external charge.
   amounts_ok:=coalesce(payment_state in ('captured','refunded') and r.refund_minor::numeric+r.proposed_retained_minor::numeric=amount,false)
    or (payment_state in ('not_recorded','failed','cancelled') and r.action='none' and r.status='not_required' and r.refund_minor=0 and r.proposed_retained_minor=0);
   if (r.status='not_required' and payment_state in ('pending','authorized','captured','refunded','review_required'))
    or (not amounts_ok and (r.refund_minor<>0 or r.proposed_retained_minor<>0 or r.action='refund')) then
    refund:=jsonb_build_object('action','review','status','review_required','requestedMinor',null,'retainedMinor',null);review_required:=true;
   else
    refund:=jsonb_build_object('action',r.action,'status',r.status,'requestedMinor',case when amounts_ok then r.refund_minor end,'retainedMinor',case when amounts_ok then r.proposed_retained_minor end);
    review_required:=review_required or r.status in ('review_required','processing','failed') or (r.status='completed' and r.action in ('refund','void')) or (payment_state in ('pending','authorized','review_required') and r.status='not_required');
   end if;
  end if;
 elsif b.status='cancelled' and payment_state not in ('not_recorded','failed','cancelled') then
  refund:=jsonb_build_object('action','review','status','review_required','requestedMinor',null,'retainedMinor',null);review_required:=true;
 end if;
 return jsonb_build_object('bookingId',b.id,'revision',b.lifecycle_revision,'currency',b.currency_code,'paymentState',payment_state,'amountMinor',amount,'refund',refund,'reviewRequired',review_required);
end $$;
revoke all on function vetit_appointments.finance_record(uuid) from public,anon,authenticated;

create or replace function vetit_appointments.cancel_booking(p_booking_id uuid, p_provider boolean)
returns void language plpgsql set search_path = '' as $function$
declare b public.bookings%rowtype; policy jsonb; timely boolean; basis_points integer; captured bigint; finance jsonb; payment_state text; old_slot uuid; refund bigint;
begin
  select * into b from public.bookings where id = p_booking_id for update;
  if b.status = 'cancelled' then return; end if;
  if b.status not in ('requested','confirmed') then raise exception 'Booking cannot be cancelled.' using errcode = '22023'; end if;
  policy := b.lifecycle_policy_snapshot;
  if not p_provider then
    perform vetit_appointments.assert_policy(policy);
    timely := now() <= b.requested_start - ((policy->>'noticeMinutes')::integer * interval '1 minute');
    if not (policy->>'allowCustomerCancellation')::boolean or b.requested_start <= now()
      or (not timely and not (policy->>'allowLateCancellation')::boolean) then
      raise exception 'Cancellation policy does not permit this request.' using errcode = '22023';
    end if;
  end if;
  basis_points := case when p_provider then 10000 when timely then (policy->>'refundBasisPoints')::integer else (policy->>'lateRefundBasisPoints')::integer end;
  perform 1 from public.payments where booking_id = b.id for update;
  finance:=vetit_appointments.finance_record(b.id);
  payment_state:=finance->>'paymentState';
  captured:=case when payment_state='captured' then (finance->>'amountMinor')::bigint else 0 end;
  refund := floor(captured::numeric * basis_points / 10000)::bigint;
  insert into vetit_appointments.refund_requests(booking_id, customer_profile_id, business_id, refund_minor, proposed_retained_minor, charge_status, currency_code, action, status)
    values (b.id, b.customer_profile_id, b.provider_business_id, refund, captured - refund,
      case when captured > refund or payment_state in ('review_required','refunded') then 'review_required' else 'not_collected' end, b.currency_code,
      case when payment_state in ('review_required','pending','refunded') or (payment_state='captured' and refund=0) then 'review' when refund > 0 then 'refund' when payment_state='authorized' then 'void' else 'none' end,
      case when payment_state in ('review_required','pending','authorized','captured','refunded') then 'review_required' else 'not_required' end);
  old_slot := b.appointment_slot_id;
  -- Retain the slot identity and dates in immutable history; the existing unique
  -- slot index stays intact while the cancelled booking releases its reference.
  update public.bookings set status = 'cancelled', appointment_slot_id = null, lifecycle_revision = lifecycle_revision + 1, updated_at = now() where id = b.id;
  perform vetit_appointments.record_event(b.id, 'cancelled', jsonb_build_object('slotId', old_slot, 'startsAt', b.requested_start, 'endsAt', b.requested_end, 'refundRequestedMinor', case when payment_state='captured' then refund end, 'providerCancellation', p_provider));
  if old_slot is not null then
    update public.appointment_slots set status = case when p_provider or starts_at <= now() then 'cancelled' else 'available' end, hold_expires_at = null where id = old_slot;
    if not p_provider then perform vetit_appointments.offer_slot(old_slot); end if;
  end if;
end;
$function$;


create or replace function public.appointment_lifecycle_dashboard(p_business_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare actor uuid := auth.uid(); result jsonb;
begin
  if actor is null then raise exception 'Authentication required.' using errcode = '42501'; end if;
  if p_business_id is not null then perform vetit_appointments.assert_manager(p_business_id); end if;
  -- GET is read-only: background expiry is handled by the worker, never a GET.
  with visible_bookings as (
    select b.* from public.bookings b where (p_business_id is null and b.customer_profile_id = actor) or (p_business_id is not null and b.provider_business_id = p_business_id)
    order by b.created_at desc, b.id limit 201
  ), financial as (select vetit_appointments.finance_record(id) as item from (select id from visible_bookings order by created_at desc,id limit 200) b) select jsonb_build_object(
    'bookings',coalesce((select jsonb_agg(to_jsonb(b)) from (select * from visible_bookings order by created_at desc,id limit 200) b),'[]'),
    'events',coalesce((select jsonb_agg(to_jsonb(e)) from (select * from vetit_appointments.events where booking_id in (select id from visible_bookings) order by created_at desc,id limit 500) e),'[]'),
    'waitlist',coalesce((select jsonb_agg(to_jsonb(w)) from (select * from vetit_appointments.waitlist where customer_profile_id = actor order by created_at desc,id limit 200) w),'[]'),
    'offers',coalesce((select jsonb_agg(to_jsonb(o)) from (select f.*,s.starts_at,s.ends_at from vetit_appointments.offers f join public.appointment_slots s on s.id = f.slot_id where f.customer_profile_id = actor order by f.created_at desc,f.id limit 200) o),'[]'),
    'notifications',coalesce((select jsonb_agg(to_jsonb(n)) from (select * from vetit_appointments.notifications where recipient_profile_id = actor order by created_at desc,id limit 200) n),'[]'),
    'providerBusinesses',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'display_name',b.display_name)) from public.businesses b join public.business_memberships m on m.business_id = b.id where m.profile_id = actor and m.member_role in ('owner','admin') and m.membership_status = 'active'),'[]'),
    'services',case when p_business_id is null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'title',l.title)) from public.listings l join public.service_offerings so on so.listing_id = l.id where l.business_id = p_business_id),'[]') end,
    'slots',case when p_business_id is null then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(s)) from (select s.* from public.appointment_slots s join public.listings l on l.id = s.service_listing_id where l.business_id = p_business_id and s.starts_at >= now() - interval '1 day' and s.starts_at < now() + interval '31 days' order by s.starts_at,s.id limit 200) s),'[]') end,
    'policies',case when p_business_id is null then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(p)) from vetit_appointments.policies p where p.business_id = p_business_id),'[]') end,
    'finance',coalesce((select jsonb_agg(item) from financial),'[]'),
    'payments',coalesce((select jsonb_agg(jsonb_build_object('booking_id',item->'bookingId','status',item->'paymentState','amount_minor',item->'amountMinor','currency_code',item->'currency')) from financial where item->>'amountMinor' is not null),'[]'),
    'refunds',coalesce((select jsonb_agg(jsonb_build_object('booking_id',item->'bookingId','status',item->'refund'->'status','action',item->'refund'->'action','refund_minor',item->'refund'->'requestedMinor','proposed_retained_minor',item->'refund'->'retainedMinor','charge_status',case when item->>'reviewRequired'='true' then 'review_required' else 'not_collected' end)) from financial where item->'refund'->>'requestedMinor' is not null),'[]'),
    'truncated',(select count(*) > 200 from visible_bookings)
  ) into result;
  return result;
end;
$function$;
-- Staff-only read queue. It grants no finance or appointment mutation,
-- no provider references, no customer contacts, and no unbounded scan output.
create role vetit_appointment_finance_reader nologin noinherit nobypassrls;
grant usage on schema public,auth,vetit_appointments to vetit_appointment_finance_reader;
grant execute on function auth.uid(),auth.jwt(),vetit_appointments.finance_record(uuid) to vetit_appointment_finance_reader;
grant select(id,customer_profile_id,provider_business_id,status,price_minor,currency_code,lifecycle_revision) on public.bookings to vetit_appointment_finance_reader;
grant select(booking_id,customer_profile_id,order_id,status,amount_minor,currency_code) on public.payments to vetit_appointment_finance_reader;
grant select(booking_id,customer_profile_id,business_id,refund_minor,proposed_retained_minor,charge_status,currency_code,action,status,created_at) on vetit_appointments.refund_requests to vetit_appointment_finance_reader;
create policy appointment_finance_staff_bookings on public.bookings for select to vetit_appointment_finance_reader
 using(auth.uid() is not null and coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false));
create policy appointment_finance_staff_payments on public.payments for select to vetit_appointment_finance_reader
 using(booking_id is not null and auth.uid() is not null and coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false));
create policy appointment_finance_staff_requests on vetit_appointments.refund_requests for select to vetit_appointment_finance_reader
 using(auth.uid() is not null and coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false));
create index appointment_finance_review_queue on vetit_appointments.refund_requests(created_at desc,booking_id desc);
create function public.vetit_admin_appointment_finance_queue(p_before_at timestamptz default null,p_before_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare rows jsonb; more boolean;
begin
 if auth.uid() is null or not coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false) then return jsonb_build_object('state','restricted');end if;
 if (p_before_at is null)<>(p_before_id is null) then return jsonb_build_object('state','invalid_request');end if;
 with page as(select r.booking_id,r.created_at,row_number() over(order by r.created_at desc,r.booking_id desc) n
  from vetit_appointments.refund_requests r where p_before_at is null or (r.created_at,r.booking_id)<(p_before_at,p_before_id)
  order by r.created_at desc,r.booking_id desc limit 21)
 select coalesce(jsonb_agg(vetit_appointments.finance_record(booking_id)||jsonb_build_object('requestedAt',created_at) order by created_at desc,booking_id desc) filter(where n<=20),'[]'::jsonb),count(*)>20 into rows,more from page;
 return jsonb_build_object('state','available','rows',rows,'more',more);
end $$;
grant create on schema public to vetit_appointment_finance_reader;
alter function public.vetit_admin_appointment_finance_queue(timestamptz,uuid) owner to vetit_appointment_finance_reader;
revoke create on schema public from vetit_appointment_finance_reader;
revoke all on function public.vetit_admin_appointment_finance_queue(timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.vetit_admin_appointment_finance_queue(timestamptz,uuid) to authenticated;
commit;
