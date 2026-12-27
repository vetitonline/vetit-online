-- Fresh disposable Test payment/commerce rehearsal only. Not a hosted migration.
-- Append-only reviewed-and-accepted purchase evidence; no published policy or payment mutation.
begin;
do $guard$ begin if current_database() <> 'vetit_payment_inbox_scratch' or inet_server_addr() is null or host(inet_server_addr()) <> '127.0.0.1' then raise exception 'Disposable loopback payment inbox database required'; end if; end; $guard$;
create table vetit_payments.return_policy_acceptances(
 hold_attempt uuid primary key references vetit_stock.authoritative_holds(attempt) on delete restrict,
 buyer_id uuid not null references public.profiles(id) on delete restrict,
 checkout_digest text not null check(checkout_digest ~ '^[a-f0-9]{64}$'),
 manifest_digest text not null check(manifest_digest ~ '^[a-f0-9]{64}$'),
 manifest jsonb not null check(jsonb_typeof(manifest)='object'
  and manifest->>'holdAttempt'=hold_attempt::text and manifest->>'buyerId'=buyer_id::text
  and manifest->>'checkoutDigest'=checkout_digest and manifest->>'marketCode'='IN' and manifest->>'currencyCode'='INR'
  and jsonb_typeof(manifest->'lines')='array' and jsonb_array_length(manifest->'lines') between 1 and 50),
 accepted_at_ms bigint not null check(accepted_at_ms>=0),
 unique(hold_attempt,manifest_digest)
);
create table vetit_payments.order_return_policy_links(
 order_item_id uuid primary key references public.order_items(id) on delete restrict,
 order_id uuid not null references vetit_payments.order_receipts(order_id) on delete restrict,
 hold_attempt uuid not null,
 inventory_id uuid not null references public.inventory_levels(id) on delete restrict,
 manifest_digest text not null,
 unique(hold_attempt,inventory_id),
 foreign key(hold_attempt,manifest_digest) references vetit_payments.return_policy_acceptances(hold_attempt,manifest_digest) on delete restrict
);
alter table vetit_payments.return_policy_acceptances enable row level security;
alter table vetit_payments.order_return_policy_links enable row level security;
revoke all on vetit_payments.return_policy_acceptances,vetit_payments.order_return_policy_links from public;
create function vetit_payments.guard_policy_acceptance() returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
declare h vetit_stock.authoritative_holds%rowtype;
begin
 if tg_op<>'INSERT' then raise exception 'Return policy acceptance is immutable';end if;
 select * into h from vetit_stock.authoritative_holds where attempt=new.hold_attempt and buyer=new.buyer_id for update;
 if not found or h.released_at is not null or h.consumed_order_id is not null
  or h.expires_at<=clock_timestamp() or new.accepted_at_ms>floor(extract(epoch from clock_timestamp())*1000)::bigint
  or new.accepted_at_ms>=floor(extract(epoch from h.expires_at)*1000)::bigint
  or exists(select 1 from vetit_payments.checkout_intents i where i.hold_attempt=new.hold_attempt)
  or exists(select 1 from vetit_payments.checkout_bindings b where b.hold_attempt=new.hold_attempt::text)
 then raise exception 'Return policy acceptance must precede payment intent'; end if;
 if (new.manifest->>'expiresAtMs')::bigint>floor(extract(epoch from h.expires_at)*1000)::bigint
  or new.accepted_at_ms>=(new.manifest->>'expiresAtMs')::bigint
  or jsonb_array_length(new.manifest->'lines')<>(select count(*) from jsonb_object_keys(h.accepted_quote))
  or (select count(distinct l->>'inventoryId') from jsonb_array_elements(new.manifest->'lines') l)<>jsonb_array_length(new.manifest->'lines')
  or exists(select 1 from jsonb_array_elements(new.manifest->'lines') l where
    (h.accepted_quote->(l->>'inventoryId')->>'listing') is distinct from l->>'listingId'
    or (h.accepted_quote->(l->>'inventoryId')->>'variant') is distinct from l->>'variantId'
    or (h.accepted_quote->(l->>'inventoryId')->>'seller') is distinct from l->>'sellerId'
    or (h.accepted_quote->(l->>'inventoryId')->>'qty') is distinct from l->>'quantity'
    or (h.accepted_quote->(l->>'inventoryId')->>'unitPaise') is distinct from l->>'unitMinor')
 then raise exception 'Return policy acceptance scope mismatch';end if;
 return new;
end $$;
create trigger policy_acceptance_immutable before insert or update or delete on vetit_payments.return_policy_acceptances for each row execute function vetit_payments.guard_policy_acceptance();
create function vetit_payments.guard_policy_binding() returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
declare a vetit_payments.return_policy_acceptances%rowtype;
begin
 select * into a from vetit_payments.return_policy_acceptances where hold_attempt=new.hold_attempt::uuid;
 if found then
  if new.policy_acceptance_digest is distinct from a.manifest_digest or new.buyer_id<>a.buyer_id::text or new.checkout_digest<>a.checkout_digest
   or new.bound_at_ms<a.accepted_at_ms or new.hold_expires_ms<>(a.manifest->>'expiresAtMs')::bigint or new.subtotal_minor<>(a.manifest->>'subtotalMinor')::bigint
   or new.delivery_minor is distinct from (a.manifest->>'deliveryMinor')::bigint or new.tax_minor is distinct from (a.manifest->>'taxMinor')::bigint
   or new.total_minor is distinct from (a.manifest->>'totalMinor')::bigint
  then raise exception 'Checkout binding return policy mismatch';end if;
 elsif new.policy_acceptance_digest is not null then raise exception 'Checkout binding return policy missing';end if;
 return new;
end $$;
create trigger zz_policy_binding_guard before insert on vetit_payments.checkout_bindings for each row execute function vetit_payments.guard_policy_binding();
create function vetit_payments.guard_order_policy_link() returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if tg_op<>'INSERT' then raise exception 'Purchase return policy link is immutable';end if;
 if not exists(select 1 from vetit_payments.order_receipts r
  join vetit_payments.checkout_bindings b using(provider,environment,account_id,provider_order_id)
  join vetit_payments.return_policy_acceptances a on a.hold_attempt=r.hold_attempt and a.manifest_digest=b.policy_acceptance_digest
  join public.order_items i on i.order_id=r.order_id
  join public.orders o on o.id=r.order_id and o.customer_profile_id=a.buyer_id
  cross join lateral jsonb_array_elements(a.manifest->'lines') l
  where o.market_code='IN' and o.currency_code='INR' and i.currency_code='INR' and r.order_id=new.order_id and r.hold_attempt=new.hold_attempt and a.manifest_digest=new.manifest_digest
   and a.accepted_at_ms<=r.created_at_ms and i.id=new.order_item_id and l->>'inventoryId'=new.inventory_id::text
   and l->>'listingId'=i.listing_id::text and l->>'variantId'=i.product_variant_id::text and l->>'sellerId'=i.business_id::text
   and (l->>'quantity')::int=i.quantity and (l->>'unitMinor')::bigint=i.unit_price_minor)
 then raise exception 'Purchase return policy link scope mismatch';end if;
 return new;
end $$;
create trigger order_policy_link_immutable before insert or update or delete on vetit_payments.order_return_policy_links for each row execute function vetit_payments.guard_order_policy_link();
revoke all on function vetit_payments.guard_policy_acceptance(),vetit_payments.guard_policy_binding(),vetit_payments.guard_order_policy_link() from public;
commit;
