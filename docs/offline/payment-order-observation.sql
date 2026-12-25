-- Fresh disposable loopback payment-commerce fixture only. A recorded provider
-- order is evidence for private review, never a binding or release authority.
begin;
do $guard$ begin
 if current_database() <> 'vetit_payment_inbox_scratch'
   or host(inet_server_addr()) is distinct from '127.0.0.1' then
   raise exception 'Disposable loopback payment database required';
 end if;
end $guard$;

create table vetit_payments.unconfirmed_order_observations (
 hold_attempt uuid primary key references vetit_payments.expired_hold_reviews(hold_attempt),
 account_id text not null check(account_id ~ '^acc_[A-Za-z0-9]{1,96}$'),
 receipt text not null check(receipt ~ '^vt_[0-9a-f]{32}$'),
 provider_order_id text not null check(provider_order_id ~ '^order_[A-Za-z0-9]{1,96}$'),
 amount_minor bigint not null check(amount_minor between 1 and 9007199254740991),
 paid_minor bigint not null check(paid_minor>=0 and paid_minor<=amount_minor),
 due_minor bigint not null check(due_minor=amount_minor-paid_minor),
 attempts bigint not null check(attempts between 0 and 9007199254740991),
 status text not null check(status in ('created','attempted','paid')),
 observed_at timestamptz not null default clock_timestamp(),
 unique(account_id,provider_order_id),
 check(status<>'created' or (attempts=0 and paid_minor=0)),
 check(status<>'attempted' or attempts>0),
 check(status<>'paid' or (attempts>0 and paid_minor=amount_minor))
);
alter table vetit_payments.unconfirmed_order_observations enable row level security;
revoke all on vetit_payments.unconfirmed_order_observations from public;

-- Independently serialize observations and any later binding/release on the
-- original hold; only the recorded unknown-order case and exact immutable
-- intent may acquire an observation. The first observation remains historic.
create function vetit_payments.guard_unconfirmed_order_observation() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
declare h vetit_stock.authoritative_holds%rowtype;
begin
 if tg_op<>'INSERT' then raise exception 'Order observation is immutable'; end if;
 select * into h from vetit_stock.authoritative_holds where attempt=new.hold_attempt for update;
 if not found then raise exception 'Order observation unavailable'; end if;
 -- Serialize the provider identity across different holds as well. Binding
 -- uses the same key after its existing hold lock. Hash collisions only
 -- serialize unrelated work; exact identity checks remain necessary.
 perform pg_advisory_xact_lock(hashtextextended('vetit_order_observation:'||new.account_id||':'||new.provider_order_id,0));
 if h.released_at is not null or h.consumed_order_id is not null or h.expires_at>clock_timestamp()
   or not exists(select 1 from vetit_payments.checkout_intents i
      join vetit_payments.expired_hold_reviews r using(hold_attempt)
      where i.hold_attempt=h.attempt and i.buyer_id=h.buyer and i.account_id=new.account_id
      and i.receipt=new.receipt and i.total_minor=new.amount_minor and r.reason='provider_order_unconfirmed')
   or exists(select 1 from vetit_payments.checkout_bindings b
      where b.hold_attempt=h.attempt::text or (b.provider='razorpay' and b.environment='test'
        and b.account_id=new.account_id and b.provider_order_id=new.provider_order_id)) then
   raise exception 'Order observation unavailable';
 end if;
 new.observed_at:=clock_timestamp();
 return new;
end $$;
create trigger unconfirmed_order_observation_guard before insert or update or delete on vetit_payments.unconfirmed_order_observations
 for each row execute function vetit_payments.guard_unconfirmed_order_observation();
-- Lock order matches ordinary checkout binding: lock the hold before
-- inspecting recovery evidence. The existing binding guard locks that same
-- row; this is a separate defense against a later binding of observed evidence.
create function vetit_payments.reject_observed_order_binding() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('vetit_order_observation:'||new.account_id||':'||new.provider_order_id,0));
 if exists(select 1 from vetit_payments.unconfirmed_order_observations o
    where o.hold_attempt::text=new.hold_attempt or (o.account_id=new.account_id and o.provider_order_id=new.provider_order_id)) then
   raise exception 'Observed provider order requires recovery';
 end if;
 return new;
end $$;
create trigger zz_reject_observed_order_binding before insert on vetit_payments.checkout_bindings
 for each row execute function vetit_payments.reject_observed_order_binding();
revoke execute on function vetit_payments.guard_unconfirmed_order_observation(),vetit_payments.reject_observed_order_binding() from public;
-- Private recovery-only captured-payment evidence for an observed unbound
-- order. It is deliberately separate from the payable capture ledger: no
-- checkout binding, order confirmation, stock release or refund authority.
create table vetit_payments.unconfirmed_capture_observations (
 provider text not null check(provider='razorpay'),
 environment text not null check(environment='test'),
 account_id text not null,
 provider_order_id text not null,
 hold_attempt uuid not null unique references vetit_payments.unconfirmed_order_observations(hold_attempt),
 payment_id text not null check(payment_id ~ '^pay_[A-Za-z0-9]{1,96}$'),
 source_event_digest text not null,
 amount_minor bigint not null check(amount_minor between 1 and 9007199254740991),
 recorded_at timestamptz not null default clock_timestamp(),
 primary key(account_id,provider_order_id),
 unique(account_id,payment_id),
 unique(account_id,provider_order_id,amount_minor),
 foreign key(account_id,provider_order_id) references vetit_payments.unconfirmed_order_observations(account_id,provider_order_id),
 foreign key(provider,environment,account_id,source_event_digest)
   references vetit_payments.events(provider,environment,account_id,body_digest)
);
alter table vetit_payments.unconfirmed_capture_observations enable row level security;
revoke all on vetit_payments.unconfirmed_capture_observations from public;

-- A payment identifier can appear in only one capture ledger. Both insert
-- paths acquire the same key after their existing event/hold checks.
create function vetit_payments.reject_recovery_payment_reuse() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('vetit_capture_identity:'||new.account_id||':'||new.payment_id,0));
 if exists(select 1 from vetit_payments.unconfirmed_capture_observations c
   where c.account_id=new.account_id and c.payment_id=new.payment_id) then
   raise exception 'Payment identifier requires recovery';
 end if;
 return new;
end $$;
create trigger reject_recovery_payment_reuse before insert on vetit_payments.capture_evidence
 for each row execute function vetit_payments.reject_recovery_payment_reuse();

-- Independently validate any insert, even if trusted scratch code bypasses
-- the adapter. Preserve event -> hold -> payment identity lock order.
create function vetit_payments.guard_unconfirmed_capture() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
declare e vetit_payments.events%rowtype; h vetit_stock.authoritative_holds%rowtype;
begin
 if tg_op<>'INSERT' then raise exception 'Capture observation is immutable'; end if;
 select * into e from vetit_payments.events where provider=new.provider and environment=new.environment
   and account_id=new.account_id and body_digest=new.source_event_digest for update;
 if not found or e.work_state<>'assessed' or e.decision is distinct from 'manual_review'
   or e.reason is distinct from 'unknown_order' or e.kind<>'payment' or e.event_status<>'captured'
   or e.currency<>'INR' or e.provider_order_id is distinct from new.provider_order_id
   or e.payment_id is distinct from new.payment_id or e.amount_minor is distinct from new.amount_minor then
   raise exception 'Capture observation unavailable';
 end if;
 select * into h from vetit_stock.authoritative_holds where attempt=new.hold_attempt for update;
 if not found or h.released_at is not null or h.consumed_order_id is not null or h.expires_at>clock_timestamp()
   or not exists(select 1 from vetit_payments.unconfirmed_order_observations o
     join vetit_payments.checkout_intents i using(hold_attempt)
     join vetit_payments.expired_hold_reviews r using(hold_attempt)
     where o.hold_attempt=h.attempt and o.account_id=new.account_id and o.provider_order_id=new.provider_order_id
       and o.amount_minor=new.amount_minor and i.buyer_id=h.buyer and i.account_id=o.account_id
       and i.receipt=o.receipt and i.total_minor=o.amount_minor and r.reason='provider_order_unconfirmed')
   or exists(select 1 from vetit_payments.checkout_bindings b where b.hold_attempt=h.attempt::text
     or (b.account_id=new.account_id and b.provider_order_id=new.provider_order_id)) then
   raise exception 'Capture observation unavailable';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit_capture_identity:'||new.account_id||':'||new.payment_id,0));
 if exists(select 1 from vetit_payments.capture_evidence c where c.account_id=new.account_id and c.payment_id=new.payment_id) then
   raise exception 'Payment identifier requires review';
 end if;
 new.recorded_at:=clock_timestamp();
 return new;
end $$;
create trigger guard_unconfirmed_capture before insert or update or delete on vetit_payments.unconfirmed_capture_observations
 for each row execute function vetit_payments.guard_unconfirmed_capture();

create function vetit_payments.record_unconfirmed_capture(p_account text,p_digest text,p_attempt uuid,p_order text,p_payment text,p_amount bigint)
returns text language plpgsql security invoker set search_path=pg_catalog as $$
declare prior vetit_payments.unconfirmed_capture_observations%rowtype;
begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' then
   raise exception 'Disposable loopback payment database required';
 end if;
 -- The insert trigger checks signed event, current hold, observation and
 -- global identifier conflict under locks; never acquires network authority.
 insert into vetit_payments.unconfirmed_capture_observations
   (provider,environment,account_id,provider_order_id,hold_attempt,payment_id,source_event_digest,amount_minor)
 values('razorpay','test',p_account,p_order,p_attempt,p_payment,p_digest,p_amount)
 on conflict do nothing;
 if found then return 'unconfirmed_capture_recorded'; end if;
 select * into prior from vetit_payments.unconfirmed_capture_observations where hold_attempt=p_attempt;
 if found and prior.account_id=p_account and prior.provider_order_id=p_order
   and prior.payment_id=p_payment and prior.amount_minor=p_amount then return 'already_recorded'; end if;
 return 'identifier_conflict';
end $$;

-- An observation excludes order receipt/stock consumption even if legacy
-- stock helpers are invoked directly by scratch code. No release exception.
create function vetit_payments.reject_observed_order_consumption() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if new.consumed_order_id is distinct from old.consumed_order_id and
   exists(select 1 from vetit_payments.unconfirmed_order_observations o where o.hold_attempt=old.attempt) then
   raise exception 'Observed provider order requires recovery';
 end if;
 return new;
end $$;
create trigger reject_observed_order_consumption before update of consumed_order_id on vetit_stock.authoritative_holds
 for each row execute function vetit_payments.reject_observed_order_consumption();
revoke execute on function vetit_payments.reject_recovery_payment_reuse(),vetit_payments.guard_unconfirmed_capture(),
 vetit_payments.record_unconfirmed_capture(text,text,uuid,text,text,bigint),vetit_payments.reject_observed_order_consumption() from public;
commit;
