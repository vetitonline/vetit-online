-- Disposable loopback rehearsal only, AFTER appointment-payment-capture.
-- Reserve an exact reviewed cancellation proposal, bind an existing provider
-- refund, and record independently verified processed evidence. NEVER issue a
-- refund, restore an appointment, release funds or attest bank settlement.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$'
  or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required';end if;
end $guard$;

create table vetit_appointments.refund_intents (
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null unique references vetit_appointments.refund_requests(booking_id),
 revision integer not null check(revision>0),
 reviewed_by uuid not null references public.profiles(id),
 account_id text not null,
 capture_digest text not null,
 amount_minor bigint not null check(amount_minor between 1 and 9007199254740991),
 created_at timestamptz not null default clock_timestamp(),
 unique(id,account_id),
 foreign key(account_id,capture_digest) references vetit_appointments.capture_observations(account_id,body_digest)
);
create table vetit_appointments.refund_bindings (
 intent_id uuid not null unique,
 account_id text not null,
 provider_refund_id text not null unique check(provider_refund_id ~ '^rfnd_[A-Za-z0-9]{1,96}$'),
 bound_at timestamptz not null default clock_timestamp(),
 primary key(account_id,provider_refund_id),
 foreign key(intent_id,account_id) references vetit_appointments.refund_intents(id,account_id)
);
create table vetit_appointments.refund_observations (
 account_id text not null,
 body_digest text not null check(body_digest ~ '^[a-f0-9]{64}$'),
 event_id text not null check(event_id ~ '^[A-Za-z0-9_-]{1,128}$'),
 booking_id uuid not null references public.bookings(id),
 capture_digest text not null,
 provider_refund_id text not null check(provider_refund_id ~ '^rfnd_[A-Za-z0-9]{1,96}$'),
 provider_payment_order text not null check(provider_payment_order ~ '^order_[A-Za-z0-9]{1,96}$'),
 intent_id uuid,
 amount_minor bigint not null check(amount_minor between 1 and 9007199254740991),
 provider_total_minor bigint not null check(provider_total_minor between 1 and 9007199254740991),
 provider_refunded_minor bigint not null check(provider_refunded_minor between 0 and provider_total_minor),
 occurred_at bigint not null check(occurred_at between 1 and 9007199254740991),
 disposition text not null check(disposition in ('recorded','review_required')),
 reason text not null check(reason in ('matched','unknown_binding','amount_mismatch','aggregate_mismatch','record_changed','payment_conflict')),
 observed_at timestamptz not null default clock_timestamp(),
 primary key(account_id,body_digest,provider_payment_order,provider_total_minor,provider_refunded_minor),
 foreign key(account_id,capture_digest) references vetit_appointments.capture_observations(account_id,body_digest),
 foreign key(intent_id,account_id) references vetit_appointments.refund_intents(id,account_id),
 check((disposition='recorded')=(reason='matched')),
 check(disposition<>'recorded' or intent_id is not null)
);
create unique index appointment_refund_one_intent on vetit_appointments.refund_observations(intent_id) where disposition='recorded';
create unique index appointment_refund_one_provider on vetit_appointments.refund_observations(provider_refund_id) where disposition='recorded';
create index appointment_refund_event on vetit_appointments.refund_observations(account_id,event_id);
create index appointment_refund_review on vetit_appointments.refund_observations(booking_id,observed_at desc) where disposition='review_required';
alter table vetit_appointments.refund_intents enable row level security;
alter table vetit_appointments.refund_bindings enable row level security;
alter table vetit_appointments.refund_observations enable row level security;
revoke all on vetit_appointments.refund_intents,vetit_appointments.refund_bindings,vetit_appointments.refund_observations from public,anon,authenticated,service_role;

-- Shared locked snapshot for the only supported proposal: one exact positive
-- cancellation refund, against one recorded appointment capture, with zero
-- outstanding capture/refund discrepancies. No arbitrary reviewer amount.
create function vetit_appointments.refund_candidate(p_booking uuid,p_account text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare b public.bookings%rowtype;r vetit_appointments.refund_requests%rowtype;c vetit_appointments.capture_observations%rowtype;p public.payments%rowtype;
begin
 select * into b from public.bookings where id=p_booking for update;
 if not found or b.status<>'cancelled' or b.currency_code<>'INR' or b.price_minor not between 1 and 9007199254740991 then return null;end if;
 select * into r from vetit_appointments.refund_requests where booking_id=b.id for update;
 if not found or r.action<>'refund' or r.status<>'review_required' or r.customer_profile_id is distinct from b.customer_profile_id or r.business_id is distinct from b.provider_business_id
  or r.currency_code<>'INR' or r.refund_minor not between 1 and b.price_minor or r.refund_minor::numeric+r.proposed_retained_minor::numeric<>b.price_minor
 then return null;end if;
 select * into c from vetit_appointments.capture_observations where booking_id=b.id and account_id=p_account and disposition='recorded';
 if not found or c.amount_minor<>b.price_minor then return null;end if;
 perform 1 from public.payments where booking_id=b.id for update;
 if (select count(*) from public.payments where booking_id=b.id)<>1 then return null;end if;
 select * into p from public.payments where id=c.payment_row_id;
 if not found or p.booking_id is distinct from b.id or p.order_id is not null or p.customer_profile_id is distinct from b.customer_profile_id
  or p.provider<>'razorpay' or p.provider_payment_reference is distinct from c.payment_id or p.status<>'captured' or p.currency_code<>'INR' or p.amount_minor<>c.amount_minor
  or exists(select 1 from vetit_appointments.capture_observations where booking_id=b.id and disposition='review_required')
  or exists(select 1 from vetit_appointments.refund_observations where booking_id=b.id)
 then return null;end if;
 return jsonb_build_object('revision',b.lifecycle_revision,'captureDigest',c.body_digest,'paymentId',c.payment_id,'paymentRowId',p.id,'totalMinor',c.amount_minor,'amountMinor',r.refund_minor,'retainedMinor',r.proposed_retained_minor);
end $$;
revoke all on function vetit_appointments.refund_candidate(uuid,text) from public,anon,authenticated,service_role;

-- Internal reviewed-request boundary. The distinct trusted reviewer role
-- supplies a verified staff profile in a future orchestration layer. This
-- fixture reserves correlation only: it cannot initiate a refund/retry.
create function vetit_appointments.reserve_refund_intent(p_booking uuid,p_revision integer,p_reviewer uuid,p_account text,p_amount bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare candidate jsonb;i vetit_appointments.refund_intents%rowtype;
begin
 if p_booking is null or p_revision is null or p_revision<1 or p_reviewer is null or p_account is null or p_account !~ '^acc_[A-Za-z0-9]{1,96}$'
  or p_amount is null or p_amount not between 1 and 9007199254740991 or not exists(select 1 from public.profiles where id=p_reviewer)
 then return jsonb_build_object('state','review_required');end if;
 candidate:=vetit_appointments.refund_candidate(p_booking,p_account);
 if candidate is null or (candidate->>'revision')::integer<>p_revision or (candidate->>'amountMinor')::bigint<>p_amount then return jsonb_build_object('state','review_required');end if;
 select * into i from vetit_appointments.refund_intents where booking_id=p_booking;
 if found then
  if i.revision<>p_revision or i.account_id<>p_account or i.amount_minor<>p_amount or i.capture_digest<>candidate->>'captureDigest' or i.reviewed_by<>p_reviewer then return jsonb_build_object('state','review_required');end if;
  return jsonb_build_object('state','existing_intent','intentId',i.id,'paymentId',candidate->>'paymentId','amountMinor',i.amount_minor,'currency','INR');
 end if;
 insert into vetit_appointments.refund_intents(booking_id,revision,reviewed_by,account_id,capture_digest,amount_minor)
 values(p_booking,p_revision,p_reviewer,p_account,candidate->>'captureDigest',p_amount) returning * into i;
 return jsonb_build_object('state','reserved','intentId',i.id,'paymentId',candidate->>'paymentId','amountMinor',i.amount_minor,'currency','INR');
end $$;

-- Only match a pre-existing, independently fetched provider refund. The
-- payment and amount are derived from the locked, immutable reviewed intent.
create function vetit_appointments.bind_refund_evidence(p_intent uuid,p_account text,p_payment text,p_refund text,p_amount bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare i vetit_appointments.refund_intents%rowtype; prior vetit_appointments.refund_bindings%rowtype; c vetit_appointments.capture_observations%rowtype; candidate jsonb;
begin
 if p_intent is null or p_account is null or p_account !~ '^acc_[A-Za-z0-9]{1,96}$' or p_payment is null or p_payment !~ '^pay_[A-Za-z0-9]{1,96}$'
  or p_refund is null or p_refund !~ '^rfnd_[A-Za-z0-9]{1,96}$' or p_amount is null or p_amount not between 1 and 9007199254740991
 then return jsonb_build_object('state','review_required');end if;
 select * into i from vetit_appointments.refund_intents where id=p_intent;
 if not found or i.account_id<>p_account or i.amount_minor<>p_amount then return jsonb_build_object('state','review_required');end if;
 select * into c from vetit_appointments.capture_observations where account_id=i.account_id and body_digest=i.capture_digest;
 if not found or c.payment_id<>p_payment then return jsonb_build_object('state','review_required');end if;
 perform 1 from public.bookings where id=i.booking_id for update;
 select * into prior from vetit_appointments.refund_bindings where intent_id=i.id;
 if found then return jsonb_build_object('state',case when prior.provider_refund_id=p_refund then 'already_bound' else 'review_required' end);end if;
 candidate:=vetit_appointments.refund_candidate(i.booking_id,p_account);
 if candidate is null or (candidate->>'revision')::integer<>i.revision or (candidate->>'amountMinor')::bigint<>i.amount_minor or candidate->>'captureDigest'<>i.capture_digest
 then return jsonb_build_object('state','review_required');end if;
 insert into vetit_appointments.refund_bindings(intent_id,account_id,provider_refund_id) values(i.id,p_account,p_refund) on conflict do nothing;
 return jsonb_build_object('state',case when found then 'bound' else 'review_required' end);
end $$;

-- The trusted worker verifies a signed processed refund AND independently
-- retrieves that refund and its current captured payment with aggregate refund
-- amount. Exact known binding and unchanged cancellation are mandatory.
create function vetit_appointments.record_refund_evidence(p_account text,p_event text,p_digest text,p_order text,p_payment text,p_refund text,p_amount bigint,p_total bigint,p_aggregate bigint,p_occurred bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c vetit_appointments.capture_observations%rowtype;i vetit_appointments.refund_intents%rowtype;prior vetit_appointments.refund_observations%rowtype;
 candidate jsonb;why text:='matched'; outcome text; bound boolean;
begin
 if p_account is null or p_account !~ '^acc_[A-Za-z0-9]{1,96}$' or p_event is null or p_event !~ '^[A-Za-z0-9_-]{1,128}$' or p_digest is null or p_digest !~ '^[a-f0-9]{64}$'
  or p_order is null or p_order !~ '^order_[A-Za-z0-9]{1,96}$' or p_payment is null or p_payment !~ '^pay_[A-Za-z0-9]{1,96}$' or p_refund is null or p_refund !~ '^rfnd_[A-Za-z0-9]{1,96}$'
  or p_amount is null or p_amount not between 1 and 9007199254740991 or p_total is null or p_total not between 1 and 9007199254740991
  or p_aggregate is null or p_aggregate not between 0 and p_total or p_occurred is null or p_occurred not between 1 and 9007199254740991
 then return jsonb_build_object('state','review_required');end if;
 select * into c from vetit_appointments.capture_observations where account_id=p_account and payment_id=p_payment and disposition='recorded';
 if not found then return jsonb_build_object('state','unknown_capture');end if;
 perform 1 from public.bookings where id=c.booking_id for update;
 perform pg_advisory_xact_lock(hashtextextended('vetit-appointment-capture-event:'||p_account||':'||p_event,0));
 perform pg_advisory_xact_lock(hashtextextended('vetit-appointment-refund:'||p_refund,0));
 -- Delivery ID is unsigned; never acknowledge a different signed body as a replay.
 if exists(select 1 from vetit_appointments.capture_observations where account_id=p_account and (event_id=p_event or body_digest=p_digest))
  or exists(select 1 from vetit_appointments.refund_observations where account_id=p_account and event_id=p_event and body_digest<>p_digest)
  or exists(select 1 from vetit_appointments.refund_observations where account_id=p_account and body_digest=p_digest and
      (capture_digest<>c.body_digest or provider_refund_id<>p_refund or amount_minor<>p_amount or occurred_at<>p_occurred))
 then return jsonb_build_object('state','event_conflict');end if;
 select * into prior from vetit_appointments.refund_observations where account_id=p_account and body_digest=p_digest and provider_payment_order=p_order and provider_total_minor=p_total and provider_refunded_minor=p_aggregate;
 if found then return jsonb_build_object('state',case when prior.disposition='recorded' and not exists(select 1 from vetit_appointments.refund_observations where booking_id=c.booking_id and disposition='review_required') then 'already_recorded' else 'review_required' end);end if;
 select ri.* into i from vetit_appointments.refund_bindings rb join vetit_appointments.refund_intents ri on ri.id=rb.intent_id
 where rb.account_id=p_account and rb.provider_refund_id=p_refund and ri.capture_digest=c.body_digest and ri.booking_id=c.booking_id;
 bound:=found;
 -- A different authentic event for an already-processed exact resource is
 -- idempotent only while the fresh aggregate still agrees. A changed total
 -- is retained as new review evidence, even on a replay of the same body.
 if bound and exists(select 1 from vetit_appointments.refund_observations where intent_id=i.id and disposition='recorded') and p_order=c.provider_order_id and p_total=c.amount_minor and p_amount=i.amount_minor and p_aggregate=i.amount_minor
 then return jsonb_build_object('state',case when exists(select 1 from vetit_appointments.refund_observations where booking_id=c.booking_id and disposition='review_required') then 'review_required' else 'already_recorded' end);end if;
 if not bound then why:='unknown_binding';
 elsif p_order<>c.provider_order_id or p_total<>c.amount_minor or p_amount<>i.amount_minor then why:='amount_mismatch';
 elsif p_aggregate<>i.amount_minor then why:='aggregate_mismatch';
 else
  candidate:=vetit_appointments.refund_candidate(c.booking_id,p_account);
  if candidate is null or (candidate->>'revision')::integer<>i.revision or (candidate->>'amountMinor')::bigint<>i.amount_minor or candidate->>'captureDigest'<>i.capture_digest then why:='record_changed';end if;
 end if;
 if why='matched' then
  -- One processed refund per reviewed cancellation. Partial refunds leave
  -- the original capture intact; full refunds update only its local status.
  update vetit_appointments.refund_requests set status='completed' where booking_id=c.booking_id and status='review_required';
  if not found then raise exception 'Refund request changed';end if;
  if i.amount_minor=c.amount_minor then
   update public.payments set status='refunded',updated_at=clock_timestamp() where id=c.payment_row_id and status='captured';
   if not found then raise exception 'Capture changed';end if;
  end if;
  outcome:='recorded';
 else outcome:='review_required';end if;
 insert into vetit_appointments.refund_observations(account_id,body_digest,event_id,booking_id,capture_digest,provider_refund_id,provider_payment_order,intent_id,amount_minor,provider_total_minor,provider_refunded_minor,occurred_at,disposition,reason)
 values(p_account,p_digest,p_event,c.booking_id,c.body_digest,p_refund,p_order,case when bound then i.id end,p_amount,p_total,p_aggregate,p_occurred,outcome,why);
 return jsonb_build_object('state',case when outcome='recorded' then 'refund_recorded' else 'review_required' end);
end $$;

create role vetit_appointment_refund_reviewer nologin noinherit nobypassrls;
create role vetit_appointment_refund_worker nologin noinherit nobypassrls;
grant usage on schema vetit_appointments to vetit_appointment_refund_reviewer,vetit_appointment_refund_worker;
revoke all on function vetit_appointments.reserve_refund_intent(uuid,integer,uuid,text,bigint),vetit_appointments.bind_refund_evidence(uuid,text,text,text,bigint),vetit_appointments.record_refund_evidence(text,text,text,text,text,text,bigint,bigint,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function vetit_appointments.reserve_refund_intent(uuid,integer,uuid,text,bigint) to vetit_appointment_refund_reviewer;
grant execute on function vetit_appointments.bind_refund_evidence(uuid,text,text,text,bigint),vetit_appointments.record_refund_evidence(text,text,text,text,text,text,bigint,bigint,bigint,bigint) to vetit_appointment_refund_worker;

-- No provider IDs, reviewer identities or raw events in customer/staff views.
alter function vetit_appointments.finance_record(uuid) rename to finance_record_capture;
grant select(booking_id,disposition,observed_at,amount_minor) on vetit_appointments.refund_observations to vetit_appointment_finance_reader;
create policy appointment_refund_staff_evidence on vetit_appointments.refund_observations for select to vetit_appointment_finance_reader
 using(auth.uid() is not null and coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false));
create function vetit_appointments.finance_record(p_booking_id uuid) returns jsonb
language plpgsql stable security invoker set search_path='' set row_security=on as $$
declare value jsonb;verified bigint;
begin
 value:=vetit_appointments.finance_record_capture(p_booking_id);
 if value is null then return null;end if;
 if exists(select 1 from vetit_appointments.refund_observations where booking_id=p_booking_id and disposition='review_required') then
  return value||jsonb_build_object('paymentState','review_required','amountMinor',null,'reviewRequired',true,
   'refund',case when value->'refund'='null'::jsonb then null else jsonb_build_object('action','review','status','review_required','requestedMinor',null,'retainedMinor',null) end);
 end if;
 select amount_minor into verified from vetit_appointments.refund_observations where booking_id=p_booking_id and disposition='recorded';
 if found then
  if value->'refund'->>'action'='refund' and value->'refund'->>'status'='completed' and verified=(value->'refund'->>'requestedMinor')::bigint and
   ((value->>'paymentState'='refunded' and verified=(value->>'amountMinor')::bigint) or (value->>'paymentState'='captured' and verified<(value->>'amountMinor')::bigint))
  then return value||jsonb_build_object('providerRefund',jsonb_build_object('status','processed','amountMinor',verified),'reviewRequired',false);end if;
  return value||jsonb_build_object('paymentState','review_required','amountMinor',null,'reviewRequired',true,
   'refund',jsonb_build_object('action','review','status','review_required','requestedMinor',null,'retainedMinor',null));
 end if;
 return value;
end $$;
revoke all on function vetit_appointments.finance_record(uuid) from public,anon,authenticated,service_role;
grant execute on function vetit_appointments.finance_record(uuid) to vetit_appointment_finance_reader;

create or replace function public.vetit_admin_appointment_finance_queue(p_before_at timestamptz default null,p_before_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare rows jsonb; more boolean;
begin
 if auth.uid() is null or not coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false) then return jsonb_build_object('state','restricted');end if;
 if (p_before_at is null)<>(p_before_id is null) then return jsonb_build_object('state','invalid_request');end if;
 with reviews as(
  select booking_id,created_at from vetit_appointments.refund_requests
  union all select booking_id,observed_at from vetit_appointments.capture_observations where disposition='review_required'
  union all select booking_id,observed_at from vetit_appointments.refund_observations
 ), dedup as(select booking_id,max(created_at) created_at from reviews group by booking_id),
 page as(select booking_id,created_at,row_number() over(order by created_at desc,booking_id desc) n from dedup
  where p_before_at is null or (created_at,booking_id)<(p_before_at,p_before_id) order by created_at desc,booking_id desc limit 21)
 select coalesce(jsonb_agg(vetit_appointments.finance_record(booking_id)||jsonb_build_object('requestedAt',created_at) order by created_at desc,booking_id desc) filter(where n<=20),'[]'::jsonb),count(*)>20 into rows,more from page;
 return jsonb_build_object('state','available','rows',rows,'more',more);
end $$;
commit;
