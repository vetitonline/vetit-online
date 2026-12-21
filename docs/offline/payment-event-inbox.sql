-- Disposable PostgreSQL Test rehearsal only; not a deployable migration.
-- No public API grants, payment ledger, order, stock, or settlement changes.
begin;
do $guard$ begin if current_database() <> 'vetit_payment_inbox_scratch' then raise exception 'Disposable payment inbox database required'; end if; end; $guard$;
create schema vetit_payments;
revoke all on schema vetit_payments from public;

create table vetit_payments.events (
 provider text not null check(provider='razorpay'),
 environment text not null check(environment='test'),
 account_id text not null check(length(account_id) between 5 and 100),
 body_digest text not null check(length(body_digest)=64),
 first_event_id text not null check(length(first_event_id) between 1 and 128),
 occurred_at bigint not null check(occurred_at between 1 and 9007199254740991),
 kind text not null check(kind in ('payment','refund','unsupported')),
 event_status text,
 payment_id text,
 provider_order_id text,
 refund_id text,
 amount_minor bigint,
 currency text,
 received_at_ms bigint not null check(received_at_ms>=0),
 work_state text not null default 'pending' check(work_state in ('pending','leased','assessed','exhausted')),
 attempt_count integer not null default 0 check(attempt_count between 0 and 8),
 available_at_ms bigint not null check(available_at_ms>=0),
 lease_token text,
 lease_until_ms bigint,
 decision text check(decision in ('observe_only','manual_review','capture_candidate','refund_candidate')),
 reason text check(length(reason)<=80),
 completed_at_ms bigint,
 primary key(provider,environment,account_id,body_digest),
 check(
  (kind='unsupported' and event_status is null and payment_id is null and provider_order_id is null and refund_id is null and amount_minor is null and currency is null)
  or
  (kind='payment' and event_status is not null and event_status in ('authorized','captured','failed') and payment_id is not null and provider_order_id is not null and refund_id is null and amount_minor is not null and amount_minor between 1 and 9007199254740991 and currency is not null and currency='INR')
  or
  (kind='refund' and event_status is not null and event_status in ('created','processed','failed') and payment_id is not null and provider_order_id is null and refund_id is not null and amount_minor is not null and amount_minor between 1 and 9007199254740991 and currency is not null and currency='INR')
 ),
 check((work_state='leased' and lease_token is not null and lease_until_ms is not null)
       or (work_state<>'leased' and lease_token is null and lease_until_ms is null)),
 check((work_state='assessed' and decision is not null and completed_at_ms is not null)
       or (work_state='exhausted' and decision is null and completed_at_ms is not null)
       or (work_state in ('pending','leased') and decision is null and completed_at_ms is null))
);
-- Every observed delivery ID is reserved, even when a replay uses a new ID
-- for a body already recorded. The digest is canonical; aliases cannot enqueue work.
create table vetit_payments.deliveries (
 provider text not null,
 environment text not null,
 account_id text not null,
 event_id text not null check(length(event_id) between 1 and 128),
 body_digest text not null,
 primary key(provider,environment,account_id,event_id),
 foreign key(provider,environment,account_id,body_digest)
   references vetit_payments.events(provider,environment,account_id,body_digest)
);
create index payment_events_pending_idx on vetit_payments.events(provider,environment,account_id,available_at_ms,received_at_ms,body_digest)
 where work_state='pending';
create index payment_events_expired_idx on vetit_payments.events(provider,environment,account_id,lease_until_ms,received_at_ms,body_digest)
 where work_state='leased';
create index payment_deliveries_digest_idx on vetit_payments.deliveries(provider,environment,account_id,body_digest);
revoke all on vetit_payments.events,vetit_payments.deliveries from public;
alter table vetit_payments.events enable row level security;
alter table vetit_payments.deliveries enable row level security;
commit;
