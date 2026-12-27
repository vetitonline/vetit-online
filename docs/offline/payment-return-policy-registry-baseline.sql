-- Compatibility columns and local JWT shim for the actual policy registry.
-- Only the fresh, combined, loopback payment rehearsal may use this fixture.
begin;
do $guard$ begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
   or to_regclass('vetit_stock.reviewed_checkouts') is null or to_regclass('vetit_payments.checkout_bindings') is null
 then raise exception 'Disposable combined payment database required'; end if;
end $guard$;
create table vetit_stock.return_policy_registry_fixture (marker boolean primary key check(marker));
revoke all on vetit_stock.return_policy_registry_fixture from public,anon,authenticated;
create role service_role nologin noinherit nobypassrls;
create function auth.jwt() returns jsonb language sql stable set search_path='' as
$$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
revoke all on function auth.jwt() from public;
grant execute on function auth.jwt() to authenticated;
alter table public.categories add column slug text not null default 'pet-toys', add column parent_id uuid references public.categories(id), add column updated_at timestamptz not null default now();
alter table public.listings add column updated_at timestamptz not null default now();
alter table public.product_variants add column option_attributes jsonb not null default '{}', add column updated_at timestamptz not null default now();
alter table public.categories enable row level security;
alter table public.listings enable row level security;
alter table public.product_variants enable row level security;
alter table public.listing_markets enable row level security;
alter table public.businesses enable row level security;
alter table public.markets enable row level security;
commit;
