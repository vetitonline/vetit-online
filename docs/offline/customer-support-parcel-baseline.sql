-- Synthetic minimal commerce shape for the isolated support rehearsal only.
begin;
do $guard$ begin
 if current_database()<>'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' then raise exception 'Disposable loopback database required'; end if;
end $guard$;
create table public.orders(id uuid primary key, customer_profile_id uuid not null references auth.users(id), market_code char(2) not null, order_status text not null, delivery_address_snapshot jsonb);
create table public.fulfilments(id uuid primary key, order_id uuid not null references public.orders(id), status text not null, tracking_reference text);
alter table public.orders enable row level security;
alter table public.fulfilments enable row level security;
revoke all on public.orders,public.fulfilments from public,anon,authenticated;
commit;
