-- Disposable loopback only, AFTER appointment-refund-evidence.proposal.sql.
-- No public webhook route, live scheduler, provider mutation or bank settlement.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$'
  or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required';end if;
end $guard$;

create table vetit_appointments.payment_inbox (
 account_id text not null check(account_id ~ '^acc_[A-Za-z0-9]{1,96}$'),
 body_digest text not null check(body_digest ~ '^[a-f0-9]{64}$'),
 first_event_id text not null check(first_event_id ~ '^[A-Za-z0-9_-]{1,128}$'),
 occurred_at bigint not null check(occurred_at between 1 and 9007199254740991),
 kind text not null check(kind in ('payment','refund','unsupported')),
 event_status text,
 payment_id text,
 provider_order_id text,
 refund_id text,
 amount_minor bigint,
 received_at timestamptz not null default clock_timestamp(),
 available_at timestamptz not null default clock_timestamp(),
 work_state text not null default 'pending' check(work_state in ('pending','leased','processed','observed','review_required','exhausted')),
 attempts integer not null default 0 check(attempts between 0 and 8),
 lease_token uuid,
 lease_until timestamptz,
 booking_id uuid references public.bookings(id),
 outcome text check(outcome in ('capture_recorded','refund_recorded','already_recorded','nonterminal','provider_mismatch','unknown_binding','unknown_capture','unbound_intent','event_conflict','review_required','retry_exhausted')),
 completed_at timestamptz,
 primary key(account_id,body_digest),
 check(
  (kind='unsupported' and event_status is null and payment_id is null and provider_order_id is null and refund_id is null and amount_minor is null)
  or (kind='payment' and event_status is not null and event_status in ('authorized','captured','failed') and payment_id is not null and payment_id ~ '^pay_[A-Za-z0-9]{1,96}$' and provider_order_id is not null and provider_order_id ~ '^order_[A-Za-z0-9]{1,96}$' and refund_id is null and amount_minor is not null and amount_minor between 1 and 9007199254740991)
  or (kind='refund' and event_status is not null and event_status in ('created','processed','failed') and payment_id is not null and payment_id ~ '^pay_[A-Za-z0-9]{1,96}$' and provider_order_id is null and refund_id is not null and refund_id ~ '^rfnd_[A-Za-z0-9]{1,96}$' and amount_minor is not null and amount_minor between 1 and 9007199254740991)
 ),
 check((work_state='leased' and lease_token is not null and lease_until is not null) or (work_state<>'leased' and lease_token is null and lease_until is null)),
 check((work_state in ('processed','observed','review_required','exhausted') and outcome is not null and completed_at is not null) or (work_state in ('pending','leased') and outcome is null and completed_at is null))
);
create table vetit_appointments.payment_inbox_deliveries (
 account_id text not null,
 event_id text not null check(event_id ~ '^[A-Za-z0-9_-]{1,128}$'),
 body_digest text not null,
 primary key(account_id,event_id),
 foreign key(account_id,body_digest) references vetit_appointments.payment_inbox(account_id,body_digest)
);
create index appointment_inbox_pending on vetit_appointments.payment_inbox(account_id,available_at,received_at,body_digest) where work_state='pending';
create index appointment_inbox_leases on vetit_appointments.payment_inbox(account_id,lease_until,received_at,body_digest) where work_state='leased';
create index appointment_inbox_review on vetit_appointments.payment_inbox(booking_id,completed_at desc) where work_state in ('review_required','exhausted');
create index appointment_inbox_open_state on vetit_appointments.payment_inbox(work_state,booking_id) where work_state in ('pending','leased','review_required','exhausted');
alter table vetit_appointments.payment_inbox enable row level security;
alter table vetit_appointments.payment_inbox_deliveries enable row level security;
revoke all on vetit_appointments.payment_inbox,vetit_appointments.payment_inbox_deliveries from public,anon,authenticated,service_role;

-- Only a signature-verifying server intake role can insert normalized facts.
-- An unsigned delivery ID is reserved for every replay; canonical digest
-- equality alone never acknowledges a conflicting ID. No raw body is stored.
create function vetit_appointments.store_payment_event(p_event jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare stored vetit_appointments.payment_inbox%rowtype; created boolean; acct text:=p_event->>'accountId'; digest text:=p_event->>'bodyDigest'; eid text:=p_event->>'eventId'; alias_digest text;
begin
 if p_event->>'provider' is distinct from 'razorpay' or p_event->>'environment' is distinct from 'test'
  or (p_event->>'kind' in ('payment','refund') and p_event->>'currency' is distinct from 'INR')
 then raise exception 'Invalid appointment event';end if;
 insert into vetit_appointments.payment_inbox(account_id,body_digest,first_event_id,occurred_at,kind,event_status,payment_id,provider_order_id,refund_id,amount_minor)
 values(acct,digest,eid,(p_event->>'occurredAt')::bigint,p_event->>'kind',p_event->>'status',p_event->>'paymentId',p_event->>'providerOrderId',p_event->>'refundId',(p_event->>'amountMinor')::bigint)
 on conflict(account_id,body_digest) do nothing;
 created:=found;
 select * into stored from vetit_appointments.payment_inbox where account_id=acct and body_digest=digest;
 if not found or stored.kind is distinct from p_event->>'kind' or stored.event_status is distinct from p_event->>'status'
  or stored.payment_id is distinct from p_event->>'paymentId' or stored.provider_order_id is distinct from p_event->>'providerOrderId'
  or stored.refund_id is distinct from p_event->>'refundId' or stored.amount_minor is distinct from (p_event->>'amountMinor')::bigint
  or stored.occurred_at is distinct from (p_event->>'occurredAt')::bigint
 then raise exception 'Conflicting appointment event';end if;
 insert into vetit_appointments.payment_inbox_deliveries(account_id,event_id,body_digest) values(acct,eid,digest) on conflict(account_id,event_id) do nothing;
 select body_digest into alias_digest from vetit_appointments.payment_inbox_deliveries where account_id=acct and event_id=eid;
 if alias_digest is distinct from digest then raise exception 'Conflicting appointment delivery identifier';end if;
 return jsonb_build_object('state',case when created then 'stored' else 'duplicate' end,'provider','razorpay','environment','test','accountId',acct,'eventId',stored.first_event_id,'bodyDigest',digest);
end $$;

create function vetit_appointments.claim_payment_event(p_account text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e vetit_appointments.payment_inbox%rowtype; at_time timestamptz:=clock_timestamp(); linked uuid; token uuid:=gen_random_uuid();
begin
 if p_account is null or p_account !~ '^acc_[A-Za-z0-9]{1,96}$' then raise exception 'Invalid account';end if;
 with abandoned as(select body_digest from vetit_appointments.payment_inbox where account_id=p_account and work_state='leased' and lease_until<=at_time and attempts>=8
  order by lease_until,body_digest limit 25 for update skip locked)
 update vetit_appointments.payment_inbox set work_state='exhausted',lease_token=null,lease_until=null,outcome='retry_exhausted',completed_at=at_time
 where account_id=p_account and body_digest in(select body_digest from abandoned);
 select * into e from vetit_appointments.payment_inbox where account_id=p_account and attempts<8 and
  ((work_state='pending' and available_at<=at_time) or (work_state='leased' and lease_until<=at_time))
  order by received_at,body_digest limit 1 for update skip locked;
 if not found then return jsonb_build_object('state','idle');end if;
 if e.kind='payment' then
  select pi.booking_id into linked from vetit_appointments.payment_bindings pb join vetit_appointments.payment_intents pi on pi.id=pb.intent_id
   where pb.account_id=e.account_id and pb.provider_order_id=e.provider_order_id;
 elsif e.kind='refund' then
  select booking_id into linked from vetit_appointments.capture_observations where account_id=e.account_id and payment_id=e.payment_id and disposition='recorded';
 end if;
 update vetit_appointments.payment_inbox set work_state='leased',attempts=attempts+1,lease_token=token,lease_until=at_time+interval '60 seconds',booking_id=linked
 where account_id=e.account_id and body_digest=e.body_digest returning * into e;
 return jsonb_build_object('state','claimed','token',e.lease_token,'attempt',e.attempts,'bindingKnown',linked is not null,
  'event',jsonb_strip_nulls(jsonb_build_object('provider','razorpay','environment','test','accountId',e.account_id,'bodyDigest',e.body_digest,'eventId',e.first_event_id,
   'occurredAt',e.occurred_at,'kind',e.kind,'status',e.event_status,'paymentId',e.payment_id,'providerOrderId',e.provider_order_id,'refundId',e.refund_id,'amountMinor',e.amount_minor,'currency',case when e.kind<>'unsupported' then 'INR' end)));
end $$;

-- All lookup data comes from a trusted worker's independent read-only provider
-- queries. The event fields used for the ledger come FROM THE LOCKED INBOX,
-- never a caller-supplied event. Completion (including in-app notification) is
-- atomic with the existing capture/refund ledger operations.
create function vetit_appointments.finish_payment_event(p_account text,p_digest text,p_token uuid,p_attempt integer,p_payment jsonb,p_refund jsonb,p_order jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e vetit_appointments.payment_inbox%rowtype; linked uuid; i vetit_appointments.payment_intents%rowtype; result jsonb;
 final_state text:='review_required'; why text:='provider_mismatch'; total bigint; aggregate bigint;
begin
 select * into e from vetit_appointments.payment_inbox where account_id=p_account and body_digest=p_digest and work_state='leased' and lease_token=p_token and attempts=p_attempt for update;
 if not found or e.lease_until<=clock_timestamp() then raise exception 'Appointment event lease expired or changed';end if;
 if e.kind='unsupported' or (e.kind='payment' and e.event_status<>'captured') or (e.kind='refund' and e.event_status<>'processed') then
  final_state:='observed';why:='nonterminal';
 else
  if e.kind='payment' then
   select pi.booking_id into linked from vetit_appointments.payment_bindings pb join vetit_appointments.payment_intents pi on pi.id=pb.intent_id where pb.account_id=e.account_id and pb.provider_order_id=e.provider_order_id;
  else
   select booking_id into linked from vetit_appointments.capture_observations where account_id=e.account_id and payment_id=e.payment_id and disposition='recorded';
  end if;
  if p_payment->>'provider'='razorpay' and p_payment->>'environment'='test' and p_payment->>'accountId'=e.account_id and p_payment->>'id'=e.payment_id
   and p_payment->>'currency'='INR' and p_payment->'captured'='true'::jsonb and p_payment->>'orderId' ~ '^order_[A-Za-z0-9]{1,96}$'
   and jsonb_typeof(p_payment->'amountMinor')='number' and p_payment->>'amountMinor' ~ '^[0-9]+$'
   and jsonb_typeof(p_payment->'amountRefundedMinor')='number' and p_payment->>'amountRefundedMinor' ~ '^[0-9]+$'
  then
   total:=(p_payment->>'amountMinor')::bigint;aggregate:=(p_payment->>'amountRefundedMinor')::bigint;
   if total between 1 and 9007199254740991 and aggregate between 0 and total then
    if e.kind='payment' and p_payment->>'orderId'=e.provider_order_id and total=e.amount_minor and p_payment->>'status'='captured' and aggregate=0 then
     if linked is not null then
      result:=vetit_appointments.record_payment_capture(e.account_id,e.first_event_id,e.body_digest,e.provider_order_id,e.payment_id,e.amount_minor,e.occurred_at);
     else
      -- The provider order was already paid before a binding was recorded.
      -- Correlate only an immutable appointment receipt and exact paid order
      -- to existing intent. Never bind that order, create another, or settle.
      why:='unknown_binding';
      if p_order->>'provider'='razorpay' and p_order->>'environment'='test' and p_order->>'accountId'=e.account_id and p_order->>'id'=e.provider_order_id
       and p_order->>'receipt' ~ '^va_[a-f0-9]{32}$' and p_order->>'currency'='INR' and p_order->>'status'='paid'
       and p_order->'amountMinor'=to_jsonb(total) and p_order->'paidMinor'=to_jsonb(total) and p_order->'dueMinor'='0'::jsonb
       and p_order->>'attempts' ~ '^[1-9][0-9]*$'
      then
       select pi.* into i from vetit_appointments.payment_intents pi join public.bookings b on b.id=pi.booking_id and b.customer_profile_id=pi.customer_id and b.provider_business_id=pi.business_id where pi.id=substring(p_order->>'receipt' from 4)::uuid and pi.account_id=e.account_id and pi.amount_minor=total;
       if found then linked:=i.booking_id;why:='unbound_intent';end if;
      end if;
     end if;
    elsif e.kind='refund' and ((p_payment->>'status'='captured' and aggregate<total) or (p_payment->>'status'='refunded' and aggregate=total))
     and p_refund->>'provider'='razorpay' and p_refund->>'environment'='test' and p_refund->>'accountId'=e.account_id
     and p_refund->>'id'=e.refund_id and p_refund->>'paymentId'=e.payment_id and p_refund->>'currency'='INR' and p_refund->>'status'='processed'
     and p_refund->'amountMinor'=to_jsonb(e.amount_minor)
    then result:=vetit_appointments.record_refund_evidence(e.account_id,e.first_event_id,e.body_digest,p_payment->>'orderId',e.payment_id,e.refund_id,e.amount_minor,total,aggregate,e.occurred_at);
    end if;
   end if;
  end if;
  if result is not null then
   why:=result->>'state';
   if why in ('capture_recorded','refund_recorded','already_recorded') then
    final_state:='processed';
    if why in ('capture_recorded','refund_recorded') then
     if linked is null then raise exception 'Recorded appointment event without booking';end if;
     perform vetit_appointments.record_event(linked,case when why='capture_recorded' then 'payment_recorded' else 'refund_processed_recorded' end,'{}'::jsonb);
    end if;
   elsif why not in ('unknown_binding','unknown_capture','event_conflict','review_required') then raise exception 'Unexpected appointment evidence outcome';end if;
  end if;
 end if;
 if e.lease_until<=clock_timestamp() then raise exception 'Appointment event lease expired';end if;
 update vetit_appointments.payment_inbox set work_state=final_state,outcome=why,booking_id=coalesce(linked,e.booking_id),completed_at=clock_timestamp(),lease_token=null,lease_until=null
  where account_id=e.account_id and body_digest=e.body_digest;
 return jsonb_build_object('state',final_state,'outcome',why);
end $$;

create function vetit_appointments.retry_payment_event(p_account text,p_digest text,p_token uuid,p_attempt integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e vetit_appointments.payment_inbox%rowtype; next_state text; at_time timestamptz;
begin
 select * into e from vetit_appointments.payment_inbox where account_id=p_account and body_digest=p_digest and work_state='leased' and lease_token=p_token and attempts=p_attempt for update;
 at_time:=clock_timestamp();
 if not found or e.lease_until<=at_time then raise exception 'Appointment event lease expired or changed';end if;
 next_state:=case when e.attempts>=8 then 'exhausted' else 'pending' end;
 update vetit_appointments.payment_inbox set work_state=next_state,lease_token=null,lease_until=null,
  available_at=at_time+least(300,2^e.attempts)*interval '1 second',
  outcome=case when next_state='exhausted' then 'retry_exhausted' end,completed_at=case when next_state='exhausted' then at_time end
 where account_id=e.account_id and body_digest=e.body_digest;
 return jsonb_build_object('state',next_state);
end $$;

create role vetit_appointment_inbox_intake nologin noinherit nobypassrls;
create role vetit_appointment_inbox_worker nologin noinherit nobypassrls;
grant usage on schema vetit_appointments to vetit_appointment_inbox_intake,vetit_appointment_inbox_worker;
revoke all on function vetit_appointments.store_payment_event(jsonb),vetit_appointments.claim_payment_event(text),vetit_appointments.finish_payment_event(text,text,uuid,integer,jsonb,jsonb,jsonb),vetit_appointments.retry_payment_event(text,text,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function vetit_appointments.store_payment_event(jsonb) to vetit_appointment_inbox_intake;
grant execute on function vetit_appointments.claim_payment_event(text),vetit_appointments.finish_payment_event(text,text,uuid,integer,jsonb,jsonb,jsonb),vetit_appointments.retry_payment_event(text,text,uuid,integer) to vetit_appointment_inbox_worker;

-- Review-linked events suppress uncertain amounts on all existing customer
-- views; unmatched events remain anonymous staff queue counts, never guessed
-- customer assignments or public provider references.
alter function vetit_appointments.finance_record(uuid) rename to finance_record_refund;
grant select(booking_id,work_state,completed_at) on vetit_appointments.payment_inbox to vetit_appointment_finance_reader;
create policy appointment_inbox_staff_state on vetit_appointments.payment_inbox for select to vetit_appointment_finance_reader
 using(auth.uid() is not null and coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false));
create function vetit_appointments.finance_record(p_booking_id uuid) returns jsonb
language plpgsql stable security invoker set search_path='' set row_security=on as $$
declare value jsonb;
begin
 value:=vetit_appointments.finance_record_refund(p_booking_id);
 if value is not null and exists(select 1 from vetit_appointments.payment_inbox where booking_id=p_booking_id and work_state in ('review_required','exhausted')) then
  return (value-'providerRefund')||jsonb_build_object('paymentState','review_required','amountMinor',null,'reviewRequired',true,
   'refund',case when value->'refund'='null'::jsonb then null else jsonb_build_object('action','review','status','review_required','requestedMinor',null,'retainedMinor',null) end);
 end if;
 return value;
end $$;
revoke all on function vetit_appointments.finance_record(uuid) from public,anon,authenticated,service_role;
grant execute on function vetit_appointments.finance_record(uuid) to vetit_appointment_finance_reader;

create or replace function public.vetit_admin_appointment_finance_queue(p_before_at timestamptz default null,p_before_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare rows jsonb; more boolean; counts jsonb;
begin
 if auth.uid() is null or not coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false) then return jsonb_build_object('state','restricted');end if;
 if (p_before_at is null)<>(p_before_id is null) then return jsonb_build_object('state','invalid_request');end if;
 with reviews as(
  select booking_id,created_at from vetit_appointments.refund_requests
  union all select booking_id,observed_at from vetit_appointments.capture_observations where disposition='review_required'
  union all select booking_id,observed_at from vetit_appointments.refund_observations
  union all select booking_id,completed_at from vetit_appointments.payment_inbox where booking_id is not null and work_state in ('review_required','exhausted')
 ), dedup as(select booking_id,max(created_at) created_at from reviews group by booking_id),
 page as(select booking_id,created_at,row_number() over(order by created_at desc,booking_id desc) n from dedup
  where p_before_at is null or (created_at,booking_id)<(p_before_at,p_before_id) order by created_at desc,booking_id desc limit 21)
 select coalesce(jsonb_agg(vetit_appointments.finance_record(booking_id)||jsonb_build_object('requestedAt',created_at) order by created_at desc,booking_id desc) filter(where n<=20),'[]'::jsonb),count(*)>20 into rows,more from page;
 select jsonb_build_object('awaiting',count(*) filter(where work_state in ('pending','leased')),'reviewRequired',count(*) filter(where work_state='review_required'),
 'exhausted',count(*) filter(where work_state='exhausted'),'unlinked',count(*) filter(where booking_id is null and work_state in ('review_required','exhausted'))) into counts from vetit_appointments.payment_inbox where work_state in ('pending','leased','review_required','exhausted');
 return jsonb_build_object('state','available','rows',rows,'more',more,'inbox',counts);
end $$;
commit;
