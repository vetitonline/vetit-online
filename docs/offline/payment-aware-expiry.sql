-- Disposable combined payment-commerce rehearsal ONLY. Install after bindings
-- and order receipts, before any payment intents/bindings. No hosted migration,
-- payment calls, refund, scheduler, or release of a payment-protected hold.
begin;
do $guard$ begin
 if current_database() <> 'vetit_payment_inbox_scratch'
   or host(inet_server_addr()) is distinct from '127.0.0.1' then
   raise exception 'Disposable loopback payment database required';
 end if;
 if exists(select 1 from vetit_payments.checkout_bindings) then
   raise exception 'Fresh payment lifecycle fixture required';
 end if;
end $guard$;

-- Marker must commit BEFORE contacting provider order creation. A lost
-- acknowledgement/external response is recovery-only, not a creation replay.
create table vetit_payments.checkout_intents (
 hold_attempt uuid primary key references vetit_stock.authoritative_holds(attempt),
 buyer_id uuid not null,
 account_id text not null check(account_id ~ '^acc_[A-Za-z0-9]{1,96}$'),
 receipt text generated always as ('vt_' || replace(hold_attempt::text,'-','')) stored unique,
 checkout_digest text not null check(checkout_digest ~ '^[a-f0-9]{64}$'),
 total_minor bigint not null check(total_minor between 1 and 9007199254740991),
 payable_expires_ms bigint not null check(payable_expires_ms>0),
 created_at timestamptz not null default clock_timestamp()
);
create table vetit_payments.expired_hold_reviews (
 hold_attempt uuid primary key references vetit_payments.checkout_intents(hold_attempt),
 reason text not null check(reason in ('provider_order_unconfirmed','payment_outcome_unverified',
   'recorded_capture_without_order','order_receipt_without_consumed_hold')),
 observed_at timestamptz not null default clock_timestamp()
);
revoke all on vetit_payments.checkout_intents,vetit_payments.expired_hold_reviews from public;
alter table vetit_payments.checkout_intents enable row level security;
alter table vetit_payments.expired_hold_reviews enable row level security;

-- Both the marker and binding acquire the hold row first, as does release.
-- This closes the read/no-intent vs provider creation race.
create function vetit_payments.guard_checkout_intent() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
declare h vetit_stock.authoritative_holds%rowtype;
begin
 if tg_op<>'INSERT' then raise exception 'Payment intent is immutable'; end if;
 select * into h from vetit_stock.authoritative_holds where attempt=new.hold_attempt for update;
 if not found or h.buyer is distinct from new.buyer_id or h.released_at is not null
   or h.consumed_order_id is not null or h.expires_at<=clock_timestamp()
   or new.payable_expires_ms>floor(extract(epoch from h.expires_at)*1000)::bigint
   or new.payable_expires_ms<=floor(extract(epoch from clock_timestamp())*1000)::bigint then
   raise exception 'Checkout intent unavailable';
 end if;
 new.created_at:=clock_timestamp();
 return new;
end $$;
create trigger payment_intent_guard before insert or update or delete on vetit_payments.checkout_intents
 for each row execute function vetit_payments.guard_checkout_intent();

create function vetit_payments.prepare_checkout_intent(p_attempt uuid,p_buyer uuid,p_digest text,p_total bigint,p_expires bigint,p_account text) returns boolean
language plpgsql security invoker set search_path=pg_catalog as $$
declare h vetit_stock.authoritative_holds%rowtype;
begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' then
   raise exception 'Disposable loopback payment database required';
 end if;
 select * into h from vetit_stock.authoritative_holds where attempt=p_attempt and buyer=p_buyer for update;
 if not found then raise exception 'Checkout intent unavailable'; end if;
 if exists(select 1 from vetit_payments.checkout_intents i where i.hold_attempt=p_attempt) then
   if not exists(select 1 from vetit_payments.checkout_intents i where i.hold_attempt=p_attempt and i.account_id=p_account) then
     raise exception 'Checkout intent unavailable';
   end if;
   return false;
 end if;
 if h.released_at is not null or h.consumed_order_id is not null or h.expires_at<=clock_timestamp() then
   raise exception 'Checkout intent unavailable';
 end if;
 insert into vetit_payments.checkout_intents(hold_attempt,buyer_id,checkout_digest,total_minor,payable_expires_ms,account_id)
 values(p_attempt,p_buyer,p_digest,p_total,p_expires,p_account);
 return true;
end $$;

create function vetit_payments.guard_checkout_binding() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
declare h vetit_stock.authoritative_holds%rowtype;
begin
 if tg_op<>'INSERT' then raise exception 'Checkout binding is immutable'; end if;
 select * into h from vetit_stock.authoritative_holds where attempt=new.hold_attempt::uuid for update;
 if not found or h.attempt::text is distinct from new.hold_attempt or h.buyer::text is distinct from new.buyer_id
    or h.released_at is not null or h.consumed_order_id is not null or h.expires_at<=clock_timestamp()
    or new.hold_expires_ms>floor(extract(epoch from h.expires_at)*1000)::bigint
    or new.hold_expires_ms<=floor(extract(epoch from clock_timestamp())*1000)::bigint
    or not exists(select 1 from vetit_payments.checkout_intents i where i.hold_attempt=h.attempt and i.buyer_id=h.buyer and i.account_id=new.account_id
      and i.checkout_digest=new.checkout_digest and i.total_minor=new.total_minor and i.payable_expires_ms=new.hold_expires_ms) then
   raise exception 'Checkout binding unavailable';
 end if;
 return new;
end $$;
create trigger payment_binding_guard before insert or update or delete on vetit_payments.checkout_bindings
 for each row execute function vetit_payments.guard_checkout_binding();

-- Includes direct/manual release and legacy stock functions. Their inventory
-- updates and the hold status write are in one transaction: a refused
-- transition rolls back the entire function, not just the hold row.
create function vetit_payments.guard_payment_protected_hold() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if exists(select 1 from vetit_payments.checkout_intents i where i.hold_attempt=old.attempt) then
   if tg_op='DELETE' then raise exception 'Payment recovery required'; end if;
   if new.attempt is distinct from old.attempt or new.buyer is distinct from old.buyer
      or new.accepted_quote is distinct from old.accepted_quote or new.expires_at is distinct from old.expires_at
      or new.released_at is distinct from old.released_at then
      raise exception 'Payment recovery required';
   end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger payment_protected_hold_guard before update or delete on vetit_stock.authoritative_holds
 for each row execute function vetit_payments.guard_payment_protected_hold();

-- Explicitly retire unpaid-only draining in this payment-enabled fixture.
create or replace function vetit_stock.release_expired_authoritative()
returns integer language plpgsql security invoker set search_path=pg_catalog as $$
begin raise exception 'Payment-aware expiry drain required'; end $$;

-- Bounded independent work queues prevent unresolved payment cases starving
-- genuinely unpaid expiry. Skip busy hold locks; backlog remains visible.
-- Once an intent exists, absence of a binding/capture is NOT evidence of no
-- payment. Review cases are append-only first observations, not resolutions.
create function vetit_stock.drain_payment_aware_expiries()
returns table(released integer,queued integer,backlog boolean,review_pending boolean)
language plpgsql security invoker set search_path=pg_catalog as $$
declare h record; reason_text text;
begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' then
   raise exception 'Disposable loopback payment database required';
 end if;
 released:=0; queued:=0;
 for h in select hold.attempt,hold.buyer from vetit_stock.authoritative_holds hold
   where hold.released_at is null and hold.consumed_order_id is null and hold.expires_at<=clock_timestamp()
     and not exists(select 1 from vetit_payments.checkout_intents i where i.hold_attempt=hold.attempt)
   order by hold.expires_at,hold.attempt limit 25 for update of hold skip locked loop
   -- Separate statement after row lock; a concurrent intent must not be
   -- missed by the cursor snapshot. The hold trigger independently rechecks.
   if exists(select 1 from vetit_payments.checkout_intents i where i.hold_attempt=h.attempt) then continue; end if;
   perform vetit_stock.release_authoritative(h.attempt,h.buyer);
   released:=released+1;
 end loop;
 for h in select hold.attempt from vetit_stock.authoritative_holds hold
   where hold.released_at is null and hold.consumed_order_id is null and hold.expires_at<=clock_timestamp()
     and exists(select 1 from vetit_payments.checkout_intents i where i.hold_attempt=hold.attempt)
     and not exists(select 1 from vetit_payments.expired_hold_reviews r where r.hold_attempt=hold.attempt)
   order by hold.expires_at,hold.attempt limit 25 for update of hold skip locked loop
   select case
     when o.order_id is not null then 'order_receipt_without_consumed_hold'
     when c.payment_id is not null then 'recorded_capture_without_order'
     else 'payment_outcome_unverified' end into reason_text
   from vetit_payments.checkout_bindings b
   left join vetit_payments.capture_evidence c using(provider,environment,account_id,provider_order_id)
   left join vetit_payments.order_receipts o using(provider,environment,account_id,provider_order_id)
   where b.hold_attempt=h.attempt::text;
   if not found then reason_text:='provider_order_unconfirmed'; end if;
   insert into vetit_payments.expired_hold_reviews(hold_attempt,reason) values(h.attempt,reason_text)
      on conflict(hold_attempt) do nothing;
   if found then queued:=queued+1; end if;
 end loop;
 select exists(select 1 from vetit_stock.authoritative_holds hold
   where hold.released_at is null and hold.consumed_order_id is null and hold.expires_at<=clock_timestamp()
     and not exists(select 1 from vetit_payments.expired_hold_reviews r where r.hold_attempt=hold.attempt))
 into backlog;
 select exists(select 1 from vetit_payments.expired_hold_reviews r
   join vetit_stock.authoritative_holds hold on hold.attempt=r.hold_attempt
   where hold.released_at is null and hold.consumed_order_id is null)
 into review_pending;
 return next;
end $$;

revoke execute on function vetit_payments.guard_checkout_intent(),vetit_payments.prepare_checkout_intent(uuid,uuid,text,bigint,bigint,text),
 vetit_payments.guard_checkout_binding(),vetit_payments.guard_payment_protected_hold(),
 vetit_stock.release_expired_authoritative(),vetit_stock.drain_payment_aware_expiries() from public;
commit;
