-- Synthetic identity and normalized commerce subset; not a hosted migration.
begin;
do $guard$ begin if current_database() <> 'vetit_payment_inbox_scratch' then raise exception 'Disposable payment inbox database required'; end if; end; $guard$;
create role anon nologin noinherit nobypassrls;
create role authenticated nologin noinherit nobypassrls;
create schema auth;
-- Local harness only. Supabase/PostgREST verifies JWTs in the real environment.
create function auth.uid() returns uuid language sql stable set search_path='' as
$$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
revoke all on function auth.uid() from public;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
create table public.orders(id uuid primary key, customer_profile_id uuid not null,
 total_minor bigint not null check(total_minor>=0), currency_code char(3) not null,
 delivery_address_snapshot jsonb not null default '{}');
create table public.payments(id uuid primary key,order_id uuid references public.orders,
 booking_id uuid,customer_profile_id uuid not null,provider text not null,
 provider_payment_reference text,status text not null check(status in ('pending','authorized','captured','failed','refunded','cancelled')),
 amount_minor bigint not null check(amount_minor>=0),currency_code char(3) not null,
 check(order_id is not null or booking_id is not null));
create index payments_order_idx on public.payments(order_id) where order_id is not null;
alter table public.orders enable row level security;
alter table public.payments enable row level security;
revoke all on public.orders,public.payments from public,anon,authenticated;
grant select on public.orders to authenticated;
create policy orders_read_customer on public.orders for select to authenticated using(customer_profile_id=(select auth.uid()));
commit;
