begin;
do $guard$ begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback database required';end if;
end $guard$;
create role anon nologin noinherit nobypassrls;
create role authenticated nologin noinherit nobypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable set search_path='' as
$$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.jwt() returns jsonb language sql stable set search_path='' as
$$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
revoke all on function auth.uid(),auth.jwt() from public;
grant usage on schema auth to authenticated;
grant execute on function auth.uid(),auth.jwt() to authenticated;
create table public.orders(id uuid primary key,total_minor bigint not null);
create table public.payments(id uuid primary key,amount_minor bigint not null);
create table public.seller_payouts(id uuid primary key,amount_minor bigint not null);
revoke all on public.orders,public.payments,public.seller_payouts from public,anon,authenticated;
commit;
