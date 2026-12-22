-- Combined disposable Test rehearsal only. Apply after payment-order-receipts.sql.
-- No public API, payment initiation, settlement, stock or fulfilment mutation.
begin;
do $guard$ begin if current_database() <> 'vetit_payment_inbox_scratch' then raise exception 'Disposable payment inbox database required'; end if; end; $guard$;
create table vetit_payments.refund_requests (
 provider text not null,
 environment text not null,
 account_id text not null,
 request_id uuid not null,
 provider_order_id text not null,
 amount_minor bigint not null check(amount_minor between 1 and 9007199254740991),
 reason text not null check(reason in ('customer_cancellation','return_approved','payment_recovery','price_adjustment')),
 state text not null check(state in ('reserved','pending','processed')),
 provider_refund_id text,
 body_digest text,
 reserved_at_ms bigint not null check(reserved_at_ms>=0),
 processed_at_ms bigint,
 provider_refunded_minor bigint check(provider_refunded_minor between 1 and 9007199254740991),
 primary key(provider,environment,account_id,request_id),
 unique(provider,environment,account_id,provider_refund_id),
 foreign key(provider,environment,account_id,provider_order_id)
  references vetit_payments.capture_evidence(provider,environment,account_id,provider_order_id),
 foreign key(provider,environment,account_id,body_digest)
  references vetit_payments.events(provider,environment,account_id,body_digest),
 check((state='reserved' and provider_refund_id is null and body_digest is null and processed_at_ms is null and provider_refunded_minor is null)
  or (state='pending' and provider_refund_id is not null and body_digest is null and processed_at_ms is null and provider_refunded_minor is null)
  or (state='processed' and provider_refund_id is not null and body_digest is not null and processed_at_ms is not null and processed_at_ms>=reserved_at_ms and provider_refunded_minor is not null and provider_refunded_minor>=amount_minor))
);
create index refund_request_capture_idx on vetit_payments.refund_requests(provider,environment,account_id,provider_order_id);
revoke all on vetit_payments.refund_requests from public;
alter table vetit_payments.refund_requests enable row level security;
commit;
