-- Disposable combined Test payment recovery only, after payment-aware-expiry.
-- Never creates an order, sends a refund, releases stock or calls a provider.
begin;
do $guard$ begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' then
   raise exception 'Disposable loopback payment database required';
 end if;
end $guard$;
create table vetit_payments.recovery_captures (
 provider text not null,
 environment text not null,
 account_id text not null,
 provider_order_id text not null,
 hold_attempt uuid not null unique references vetit_payments.expired_hold_reviews(hold_attempt),
 source_event_digest text not null,
 marked_at_ms bigint not null check(marked_at_ms>=0),
 primary key(provider,environment,account_id,provider_order_id),
 foreign key(provider,environment,account_id,provider_order_id)
   references vetit_payments.capture_evidence(provider,environment,account_id,provider_order_id),
 foreign key(provider,environment,account_id,source_event_digest)
   references vetit_payments.events(provider,environment,account_id,body_digest)
);
alter table vetit_payments.recovery_captures enable row level security;
revoke all on vetit_payments.recovery_captures from public;

-- A recovery-only capture can fund the existing approved full-refund ledger,
-- never an automatic order. Retain the marker permanently in this rehearsal.
create function vetit_payments.immutable_recovery_capture() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin raise exception 'Recovery capture is immutable'; end $$;
create trigger immutable_recovery_capture before update or delete on vetit_payments.recovery_captures
 for each row execute function vetit_payments.immutable_recovery_capture();
create function vetit_payments.reject_recovery_order() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if exists(select 1 from vetit_payments.recovery_captures r where r.hold_attempt=new.hold_attempt) then
   raise exception 'Recovery capture cannot confirm an order';
 end if;
 return new;
end $$;
create trigger reject_recovery_order before insert or update on vetit_payments.order_receipts
 for each row execute function vetit_payments.reject_recovery_order();
create function vetit_payments.reject_recovery_consumption() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if new.consumed_order_id is distinct from old.consumed_order_id
   and exists(select 1 from vetit_payments.recovery_captures r where r.hold_attempt=old.attempt) then
   raise exception 'Recovery capture cannot consume stock';
 end if;
 return new;
end $$;
create trigger reject_recovery_consumption before update of consumed_order_id on vetit_stock.authoritative_holds
 for each row execute function vetit_payments.reject_recovery_consumption();

-- Server supplies the independently authenticated payment's exact identity and
-- amount only after an assessed signed inbox event. This private transaction
-- rechecks local records under the same capture/hold lock order as order/refund.
create function vetit_payments.record_expired_capture(p_account text,p_digest text,p_order text,p_payment text,p_amount bigint)
returns text language plpgsql security invoker set search_path=pg_catalog as $$
declare e vetit_payments.events%rowtype; b vetit_payments.checkout_bindings%rowtype;
 c vetit_payments.capture_evidence%rowtype; h vetit_stock.authoritative_holds%rowtype; stamp bigint;
begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' then
   raise exception 'Disposable loopback payment database required';
 end if;
 select * into e from vetit_payments.events where provider='razorpay' and environment='test'
   and account_id=p_account and body_digest=p_digest for update;
 if not found or e.work_state<>'assessed' or e.kind<>'payment' or e.event_status<>'captured'
   or e.currency<>'INR' or e.payment_id is distinct from p_payment
   or e.provider_order_id is distinct from p_order or e.amount_minor is distinct from p_amount
   or not coalesce((e.decision='capture_candidate' or (e.decision='manual_review' and e.reason='order_or_reservation_unavailable')
      or (e.decision='observe_only' and e.reason='capture_already_recorded')),false) then
   return 'event_not_eligible';
 end if;
 select * into b from vetit_payments.checkout_bindings where provider='razorpay' and environment='test'
   and account_id=p_account and provider_order_id=p_order;
 if not found or b.total_minor is distinct from p_amount then return 'binding_not_eligible'; end if;
 -- A committed capture row is locked before the hold, matching order and refund.
 select * into c from vetit_payments.capture_evidence where provider='razorpay' and environment='test'
   and account_id=p_account and provider_order_id=p_order for update;
 select * into h from vetit_stock.authoritative_holds where attempt=b.hold_attempt::uuid and buyer=b.buyer_id::uuid for update;
 if not found or h.released_at is not null or h.consumed_order_id is not null or h.expires_at>clock_timestamp()
   or not exists(select 1 from vetit_payments.expired_hold_reviews r where r.hold_attempt=h.attempt)
   or exists(select 1 from vetit_payments.order_receipts o where o.provider='razorpay' and o.environment='test'
      and o.account_id=p_account and o.provider_order_id=p_order) then return 'hold_not_eligible'; end if;
 -- A prior writer may have inserted capture while this transaction waited for
 -- the hold. Read it afresh without taking a new lock in reverse order.
 select * into c from vetit_payments.capture_evidence where provider='razorpay' and environment='test'
   and account_id=p_account and provider_order_id=p_order;
 if found then
   if c.payment_id is distinct from p_payment or c.amount_minor is distinct from p_amount then return 'identifier_conflict'; end if;
 else
   stamp:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
   insert into vetit_payments.capture_evidence(provider,environment,account_id,provider_order_id,payment_id,body_digest,amount_minor,recorded_at_ms)
     values('razorpay','test',p_account,p_order,p_payment,p_digest,p_amount,stamp) on conflict do nothing;
   if not found then return 'identifier_conflict'; end if;
 end if;
 if exists(select 1 from vetit_payments.recovery_captures r where r.provider='razorpay' and r.environment='test'
   and r.account_id=p_account and r.provider_order_id=p_order and r.hold_attempt=h.attempt) then return 'already_recorded'; end if;
 insert into vetit_payments.recovery_captures(provider,environment,account_id,provider_order_id,hold_attempt,source_event_digest,marked_at_ms)
   values('razorpay','test',p_account,p_order,h.attempt,p_digest,floor(extract(epoch from clock_timestamp())*1000)::bigint);
 return 'recovery_capture_recorded';
end $$;
revoke execute on function vetit_payments.immutable_recovery_capture(),vetit_payments.reject_recovery_order(),
 vetit_payments.reject_recovery_consumption(),vetit_payments.record_expired_capture(text,text,text,text,bigint) from public;
commit;
