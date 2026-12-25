-- Synthetic isolated schema; never hosted.
begin;
do $guard$ begin if current_database()<>'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' then raise exception 'Disposable loopback database required'; end if; end $guard$;
create role anon nologin noinherit nobypassrls;
create role authenticated nologin noinherit nobypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable set search_path='' as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.jwt() returns jsonb language sql stable set search_path='' as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
revoke all on function auth.uid(),auth.jwt() from public;
grant usage on schema auth to authenticated;
grant execute on function auth.uid(),auth.jwt() to authenticated;
create table public.orders(id uuid primary key,customer_profile_id uuid not null,order_status text not null,market_code char(2) not null,currency_code char(3) not null,delivery_address_snapshot jsonb not null default '{}');
create table public.fulfilments(id uuid primary key,order_id uuid not null references public.orders,status text not null,shipped_at timestamptz,delivered_at timestamptz);
alter table public.orders enable row level security;
alter table public.fulfilments enable row level security;
grant select on public.orders to authenticated;
create policy order_owner_read on public.orders for select to authenticated using(customer_profile_id=auth.uid());
commit;
