-- Combined disposable Test fixture. Apply after payment-recovery-capture.sql.
-- Never sends a refund, creates an order, restores sold units, or calls a provider.
begin;
do $guard$ begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' then
   raise exception 'Disposable loopback payment database required';
 end if;
end $guard$;
create table vetit_payments.recovery_resolutions (
 hold_attempt uuid primary key references vetit_stock.authoritative_holds(attempt),
 provider text not null,
 environment text not null,
 account_id text not null,
 provider_order_id text not null,
 capture_kind text not null default 'bound' check(capture_kind in ('bound','unconfirmed')),
 bound_order_id text generated always as (case when capture_kind='bound' then provider_order_id end) stored,
 unconfirmed_order_id text generated always as (case when capture_kind='unconfirmed' then provider_order_id end) stored,
 request_id uuid not null,
 amount_minor bigint not null check(amount_minor between 1 and 9007199254740991),
 release_xid xid8 not null,
 resolved_at timestamptz not null default clock_timestamp(),
 unique(provider,environment,account_id,request_id),
 foreign key(provider,environment,account_id,bound_order_id)
   references vetit_payments.recovery_captures(provider,environment,account_id,provider_order_id),
 foreign key(account_id,unconfirmed_order_id,amount_minor)
   references vetit_payments.unconfirmed_capture_observations(account_id,provider_order_id,amount_minor),
 foreign key(provider,environment,account_id,request_id)
   references vetit_payments.refund_requests(provider,environment,account_id,request_id)
);
alter table vetit_payments.recovery_resolutions enable row level security;
revoke all on vetit_payments.recovery_resolutions from public;
create function vetit_payments.immutable_recovery_resolution() returns trigger
 language plpgsql security invoker set search_path=pg_catalog as $$
begin raise exception 'Recovery resolution is immutable'; end $$;
create trigger immutable_recovery_resolution before update or delete on vetit_payments.recovery_resolutions
 for each row execute function vetit_payments.immutable_recovery_resolution();

-- Unconfirmed capture refunds are full recovery only. A trusted operator
-- reserves once, then binds a verified existing refund, then records a
-- committed assessed signed refund event. No direct skipped or reverse step.
create function vetit_payments.guard_unconfirmed_refund_request() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
declare c vetit_payments.unconfirmed_capture_observations%rowtype; e vetit_payments.events%rowtype;
begin
 if tg_op='DELETE' then
   if old.capture_kind='unconfirmed' then raise exception 'Unconfirmed refund is immutable'; end if;
   return old;
 end if;
 if tg_op='UPDATE' and new.capture_kind is distinct from old.capture_kind then
   raise exception 'Refund capture identity is immutable';
 end if;
 if new.capture_kind<>'unconfirmed' then return new; end if;
 select * into c from vetit_payments.unconfirmed_capture_observations where account_id=new.account_id and provider_order_id=new.provider_order_id;
 if not found or c.amount_minor is distinct from new.amount_minor or new.reason<>'payment_recovery' then
   raise exception 'Full recovery refund required';
 end if;
 if tg_op='INSERT' then
   if new.state<>'reserved' or not exists(select 1 from vetit_stock.authoritative_holds h
     where h.attempt=c.hold_attempt and h.released_at is null and h.consumed_order_id is null and h.expires_at<=clock_timestamp()) then
     raise exception 'Full recovery refund requires reservation';
   end if;
 elsif new.provider is distinct from old.provider or new.environment is distinct from old.environment
   or new.account_id is distinct from old.account_id or new.provider_order_id is distinct from old.provider_order_id
   or new.request_id is distinct from old.request_id or new.amount_minor is distinct from old.amount_minor
   or new.reason is distinct from old.reason or new.reserved_at_ms is distinct from old.reserved_at_ms
   or not ((old.state='reserved' and new.state='pending') or (old.state='pending' and new.state='processed'
      and new.provider_refund_id is not distinct from old.provider_refund_id)) then
   raise exception 'Unconfirmed refund is immutable';
 end if;
 if new.state='processed' then
   select * into e from vetit_payments.events where provider=new.provider and environment=new.environment
     and account_id=new.account_id and body_digest=new.body_digest;
   if not found or e.work_state<>'assessed' or e.decision is distinct from 'refund_candidate'
     or e.kind<>'refund' or e.event_status is distinct from 'processed' or e.currency is distinct from 'INR'
     or e.payment_id is distinct from c.payment_id or e.refund_id is distinct from new.provider_refund_id
     or e.amount_minor is distinct from new.amount_minor or new.provider_refunded_minor is distinct from c.amount_minor then
     raise exception 'Full recovery refund evidence unavailable';
   end if;
 end if;
 return new;
end $$;
create trigger guard_unconfirmed_refund_request before insert or update or delete on vetit_payments.refund_requests
 for each row execute function vetit_payments.guard_unconfirmed_refund_request();

-- A receipt cannot be minted for another hold or pending/non-recovery
-- refund even by trusted scratch code invoking the table directly.
create function vetit_payments.guard_recovery_resolution_receipt() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
declare f vetit_payments.refund_requests%rowtype; hold_id uuid; payment text; e vetit_payments.events%rowtype;
begin
 select * into f from vetit_payments.refund_requests where provider=new.provider and environment=new.environment
   and account_id=new.account_id and request_id=new.request_id;
 if not found or f.capture_kind is distinct from new.capture_kind or f.provider_order_id is distinct from new.provider_order_id
   or f.state<>'processed' or f.reason<>'payment_recovery' or f.amount_minor is distinct from new.amount_minor
   or f.provider_refunded_minor is distinct from new.amount_minor then raise exception 'Recovery receipt unavailable'; end if;
 if new.capture_kind='bound' then
   select m.hold_attempt,c.payment_id into hold_id,payment
     from vetit_payments.recovery_captures m join vetit_payments.capture_evidence c using(provider,environment,account_id,provider_order_id)
     where m.provider=new.provider and m.environment=new.environment and m.account_id=new.account_id
       and m.provider_order_id=new.provider_order_id and c.amount_minor=new.amount_minor;
 else
   select u.hold_attempt,u.payment_id into hold_id,payment
     from vetit_payments.unconfirmed_capture_observations u
     where u.provider=new.provider and u.environment=new.environment and u.account_id=new.account_id
       and u.provider_order_id=new.provider_order_id and u.amount_minor=new.amount_minor;
 end if;
 if not found or hold_id is distinct from new.hold_attempt or new.release_xid is distinct from pg_current_xact_id()
   or not exists(select 1 from vetit_stock.authoritative_holds h where h.attempt=hold_id
     and h.released_at is null and h.consumed_order_id is null and h.expires_at<=clock_timestamp()) then
   raise exception 'Recovery receipt unavailable';
 end if;
 select * into e from vetit_payments.events where provider=new.provider and environment=new.environment
   and account_id=new.account_id and body_digest=f.body_digest;
 if not found or e.work_state<>'assessed' or e.decision is distinct from 'refund_candidate'
   or e.kind<>'refund' or e.event_status is distinct from 'processed' or e.currency is distinct from 'INR'
   or e.payment_id is distinct from payment or e.refund_id is distinct from f.provider_refund_id
   or e.amount_minor is distinct from new.amount_minor then raise exception 'Recovery receipt unavailable'; end if;
 new.resolved_at:=clock_timestamp();
 return new;
end $$;
create trigger guard_recovery_resolution_receipt before insert on vetit_payments.recovery_resolutions
 for each row execute function vetit_payments.guard_recovery_resolution_receipt();

-- Only the transaction that inserts the exact resolution may release this
-- hold. Historical receipts cannot act as an unlock token for later updates.
create or replace function vetit_payments.guard_payment_protected_hold() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if exists(select 1 from vetit_payments.checkout_intents i where i.hold_attempt=old.attempt) then
   if tg_op='DELETE' then raise exception 'Payment recovery required'; end if;
   if new.attempt is distinct from old.attempt or new.buyer is distinct from old.buyer
      or new.accepted_quote is distinct from old.accepted_quote or new.expires_at is distinct from old.expires_at then
      raise exception 'Payment recovery required';
   end if;
   if new.released_at is distinct from old.released_at and not (
       old.released_at is null and new.released_at is not null
       and old.consumed_order_id is null and new.consumed_order_id is null
       and exists(select 1 from vetit_payments.recovery_resolutions r
        where r.hold_attempt=old.attempt and r.release_xid=pg_current_xact_id())) then
     raise exception 'Payment recovery required';
   end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;

-- Trusted server supplies the independently verified existing payment/refund
-- identities and full amount. Recheck committed approval, capture, processed
-- event and immutable protected hold using capture -> refund -> hold -> stock
-- lock order. No pending/partial/unmatched refund may release inventory.
create function vetit_payments.resolve_refunded_hold(p_account text,p_request uuid,p_order text,p_payment text,p_refund text,p_amount bigint)
returns text language plpgsql security invoker set search_path=pg_catalog as $$
declare c vetit_payments.capture_evidence%rowtype; b vetit_payments.checkout_bindings%rowtype;
 f vetit_payments.refund_requests%rowtype; e vetit_payments.events%rowtype;
 m vetit_payments.recovery_captures%rowtype; h vetit_stock.authoritative_holds%rowtype;
 u vetit_payments.unconfirmed_capture_observations%rowtype; target_kind text; target_hold uuid; target_buyer uuid; target_payment text; target_amount bigint;
 receipt vetit_payments.recovery_resolutions%rowtype; line record; inventory record; qty integer; outstanding numeric;
begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' then
   raise exception 'Disposable loopback payment database required';
 end if;
 -- Read the discriminator without a lock only to choose the capture row.
 -- Recheck the exact request after acquiring the capture lock.
 select capture_kind into target_kind from vetit_payments.refund_requests where provider='razorpay' and environment='test'
   and account_id=p_account and request_id=p_request;
 if not found then return 'refund_not_eligible'; end if;
 if target_kind='bound' then
   select * into c from vetit_payments.capture_evidence where provider='razorpay' and environment='test'
     and account_id=p_account and provider_order_id=p_order for update;
   if not found then return 'capture_not_eligible'; end if;
   target_payment:=c.payment_id; target_amount:=c.amount_minor;
 elsif target_kind='unconfirmed' then
   select * into u from vetit_payments.unconfirmed_capture_observations where provider='razorpay' and environment='test'
     and account_id=p_account and provider_order_id=p_order for update;
   if not found then return 'capture_not_eligible'; end if;
   target_payment:=u.payment_id; target_amount:=u.amount_minor;
 else return 'capture_not_eligible';
 end if;
 if target_payment is distinct from p_payment or target_amount is distinct from p_amount then return 'capture_not_eligible'; end if;
 select * into f from vetit_payments.refund_requests where provider='razorpay' and environment='test'
   and account_id=p_account and request_id=p_request for update;
 if not found or f.capture_kind is distinct from target_kind or f.provider_order_id is distinct from p_order or f.provider_refund_id is distinct from p_refund
   or f.reason<>'payment_recovery' or f.state<>'processed' or f.amount_minor is distinct from p_amount
   or f.provider_refunded_minor is distinct from p_amount then return 'refund_not_eligible'; end if;
 if (select count(*) from vetit_payments.refund_requests r where r.provider='razorpay' and r.environment='test'
   and r.account_id=p_account and r.provider_order_id=p_order)<>1 then return 'refund_not_eligible'; end if;
 select * into e from vetit_payments.events where provider='razorpay' and environment='test'
   and account_id=p_account and body_digest=f.body_digest;
 if not found or e.work_state<>'assessed' or e.decision is distinct from 'refund_candidate'
    or e.kind<>'refund' or e.event_status is distinct from 'processed' or e.currency is distinct from 'INR'
    or e.payment_id is distinct from p_payment or e.refund_id is distinct from p_refund
    or e.amount_minor is distinct from p_amount then return 'refund_not_eligible'; end if;
 if target_kind='bound' then
   select * into b from vetit_payments.checkout_bindings where provider='razorpay' and environment='test'
     and account_id=p_account and provider_order_id=p_order;
   if not found or b.total_minor is distinct from p_amount then return 'binding_not_eligible'; end if;
   select * into m from vetit_payments.recovery_captures where provider='razorpay' and environment='test'
     and account_id=p_account and provider_order_id=p_order;
   if not found or m.hold_attempt::text is distinct from b.hold_attempt then return 'binding_not_eligible'; end if;
   target_hold:=m.hold_attempt; target_buyer:=b.buyer_id::uuid;
 else
   select i.buyer_id into target_buyer from vetit_payments.checkout_intents i
     join vetit_payments.unconfirmed_order_observations o using(hold_attempt)
     join vetit_payments.expired_hold_reviews r using(hold_attempt)
     where i.hold_attempt=u.hold_attempt and i.account_id=p_account and i.total_minor=p_amount
       and o.account_id=i.account_id and o.receipt=i.receipt and o.amount_minor=i.total_minor
       and o.provider_order_id=p_order and r.reason='provider_order_unconfirmed';
   if not found or exists(select 1 from vetit_payments.checkout_bindings cb
     where cb.hold_attempt=u.hold_attempt::text or (cb.account_id=p_account and cb.provider_order_id=p_order)) then
     return 'binding_not_eligible';
   end if;
   target_hold:=u.hold_attempt;
 end if;
 select * into h from vetit_stock.authoritative_holds where attempt=target_hold and buyer=target_buyer for update;
 if not found or h.consumed_order_id is not null or h.expires_at>clock_timestamp()
   or exists(select 1 from vetit_payments.order_receipts o where o.hold_attempt=h.attempt or (o.provider='razorpay' and o.environment='test'
     and o.account_id=p_account and o.provider_order_id=p_order)) then return 'hold_not_eligible'; end if;
 select * into receipt from vetit_payments.recovery_resolutions where hold_attempt=h.attempt;
 if found then
   if receipt.account_id=p_account and receipt.capture_kind=target_kind and receipt.provider_order_id=p_order and receipt.request_id=p_request
     and receipt.amount_minor=p_amount and h.released_at is not null then return 'already_released'; end if;
   return 'hold_not_eligible';
 end if;
 if h.released_at is not null then return 'hold_not_eligible'; end if;
 -- Validate and lock every exact original stock row in deterministic order.
 -- A reserved-count drift below the outstanding authoritative obligations is
 -- ambiguous: preserve other holds and reject instead of borrowing their stock.
 for line in select key,value from jsonb_each(h.accepted_quote) order by key::uuid loop
   qty:=(line.value->>'qty')::integer;
   select i.id,i.quantity_reserved,i.quantity_on_hand into inventory from public.inventory_levels i
     where i.id=line.key::uuid and i.business_id=(line.value->>'seller')::uuid
       and i.product_variant_id=(line.value->>'variant')::uuid and i.stock_location is null for update;
   if not found or qty<1 or inventory.quantity_reserved<qty or inventory.quantity_on_hand<inventory.quantity_reserved then
     return 'stock_not_eligible';
   end if;
   select coalesce(sum(((other.accepted_quote -> (line.key)) ->> 'qty')::numeric),0) into outstanding
     from vetit_stock.authoritative_holds other
     where other.released_at is null and other.consumed_order_id is null and other.accepted_quote ? (line.key);
   if outstanding<qty or inventory.quantity_reserved<outstanding then return 'stock_not_eligible'; end if;
 end loop;
 insert into vetit_payments.recovery_resolutions(hold_attempt,provider,environment,account_id,provider_order_id,request_id,amount_minor,release_xid,capture_kind)
   values(h.attempt,'razorpay','test',p_account,p_order,p_request,p_amount,pg_current_xact_id(),target_kind);
 perform vetit_stock.release_authoritative(h.attempt,h.buyer);
 if not exists(select 1 from vetit_stock.authoritative_holds hold
   where hold.attempt=h.attempt and hold.released_at is not null and hold.consumed_order_id is null) then
   raise exception 'Recovery release not confirmed';
 end if;
 return 'released';
end $$;
revoke execute on function vetit_payments.immutable_recovery_resolution(),vetit_payments.guard_payment_protected_hold(),
 vetit_payments.resolve_refunded_hold(text,uuid,text,text,text,bigint),vetit_payments.guard_unconfirmed_refund_request(),vetit_payments.guard_recovery_resolution_receipt() from public;
commit;
