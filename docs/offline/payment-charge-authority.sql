-- Fresh combined disposable PostgreSQL payment rehearsal only; not a hosted migration.
begin;
do $guard$ begin if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' or to_regclass('vetit_payments.return_policy_acceptances') is null then raise exception 'Combined disposable checkout database required'; end if; end; $guard$;
alter table vetit_stock.reviewed_checkouts add foreign key(attempt) references vetit_stock.authoritative_holds(attempt) on delete restrict;
alter table vetit_stock.reviewed_checkouts enable row level security;
revoke all on vetit_stock.reviewed_checkouts from public;
create function vetit_stock.guard_reviewed_charge() returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
declare h vetit_stock.authoritative_holds%rowtype; a public.addresses%rowtype;
begin
 if tg_op<>'INSERT' then raise exception 'Reviewed checkout charges are immutable';end if;
 select * into h from vetit_stock.authoritative_holds where attempt=new.attempt and buyer=new.buyer for update;
 if not found or h.released_at is not null or h.consumed_order_id is not null or h.expires_at<=clock_timestamp()
  or exists(select 1 from vetit_payments.return_policy_acceptances x where x.hold_attempt=new.attempt)
  or exists(select 1 from vetit_payments.checkout_intents x where x.hold_attempt=new.attempt)
 then raise exception 'Charge review requires active unpaid checkout';end if;
 select * into a from public.addresses where id=new.address_id and profile_id=new.buyer for share;
 if not found or a.country_code<>'IN' or new.address_revision is distinct from to_char(a.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') then raise exception 'Charge review address changed';end if;
 if jsonb_typeof(new.charges) is distinct from 'object' or new.charges->>'state' is distinct from 'charges_reviewed' or new.charges->>'environment' is distinct from 'test'
  or new.charges->>'marketCode' is distinct from 'IN' or new.charges->>'currency' is distinct from 'INR'
  or coalesce(new.charges->>'requestDigest','') !~ '^[a-f0-9]{64}$'
  or jsonb_typeof(new.charges->'expiresAtMs') is distinct from 'number' or (new.charges->>'expiresAtMs')::numeric<=floor(extract(epoch from clock_timestamp())*1000)
 then raise exception 'Charge review evidence unavailable';end if;
 return new;
end $$;
create trigger immutable_charge_review before insert or update or delete on vetit_stock.reviewed_checkouts for each row execute function vetit_stock.guard_reviewed_charge();
revoke all on function vetit_stock.guard_reviewed_charge() from public;
commit;
