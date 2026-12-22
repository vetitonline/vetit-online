-- Disposable combined Test rehearsal only, after the cancellation fixture.
begin;
do $guard$ begin if current_database() <> 'vetit_payment_inbox_scratch' then raise exception 'Disposable payment inbox database required'; end if; end; $guard$;
create table vetit_payments.return_requests (
 provider text not null,
 environment text not null,
 account_id text not null,
 provider_order_id text not null,
 request_id uuid not null,
 order_id uuid not null references public.orders(id),
 order_item_id uuid not null references public.order_items(id),
 quantity integer not null check(quantity between 1 and 99),
 refund_minor bigint not null check(refund_minor between 1 and 9007199254740991),
 approved_by uuid not null,
 state text not null check(state in ('approved','inspected','completed')),
 inspection_id uuid,
 inspected_by uuid,
 disposition text check(disposition in ('restock','no_restock')),
 policy_revision text,
 restock_movement_id uuid unique references public.inventory_movements(id),
 created_at_ms bigint not null check(created_at_ms>=0),
 inspected_at_ms bigint,
 completed_at_ms bigint,
 primary key(provider,environment,account_id,request_id),
 unique(provider,environment,account_id,inspection_id),
 foreign key(provider,environment,account_id,provider_order_id)
  references vetit_payments.order_receipts(provider,environment,account_id,provider_order_id),
 check((state='approved' and inspection_id is null and inspected_by is null and disposition is null and policy_revision is null and inspected_at_ms is null and completed_at_ms is null and restock_movement_id is null)
  or (state in ('inspected','completed') and inspection_id is not null and inspected_by is not null and disposition is not null and policy_revision is not null and inspected_at_ms is not null and inspected_at_ms>=created_at_ms
    and ((state='inspected' and completed_at_ms is null and restock_movement_id is null)
      or (state='completed' and completed_at_ms is not null and completed_at_ms>=inspected_at_ms and ((disposition='restock' and restock_movement_id is not null) or(disposition='no_restock' and restock_movement_id is null)))))));
create index return_item_idx on vetit_payments.return_requests(provider,environment,account_id,provider_order_id,order_item_id);
revoke all on vetit_payments.return_requests from public;
alter table vetit_payments.return_requests enable row level security;
commit;
