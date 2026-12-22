-- Disposable combined Test rehearsal ONLY. Requires the private payment inbox,
-- checkout bindings, authoritative hold and commerce baseline tables in the
-- SAME scratch database. No hosted migration, no public or client grants.
begin;
do $guard$ begin if current_database() <> 'vetit_payment_inbox_scratch' then raise exception 'Disposable payment inbox database required'; end if; end; $guard$;
create table vetit_payments.order_receipts (
 provider text not null,
 environment text not null,
 account_id text not null,
 provider_order_id text not null,
 order_id uuid not null unique references public.orders(id),
 hold_attempt uuid not null unique references vetit_stock.authoritative_holds(attempt),
 created_at_ms bigint not null check(created_at_ms>=0),
 primary key(provider,environment,account_id,provider_order_id),
 foreign key(provider,environment,account_id,provider_order_id)
  references vetit_payments.capture_evidence(provider,environment,account_id,provider_order_id)
);
revoke all on vetit_payments.order_receipts from public;
alter table vetit_payments.order_receipts enable row level security;
commit;
