-- Synthetic identity and schema subset. No hosted data.
begin;
do $guard$ begin if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' then raise exception 'Disposable loopback database required'; end if; end $guard$;
create role anon nologin noinherit nobypassrls;
create role authenticated nologin noinherit nobypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable set search_path='' as
$$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
revoke all on function auth.uid() from public;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
create table public.businesses(id uuid primary key,is_active boolean,archived_at timestamptz,verification_status text);
create table public.business_memberships(business_id uuid references public.businesses,profile_id uuid,member_role text,membership_status text,primary key(business_id,profile_id));
create table public.orders(id uuid primary key,customer_profile_id uuid,order_status text,market_code char(2),currency_code char(3),delivery_address_snapshot jsonb);
create table public.fulfilments(id uuid primary key,order_id uuid references public.orders,business_id uuid references public.businesses,status text);
create table public.order_items(id uuid primary key,order_id uuid references public.orders,business_id uuid references public.businesses,quantity integer);
create table public.fulfilment_items(id uuid primary key,fulfilment_id uuid references public.fulfilments,order_item_id uuid references public.order_items,quantity_shipped integer);
alter table public.businesses enable row level security;
alter table public.business_memberships enable row level security;
alter table public.orders enable row level security;
alter table public.fulfilments enable row level security;
alter table public.order_items enable row level security;
alter table public.fulfilment_items enable row level security;
grant select on public.orders to authenticated;
create policy customer_own_orders on public.orders for select to authenticated using(customer_profile_id=auth.uid());
commit;
