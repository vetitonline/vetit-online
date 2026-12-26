-- Disposable Test rehearsal only. Apply AFTER payment-event-inbox.sql.
-- Not a hosted migration. No stock consumption, paid orders or payment requests.
begin;
do $guard$ begin if current_database() <> 'vetit_payment_inbox_scratch' then raise exception 'Disposable payment inbox database required'; end if; end; $guard$;
create table vetit_payments.checkout_bindings (
 provider text not null check(provider='razorpay'),
 environment text not null check(environment='test'),
 account_id text not null,
 provider_order_id text not null,
 hold_attempt text not null unique,
 buyer_id text not null,
 checkout_digest text not null check(length(checkout_digest)=64),
 policy_acceptance_digest text check(policy_acceptance_digest is null or length(policy_acceptance_digest)=64),
 subtotal_minor bigint not null check(subtotal_minor between 1 and 9007199254740991),
 delivery_minor bigint not null check(delivery_minor between 0 and 9007199254740991),
 tax_minor bigint not null check(tax_minor between 0 and 9007199254740991),
 total_minor bigint not null check(total_minor between 1 and 9007199254740991),
 hold_expires_ms bigint not null check(hold_expires_ms>0),
 bound_at_ms bigint not null check(bound_at_ms>=0 and bound_at_ms<hold_expires_ms),
 primary key(provider,environment,account_id,provider_order_id),
 unique(provider,environment,account_id,provider_order_id,total_minor),
 check(total_minor=subtotal_minor+delivery_minor+tax_minor)
);
create table vetit_payments.capture_evidence (
 provider text not null,
 environment text not null,
 account_id text not null,
 provider_order_id text not null,
 payment_id text not null,
 body_digest text not null,
 amount_minor bigint not null,
 recorded_at_ms bigint not null check(recorded_at_ms>=0),
 primary key(provider,environment,account_id,provider_order_id),
 unique(provider,environment,account_id,payment_id),
 foreign key(provider,environment,account_id,provider_order_id,amount_minor)
   references vetit_payments.checkout_bindings(provider,environment,account_id,provider_order_id,total_minor),
 foreign key(provider,environment,account_id,body_digest)
   references vetit_payments.events(provider,environment,account_id,body_digest)
);
revoke all on vetit_payments.checkout_bindings,vetit_payments.capture_evidence from public;
alter table vetit_payments.checkout_bindings enable row level security;
alter table vetit_payments.capture_evidence enable row level security;
commit;
