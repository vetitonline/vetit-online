-- Disposable combined Test only. Internal routine automation capacity holds,
-- NOT return approvals, refund_requests, provider calls or funds reserved.
begin;
do $guard$ begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable payment inbox database required';end if;
end $guard$;
create table vetit_payments.routine_return_daily_limits(
 provider text not null check(provider='razorpay'),
 environment text not null check(environment='test'),
 account_id text not null check(account_id ~ '^acc_[A-Za-z0-9]{1,96}$'),
 market_day date not null,
 limit_minor bigint not null check(limit_minor between 1 and 9007199254740991),
 held_minor bigint not null default 0 check(held_minor between 0 and limit_minor),
 review_reference text not null check(review_reference ~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'),
 primary key(provider,environment,account_id,market_day)
);
create table vetit_payments.routine_return_capacity_holds(
 provider text not null,
 environment text not null,
 account_id text not null,
 market_day date not null,
 request_id uuid not null,
 provider_order_id text not null,
 order_id uuid not null references public.orders(id),
 order_item_id uuid not null references public.order_items(id),
 inspection_id uuid not null,
 quantity integer not null check(quantity between 1 and 99),
 amount_minor bigint not null check(amount_minor between 1 and 9007199254740991),
 policy_revision text not null check(policy_revision ~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'),
 held_at_ms bigint not null check(held_at_ms between 0 and 9007199254740991),
 primary key(provider,environment,account_id,request_id),
 unique(provider,environment,account_id,provider_order_id),
 unique(provider,environment,account_id,order_item_id),
 unique(provider,environment,account_id,inspection_id),
 foreign key(provider,environment,account_id,market_day)
  references vetit_payments.routine_return_daily_limits(provider,environment,account_id,market_day),
 foreign key(provider,environment,account_id,provider_order_id)
  references vetit_payments.order_receipts(provider,environment,account_id,provider_order_id),
 check(market_day=(to_timestamp(held_at_ms::double precision/1000) at time zone 'Asia/Kolkata')::date)
);
create index routine_return_capacity_daily on vetit_payments.routine_return_capacity_holds(provider,environment,account_id,market_day);
-- Atomically advance the exact account/day counter. The UPDATE obtains
-- the row lock and rechecks the bound on concurrent commits (or rejects
-- a conflicting snapshot). Failed inserts roll back the counter as well.
-- The adapter reconciles it against the immutable hold rows before use.
create function vetit_payments.guard_routine_return_capacity() returns trigger
 language plpgsql set search_path='' as $$
begin
 -- Bind stored identifiers to the same paid order and item.
 if not exists(select 1 from vetit_payments.order_receipts o join public.order_items i on i.order_id=o.order_id
  where o.provider=new.provider and o.environment=new.environment and o.account_id=new.account_id
  and o.provider_order_id=new.provider_order_id and o.order_id=new.order_id and i.id=new.order_item_id
  and i.quantity>=new.quantity and i.unit_price_minor::numeric*new.quantity=new.amount_minor
  and i.currency_code='INR') then raise exception 'Routine return capacity scope mismatch';end if;
 update vetit_payments.routine_return_daily_limits l set held_minor=l.held_minor+new.amount_minor
 where l.provider=new.provider and l.environment=new.environment and l.account_id=new.account_id
 and l.market_day=new.market_day and new.amount_minor>0 and l.held_minor<=l.limit_minor-new.amount_minor;
 if not found then raise exception 'Routine return capacity exceeded or limit missing';end if;
 return new;
end $$;
-- AFTER INSERT also avoids charging a counter when ON CONFLICT DO NOTHING
-- skips an already recorded row. A raised error still rolls back the insert.
create trigger routine_return_capacity_guard after insert on vetit_payments.routine_return_capacity_holds
 for each row execute function vetit_payments.guard_routine_return_capacity();
create function vetit_payments.immutable_routine_return_capacity() returns trigger
 language plpgsql set search_path='' as $$ begin raise exception 'Routine return capacity evidence is immutable';end $$;
create function vetit_payments.guard_routine_return_limit() returns trigger
 language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' and new.held_minor=0 then return new;end if;
 -- Only the nested hold-insert guard may advance the counter. The
 -- reviewed day, account, cap and reference are never edited in place.
 if tg_op='UPDATE' and pg_trigger_depth()=2
  and (new.provider,new.environment,new.account_id,new.market_day,new.limit_minor,new.review_reference)
      is not distinct from (old.provider,old.environment,old.account_id,old.market_day,old.limit_minor,old.review_reference)
  and new.held_minor>old.held_minor then return new;end if;
 raise exception 'Routine return capacity evidence is immutable';
end $$;
create trigger routine_return_limit_immutable before insert or update or delete on vetit_payments.routine_return_daily_limits
 for each row execute function vetit_payments.guard_routine_return_limit();
create trigger routine_return_hold_immutable before update or delete on vetit_payments.routine_return_capacity_holds
 for each row execute function vetit_payments.immutable_routine_return_capacity();
revoke all on vetit_payments.routine_return_daily_limits,vetit_payments.routine_return_capacity_holds from public,anon,authenticated,service_role;
revoke all on function vetit_payments.guard_routine_return_capacity(),vetit_payments.immutable_routine_return_capacity(),vetit_payments.guard_routine_return_limit() from public,anon,authenticated,service_role;
alter table vetit_payments.routine_return_daily_limits enable row level security;
alter table vetit_payments.routine_return_capacity_holds enable row level security;
commit;
