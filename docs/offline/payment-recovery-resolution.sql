-- Combined disposable Test fixture. Apply after payment-recovery-capture.sql.
-- Never sends a refund, creates an order, restores sold units, or calls a provider.
begin;
do $guard$ begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' then
   raise exception 'Disposable loopback payment database required';
 end if;
end $guard$;
create table vetit_payments.recovery_resolutions (
 hold_attempt uuid primary key references vetit_payments.recovery_captures(hold_attempt),
 provider text not null,
 environment text not null,
 account_id text not null,
 provider_order_id text not null,
 request_id uuid not null,
 amount_minor bigint not null check(amount_minor between 1 and 9007199254740991),
 release_xid xid8 not null,
 resolved_at timestamptz not null default clock_timestamp(),
 unique(provider,environment,account_id,request_id),
 foreign key(provider,environment,account_id,provider_order_id)
   references vetit_payments.recovery_captures(provider,environment,account_id,provider_order_id),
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
 receipt vetit_payments.recovery_resolutions%rowtype; line record; inventory record; qty integer; outstanding numeric;
begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' then
   raise exception 'Disposable loopback payment database required';
 end if;
 select * into c from vetit_payments.capture_evidence where provider='razorpay' and environment='test'
   and account_id=p_account and provider_order_id=p_order for update;
 if not found or c.payment_id is distinct from p_payment or c.amount_minor is distinct from p_amount then
   return 'capture_not_eligible';
 end if;
 select * into f from vetit_payments.refund_requests where provider='razorpay' and environment='test'
   and account_id=p_account and request_id=p_request for update;
 if not found or f.provider_order_id is distinct from p_order or f.provider_refund_id is distinct from p_refund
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
 select * into b from vetit_payments.checkout_bindings where provider='razorpay' and environment='test'
   and account_id=p_account and provider_order_id=p_order;
 if not found or b.total_minor is distinct from p_amount then return 'binding_not_eligible'; end if;
 select * into m from vetit_payments.recovery_captures where provider='razorpay' and environment='test'
   and account_id=p_account and provider_order_id=p_order;
 if not found or m.hold_attempt::text is distinct from b.hold_attempt then return 'binding_not_eligible'; end if;
 select * into h from vetit_stock.authoritative_holds where attempt=m.hold_attempt and buyer=b.buyer_id::uuid for update;
 if not found or h.consumed_order_id is not null or h.expires_at>clock_timestamp()
   or exists(select 1 from vetit_payments.order_receipts o where o.provider='razorpay' and o.environment='test'
     and o.account_id=p_account and o.provider_order_id=p_order) then return 'hold_not_eligible'; end if;
 select * into receipt from vetit_payments.recovery_resolutions where hold_attempt=h.attempt;
 if found then
   if receipt.account_id=p_account and receipt.provider_order_id=p_order and receipt.request_id=p_request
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
 insert into vetit_payments.recovery_resolutions(hold_attempt,provider,environment,account_id,provider_order_id,request_id,amount_minor,release_xid)
   values(h.attempt,'razorpay','test',p_account,p_order,p_request,p_amount,pg_current_xact_id());
 perform vetit_stock.release_authoritative(h.attempt,h.buyer);
 if not exists(select 1 from vetit_stock.authoritative_holds hold
   where hold.attempt=h.attempt and hold.released_at is not null and hold.consumed_order_id is null) then
   raise exception 'Recovery release not confirmed';
 end if;
 return 'released';
end $$;
revoke execute on function vetit_payments.immutable_recovery_resolution(),vetit_payments.guard_payment_protected_hold(),
 vetit_payments.resolve_refunded_hold(text,uuid,text,text,text,bigint) from public;
commit;
