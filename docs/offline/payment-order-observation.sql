-- Fresh disposable loopback payment-commerce fixture only. A recorded provider
-- order is evidence for private review, never a binding or release authority.
begin;
do $guard$ begin
 if current_database() <> 'vetit_payment_inbox_scratch'
   or host(inet_server_addr()) is distinct from '127.0.0.1' then
   raise exception 'Disposable loopback payment database required';
 end if;
end $guard$;

create table vetit_payments.unconfirmed_order_observations (
 hold_attempt uuid primary key references vetit_payments.expired_hold_reviews(hold_attempt),
 account_id text not null check(account_id ~ '^acc_[A-Za-z0-9]{1,96}$'),
 receipt text not null check(receipt ~ '^vt_[0-9a-f]{32}$'),
 provider_order_id text not null check(provider_order_id ~ '^order_[A-Za-z0-9]{1,96}$'),
 amount_minor bigint not null check(amount_minor between 1 and 9007199254740991),
 paid_minor bigint not null check(paid_minor>=0 and paid_minor<=amount_minor),
 due_minor bigint not null check(due_minor=amount_minor-paid_minor),
 attempts bigint not null check(attempts between 0 and 9007199254740991),
 status text not null check(status in ('created','attempted','paid')),
 observed_at timestamptz not null default clock_timestamp(),
 unique(account_id,provider_order_id),
 check(status<>'created' or (attempts=0 and paid_minor=0)),
 check(status<>'attempted' or attempts>0),
 check(status<>'paid' or (attempts>0 and paid_minor=amount_minor))
);
alter table vetit_payments.unconfirmed_order_observations enable row level security;
revoke all on vetit_payments.unconfirmed_order_observations from public;

-- Independently serialize observations and any later binding/release on the
-- original hold; only the recorded unknown-order case and exact immutable
-- intent may acquire an observation. The first observation remains historic.
create function vetit_payments.guard_unconfirmed_order_observation() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
declare h vetit_stock.authoritative_holds%rowtype;
begin
 if tg_op<>'INSERT' then raise exception 'Order observation is immutable'; end if;
 select * into h from vetit_stock.authoritative_holds where attempt=new.hold_attempt for update;
 if not found then raise exception 'Order observation unavailable'; end if;
 -- Serialize the provider identity across different holds as well. Binding
 -- uses the same key after its existing hold lock. Hash collisions only
 -- serialize unrelated work; exact identity checks remain necessary.
 perform pg_advisory_xact_lock(hashtextextended('vetit_order_observation:'||new.account_id||':'||new.provider_order_id,0));
 if h.released_at is not null or h.consumed_order_id is not null or h.expires_at>clock_timestamp()
   or not exists(select 1 from vetit_payments.checkout_intents i
      join vetit_payments.expired_hold_reviews r using(hold_attempt)
      where i.hold_attempt=h.attempt and i.buyer_id=h.buyer and i.account_id=new.account_id
      and i.receipt=new.receipt and i.total_minor=new.amount_minor and r.reason='provider_order_unconfirmed')
   or exists(select 1 from vetit_payments.checkout_bindings b
      where b.hold_attempt=h.attempt::text or (b.provider='razorpay' and b.environment='test'
        and b.account_id=new.account_id and b.provider_order_id=new.provider_order_id)) then
   raise exception 'Order observation unavailable';
 end if;
 new.observed_at:=clock_timestamp();
 return new;
end $$;
create trigger unconfirmed_order_observation_guard before insert or update or delete on vetit_payments.unconfirmed_order_observations
 for each row execute function vetit_payments.guard_unconfirmed_order_observation();
-- Lock order matches ordinary checkout binding: lock the hold before
-- inspecting recovery evidence. The existing binding guard locks that same
-- row; this is a separate defense against a later binding of observed evidence.
create function vetit_payments.reject_observed_order_binding() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('vetit_order_observation:'||new.account_id||':'||new.provider_order_id,0));
 if exists(select 1 from vetit_payments.unconfirmed_order_observations o
    where o.hold_attempt::text=new.hold_attempt or (o.account_id=new.account_id and o.provider_order_id=new.provider_order_id)) then
   raise exception 'Observed provider order requires recovery';
 end if;
 return new;
end $$;
create trigger zz_reject_observed_order_binding before insert on vetit_payments.checkout_bindings
 for each row execute function vetit_payments.reject_observed_order_binding();
revoke execute on function vetit_payments.guard_unconfirmed_order_observation(),vetit_payments.reject_observed_order_binding() from public;
commit;
