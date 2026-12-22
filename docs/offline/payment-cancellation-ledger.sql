-- Disposable combined Test rehearsal only, after payment-refund-ledger.sql.
-- Only approved unshipped cancellations; no public endpoint or provider writes.
begin;
do $guard$ begin if current_database() <> 'vetit_payment_inbox_scratch' then raise exception 'Disposable payment inbox database required'; end if; end; $guard$;
create table vetit_payments.cancellation_requests (
 provider text not null,
 environment text not null,
 account_id text not null,
 provider_order_id text not null,
 request_id uuid not null,
 order_id uuid not null unique references public.orders(id),
 actor_id uuid not null,
 state text not null check(state in ('awaiting_refund','restored')),
 created_at_ms bigint not null check(created_at_ms>=0),
 completed_at_ms bigint,
 primary key(provider,environment,account_id,provider_order_id),
 unique(provider,environment,account_id,request_id),
 foreign key(provider,environment,account_id,provider_order_id)
  references vetit_payments.order_receipts(provider,environment,account_id,provider_order_id),
 check((state='awaiting_refund' and completed_at_ms is null) or
       (state='restored' and completed_at_ms is not null and completed_at_ms>=created_at_ms))
);
revoke all on vetit_payments.cancellation_requests from public;
alter table vetit_payments.cancellation_requests enable row level security;
commit;
