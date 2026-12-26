-- Synthetic identity and marketplace subset; no hosted data or writes.
begin;
do $guard$ begin
 if current_database()<>'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback database required';end if;
end $guard$;
create role anon nologin noinherit nobypassrls;
create role authenticated nologin noinherit nobypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable set search_path='' as
$$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
revoke all on function auth.uid() from public;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
create table auth.users(id uuid primary key,email text);
create table public.orders(id uuid primary key,customer_profile_id uuid not null,order_status text not null,created_at timestamptz not null,delivery_address_snapshot jsonb,total_minor bigint);
create index orders_customer_created_idx on public.orders(customer_profile_id,created_at desc);
create table public.fulfilments(id uuid primary key,order_id uuid not null references public.orders,business_id uuid not null,status text not null,carrier text,tracking_reference text);
create index fulfilments_order_business_idx on public.fulfilments(order_id,business_id,status);
create table public.fulfilment_events(id uuid primary key,fulfilment_id uuid not null references public.fulfilments,actor_profile_id uuid not null,previous_status text not null,new_status text not null,created_at timestamptz not null,check(previous_status<>new_status));
create index fulfilment_events_timeline_idx on public.fulfilment_events(fulfilment_id,created_at,id);
create table public.payments(id uuid primary key,order_id uuid references public.orders,status text,provider_payment_reference text);
alter table public.orders enable row level security;
alter table public.fulfilments enable row level security;
alter table public.fulfilment_events enable row level security;
alter table public.payments enable row level security;
revoke all on public.orders,public.fulfilments,public.fulfilment_events,public.payments from public,anon,authenticated;
grant select on public.orders to authenticated;
create policy own_orders on public.orders for select to authenticated using(customer_profile_id=auth.uid());
commit;
