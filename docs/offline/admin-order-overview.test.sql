-- Synthetic role rehearsal in a disposable PostgreSQL database only.
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select nullif(current_setting('request.jwt.claims',true),'')::jsonb
$$;
create table public.orders(id uuid primary key default gen_random_uuid(), order_status text, market_code char(2),
  currency_code char(3), total_minor bigint, created_at timestamptz, customer_profile_id uuid);
alter table public.orders enable row level security;
insert into public.orders(order_status,market_code,currency_code,total_minor,created_at,customer_profile_id)
  select 'confirmed','IN','INR',900,now(),gen_random_uuid() from generate_series(1,30);
\ir ../../supabase/test-project/development/admin-order-overview.proposal.sql

set role anon;
do $$ begin
  perform public.read_test_admin_order_overview();
  raise exception 'Anonymous read allowed';
exception when insufficient_privilege then null; end $$;
reset role;
set role authenticated;
set request.jwt.claims = '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","user_metadata":{"vetit_admin":true},"app_metadata":{"vetit_reviewer":true}}';
do $$ begin
  perform public.read_test_admin_order_overview();
  raise exception 'Non-admin read allowed';
exception when insufficient_privilege then null; end $$;
set request.jwt.claims = '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","app_metadata":{"vetit_admin":true}}';
do $$ begin
  if (select count(*) from public.read_test_admin_order_overview())<>26 then raise exception 'Overview limit failed'; end if;
  if exists(select from public.read_test_admin_order_overview() row where to_jsonb(row) ? 'customer_profile_id') then
    raise exception 'Private field exposed';
  end if;
end $$;
reset role;
