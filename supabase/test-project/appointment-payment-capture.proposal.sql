-- Disposable loopback composition AFTER appointment-finance-review.proposal.sql.
-- Trusted server rehearsal only: no public RPC, provider calls, booking
-- confirmation, refund execution or hosted migration.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$'
  or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required';end if;
end $guard$;

create table vetit_appointments.payment_intents (
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null unique references public.bookings(id) on delete restrict,
 customer_id uuid not null references public.profiles(id) on delete restrict,
 business_id uuid not null references public.businesses(id) on delete restrict,
 revision integer not null check(revision>0),
 account_id text not null check(account_id ~ '^acc_[A-Za-z0-9]{1,96}$'),
 amount_minor bigint not null check(amount_minor between 1 and 9007199254740991),
 created_at timestamptz not null default clock_timestamp(),
 unique(id,account_id)
);
create table vetit_appointments.payment_bindings (
 intent_id uuid not null unique,
 account_id text not null,
 provider_order_id text not null unique check(provider_order_id ~ '^order_[A-Za-z0-9]{1,96}$'),
 bound_at timestamptz not null default clock_timestamp(),
 primary key(account_id,provider_order_id),
 foreign key(intent_id,account_id) references vetit_appointments.payment_intents(id,account_id)
);
create table vetit_appointments.capture_observations (
 account_id text not null,
 event_id text not null check(event_id ~ '^[A-Za-z0-9_-]{1,128}$'),
 body_digest text not null check(body_digest ~ '^[a-f0-9]{64}$'),
 provider_order_id text not null,
 payment_id text not null check(payment_id ~ '^pay_[A-Za-z0-9]{1,96}$'),
 booking_id uuid not null references public.bookings(id) on delete restrict,
 amount_minor bigint not null check(amount_minor between 1 and 9007199254740991),
 occurred_at bigint not null check(occurred_at between 1 and 9007199254740991),
 disposition text not null check(disposition in ('recorded','review_required')),
 reason text not null check(reason in ('matched','booking_changed','amount_mismatch','payment_conflict')),
 payment_row_id uuid unique references public.payments(id) on delete restrict,
 observed_at timestamptz not null default clock_timestamp(),
 primary key(account_id,body_digest),
 unique(account_id,event_id),
 foreign key(account_id,provider_order_id) references vetit_appointments.payment_bindings(account_id,provider_order_id),
 check((disposition='recorded')=(payment_row_id is not null)),
 check((disposition='recorded')=(reason='matched'))
);
create unique index appointment_capture_one_order on vetit_appointments.capture_observations(account_id,provider_order_id) where disposition='recorded';
create unique index appointment_capture_one_payment on vetit_appointments.capture_observations(payment_id) where disposition='recorded';
create index appointment_capture_reviews on vetit_appointments.capture_observations(booking_id,observed_at desc) where disposition='review_required';
alter table vetit_appointments.payment_intents enable row level security;
alter table vetit_appointments.payment_bindings enable row level security;
alter table vetit_appointments.capture_observations enable row level security;
revoke all on vetit_appointments.payment_intents,vetit_appointments.payment_bindings,vetit_appointments.capture_observations from public,anon,authenticated,service_role;

-- No automatic retry after a possibly created provider order: one durable
-- opaque appointment intent per booking, independent of product hold receipts.
create function vetit_appointments.prepare_payment_intent(p_booking uuid,p_customer uuid,p_revision integer,p_account text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b public.bookings%rowtype; i vetit_appointments.payment_intents%rowtype;
begin
 if p_booking is null or p_customer is null or p_revision is null or p_revision<1 or p_account is null or p_account !~ '^acc_[A-Za-z0-9]{1,96}$'
 then return jsonb_build_object('state','review_required');end if;
 select * into b from public.bookings where id=p_booking for update;
 if not found or b.customer_profile_id is distinct from p_customer or b.lifecycle_revision is distinct from p_revision
  or b.status not in ('requested','confirmed') or b.appointment_slot_id is null or b.requested_start<=clock_timestamp()
  or b.currency_code<>'INR' or b.price_minor not between 1 and 9007199254740991 or b.lifecycle_policy_snapshot is null
  or exists(select 1 from public.payments where booking_id=p_booking)
 then return jsonb_build_object('state','review_required');end if;
 select * into i from vetit_appointments.payment_intents where booking_id=p_booking;
 if not found then
  insert into vetit_appointments.payment_intents(booking_id,customer_id,business_id,revision,account_id,amount_minor)
  values(b.id,b.customer_profile_id,b.provider_business_id,b.lifecycle_revision,p_account,b.price_minor) returning * into i;
  return jsonb_build_object('state','prepared','intentId',i.id,'receipt','va_'||replace(i.id::text,'-',''),'amountMinor',i.amount_minor,'currency','INR');
 end if;
 if i.customer_id is distinct from b.customer_profile_id or i.business_id is distinct from b.provider_business_id or i.revision is distinct from b.lifecycle_revision
  or i.account_id is distinct from p_account or i.amount_minor is distinct from b.price_minor
 then return jsonb_build_object('state','review_required');end if;
 -- This is correlation only. An existing intent is never permission to
 -- create another provider order, even if its first outcome is unknown.
 return jsonb_build_object('state','existing_intent','intentId',i.id,'receipt','va_'||replace(i.id::text,'-',''),'amountMinor',i.amount_minor,'currency','INR');
end $$;

-- Only the trusted adapter invokes this using an independently fetched,
-- created/unattempted Test order with the exact opaque appointment receipt.
create function vetit_appointments.bind_payment_order(p_intent uuid,p_account text,p_order text,p_receipt text,p_amount bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare i vetit_appointments.payment_intents%rowtype;b public.bookings%rowtype; prior vetit_appointments.payment_bindings%rowtype;
begin
 if p_intent is null or p_account is null or p_account !~ '^acc_[A-Za-z0-9]{1,96}$' or p_order is null or p_order !~ '^order_[A-Za-z0-9]{1,96}$'
  or p_receipt is distinct from 'va_'||replace(p_intent::text,'-','') or p_amount is null or p_amount not between 1 and 9007199254740991
 then return jsonb_build_object('state','review_required');end if;
 select * into i from vetit_appointments.payment_intents where id=p_intent;
 if not found or i.account_id is distinct from p_account or i.amount_minor is distinct from p_amount then return jsonb_build_object('state','review_required');end if;
 select * into b from public.bookings where id=i.booking_id for update;
 select * into prior from vetit_appointments.payment_bindings where intent_id=i.id;
 if found then return jsonb_build_object('state',case when prior.provider_order_id=p_order then 'already_bound' else 'review_required' end);end if;
 if b.customer_profile_id is distinct from i.customer_id or b.provider_business_id is distinct from i.business_id or b.lifecycle_revision is distinct from i.revision
  or b.status not in ('requested','confirmed') or b.requested_start<=clock_timestamp() or b.appointment_slot_id is null
  or b.currency_code<>'INR' or b.price_minor is distinct from i.amount_minor or exists(select 1 from public.payments where booking_id=b.id)
 then return jsonb_build_object('state','review_required');end if;
 insert into vetit_appointments.payment_bindings(intent_id,account_id,provider_order_id) values(i.id,p_account,p_order) on conflict do nothing;
 return jsonb_build_object('state',case when found then 'bound' else 'review_required' end);
end $$;

-- Capture truth only. The privileged adapter verifies raw signature AND an
-- independent exact current Test payment lookup before this transaction.
-- Recheck booking and existing payment records under the cancellation lock.
create function vetit_appointments.record_payment_capture(p_account text,p_event text,p_digest text,p_order text,p_payment text,p_amount bigint,p_occurred bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare i vetit_appointments.payment_intents%rowtype;b public.bookings%rowtype; prior vetit_appointments.capture_observations%rowtype;
 reason text:='matched';pay_row uuid:=null;disposition text;
begin
 if p_account is null or p_account !~ '^acc_[A-Za-z0-9]{1,96}$' or p_event is null or p_event !~ '^[A-Za-z0-9_-]{1,128}$'
  or p_digest is null or p_digest !~ '^[a-f0-9]{64}$' or p_order is null or p_order !~ '^order_[A-Za-z0-9]{1,96}$'
  or p_payment is null or p_payment !~ '^pay_[A-Za-z0-9]{1,96}$' or p_amount is null or p_amount not between 1 and 9007199254740991
  or p_occurred is null or p_occurred not between 1 and 9007199254740991
 then return jsonb_build_object('state','review_required');end if;
 select pi.* into i from vetit_appointments.payment_bindings pb join vetit_appointments.payment_intents pi on pi.id=pb.intent_id
 where pb.account_id=p_account and pb.provider_order_id=p_order;
 if not found then return jsonb_build_object('state','unknown_binding');end if;
 select * into b from public.bookings where id=i.booking_id for update;
 -- Serialize even across bookings; delivery ID is unsigned and must not
 -- cause a different signed body to be acknowledged as a replay.
 perform pg_advisory_xact_lock(hashtextextended('vetit-appointment-capture-event:'||p_account||':'||p_event,0));
 perform pg_advisory_xact_lock(hashtextextended('vetit-appointment-capture-payment:'||p_payment,0));
 select * into prior from vetit_appointments.capture_observations where account_id=p_account and (event_id=p_event or body_digest=p_digest) order by (event_id=p_event) desc limit 1;
 if found then
  if prior.body_digest=p_digest and prior.provider_order_id=p_order and prior.payment_id=p_payment and prior.amount_minor=p_amount and prior.occurred_at=p_occurred
  then return jsonb_build_object('state',case when prior.disposition='recorded' then 'already_recorded' else 'review_required' end);end if;
  return jsonb_build_object('state','event_conflict');
 end if;
 select * into prior from vetit_appointments.capture_observations where account_id=p_account and provider_order_id=p_order and payment_id=p_payment and amount_minor=p_amount order by observed_at limit 1;
 if found then return jsonb_build_object('state',case when prior.disposition='recorded' then 'already_recorded' else 'review_required' end);end if;
 perform 1 from public.payments where booking_id=b.id or (provider='razorpay' and provider_payment_reference=p_payment) for update;
 if p_amount<>i.amount_minor then reason:='amount_mismatch';
 elsif b.customer_profile_id is distinct from i.customer_id or b.provider_business_id is distinct from i.business_id or b.price_minor is distinct from i.amount_minor or b.currency_code<>'INR'
  or (b.status<>'cancelled' and (b.status not in ('requested','confirmed') or b.lifecycle_revision is distinct from i.revision or b.appointment_slot_id is null or b.requested_start<=clock_timestamp()))
 then reason:='booking_changed';
 elsif exists(select 1 from public.payments where booking_id=b.id or (provider='razorpay' and provider_payment_reference=p_payment))
  or exists(select 1 from vetit_appointments.capture_observations o where o.disposition='recorded' and (o.payment_id=p_payment or (o.account_id=p_account and o.provider_order_id=p_order)))
 then reason:='payment_conflict';
 end if;
 -- A late capture on a cancelled, unchanged-owner/price booking is recorded
 -- as payment evidence, NOT a new booking or refund promise. Its existing
 -- cancellation projection flags review. Changed or duplicate funds are
 -- recorded privately for staff without manufacturing a second payment row.
 if reason='matched' then
  insert into public.payments(booking_id,customer_profile_id,provider,provider_payment_reference,status,amount_minor,currency_code)
  values(b.id,b.customer_profile_id,'razorpay',p_payment,'captured',p_amount,'INR') returning id into pay_row;
  disposition:='recorded';
 else disposition:='review_required';end if;
 -- An unexpected uniqueness error rolls back the payment row as well.
 insert into vetit_appointments.capture_observations(account_id,event_id,body_digest,provider_order_id,payment_id,booking_id,amount_minor,occurred_at,disposition,reason,payment_row_id)
 values(p_account,p_event,p_digest,p_order,p_payment,b.id,p_amount,p_occurred,disposition,reason,pay_row);
 return jsonb_build_object('state',case when disposition='recorded' then 'capture_recorded' else 'review_required' end);
end $$;

create role vetit_appointment_payment_worker nologin noinherit nobypassrls;
grant usage on schema vetit_appointments to vetit_appointment_payment_worker;
revoke all on function vetit_appointments.prepare_payment_intent(uuid,uuid,integer,text),vetit_appointments.bind_payment_order(uuid,text,text,text,bigint),vetit_appointments.record_payment_capture(text,text,text,text,text,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function vetit_appointments.prepare_payment_intent(uuid,uuid,integer,text),vetit_appointments.bind_payment_order(uuid,text,text,text,bigint),vetit_appointments.record_payment_capture(text,text,text,text,text,bigint,bigint) to vetit_appointment_payment_worker;

-- Suppress uncertain amounts on customer/provider finance views. The staff
-- read role sees only review identifiers/times, never references or raw events.
alter function vetit_appointments.finance_record(uuid) rename to finance_record_base;
grant select(booking_id,disposition,observed_at) on vetit_appointments.capture_observations to vetit_appointment_finance_reader;
create policy appointment_capture_staff_review on vetit_appointments.capture_observations for select to vetit_appointment_finance_reader
 using(disposition='review_required' and auth.uid() is not null and coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false));
create function vetit_appointments.finance_record(p_booking_id uuid) returns jsonb
language plpgsql stable security invoker set search_path='' set row_security=on as $$
declare value jsonb;
begin
 value:=vetit_appointments.finance_record_base(p_booking_id);
 if value is not null and exists(select 1 from vetit_appointments.capture_observations where booking_id=p_booking_id and disposition='review_required') then
  value:=value||jsonb_build_object('paymentState','review_required','amountMinor',null,'reviewRequired',true,
   'refund',case when value->'refund'='null'::jsonb then null else jsonb_build_object('action','review','status','review_required','requestedMinor',null,'retainedMinor',null) end);
 end if;
 return value;
end $$;
revoke all on function vetit_appointments.finance_record(uuid) from public,anon,authenticated,service_role;
grant execute on function vetit_appointments.finance_record(uuid) to vetit_appointment_finance_reader;

-- Same cursor shape; include pre-cancellation conflicts as well as
-- cancellation requests, one row per booking, newest review first.
create or replace function public.vetit_admin_appointment_finance_queue(p_before_at timestamptz default null,p_before_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare rows jsonb; more boolean;
begin
 if auth.uid() is null or not coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false) then return jsonb_build_object('state','restricted');end if;
 if (p_before_at is null)<>(p_before_id is null) then return jsonb_build_object('state','invalid_request');end if;
 with reviews as(
  select booking_id,created_at from vetit_appointments.refund_requests
  union all select booking_id,observed_at from vetit_appointments.capture_observations where disposition='review_required'
 ), dedup as(select booking_id,max(created_at) created_at from reviews group by booking_id),
 page as(select booking_id,created_at,row_number() over(order by created_at desc,booking_id desc) n from dedup
  where p_before_at is null or (created_at,booking_id)<(p_before_at,p_before_id) order by created_at desc,booking_id desc limit 21)
 select coalesce(jsonb_agg(vetit_appointments.finance_record(booking_id)||jsonb_build_object('requestedAt',created_at) order by created_at desc,booking_id desc) filter(where n<=20),'[]'::jsonb),count(*)>20 into rows,more from page;
 return jsonb_build_object('state','available','rows',rows,'more',more);
end $$;
commit;
