-- Run only in the new empty loopback CI cluster. No hosted access.
\set ON_ERROR_STOP on
do $guard$
begin
 if current_database() <> 'vetit_disposable_initial_stock_ci'
 or inet_server_addr() is distinct from '127.0.0.1'::inet
 or session_user <> 'vetit_test' or current_user <> 'vetit_test'
 or to_regclass('public.inventory_levels') is not null
 then raise exception 'Disposable initial stock test guard failed'; end if;
end $guard$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon,authenticated,service_role;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
grant usage on schema auth to anon,authenticated,service_role;
grant execute on function auth.uid(),auth.jwt() to anon,authenticated,service_role;
-- Minimum dependency shape; actual proposed RPCs below are unmodified.
create table public.profiles(id uuid primary key);
create table public.businesses(id uuid primary key,display_name text not null,is_active boolean not null,archived_at timestamptz,verification_status text not null);
create table public.business_memberships(business_id uuid references public.businesses(id),profile_id uuid references public.profiles(id), membership_status text,member_role text,primary key(business_id,profile_id));
create table public.categories(id uuid primary key,kind text,moderation_status text);
create table public.listings(id uuid primary key,business_id uuid references public.businesses(id),category_id uuid references public.categories(id),title text,kind text,moderation_status text,archived_at timestamptz);
create table public.product_variants(id uuid primary key,listing_id uuid references public.listings(id),seller_sku text,active_status boolean);
create table public.markets(country_code text primary key,market_status text,currency_code text);
create table public.listing_markets(listing_id uuid references public.listings(id),market_code text references public.markets(country_code),availability_status text,compliance_status text);
create table public.listing_prices(id uuid primary key default gen_random_uuid(),listing_id uuid,product_variant_id uuid,market_code text,currency_code text,status text,amount_minor bigint,valid_from timestamptz,valid_to timestamptz);
create table public.order_items(id uuid primary key);
-- Preserve the real baseline's quantity, reservation and nonzero movement constraints.
create table public.inventory_levels (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  product_variant_id uuid not null references public.product_variants(id) on delete restrict,
  stock_location text,
  quantity_on_hand integer not null default 0 check (quantity_on_hand >= 0),
  quantity_reserved integer not null default 0 check (quantity_reserved >= 0 and quantity_reserved <= quantity_on_hand),
  low_stock_threshold integer check (low_stock_threshold is null or low_stock_threshold >= 0),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (business_id, product_variant_id, stock_location)
);
create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  inventory_level_id uuid references public.inventory_levels(id) on delete set null,
  product_variant_id uuid not null references public.product_variants(id) on delete restrict,
  actor_profile_id uuid references public.profiles(id) on delete set null,
  related_order_item_id uuid references public.order_items(id) on delete set null,
  quantity_change integer not null check (quantity_change <> 0),
  reason text not null,
  created_at timestamptz not null default now()
);
alter table public.inventory_levels enable row level security;
alter table public.inventory_movements enable row level security;
\ir ../supabase/test-project/seller-initial-stock.proposal.sql
\ir ../supabase/test-project/buyer-stock-review.proposal.sql

insert into public.profiles values ('10000000-0000-4000-8000-000000000001'), ('10000000-0000-4000-8000-000000000002');
insert into public.businesses values
 ('20000000-0000-4000-8000-000000000001','Fixture seller',true,null,'verified'),
 ('20000000-0000-4000-8000-000000000002','Other seller',true,null,'verified');
insert into public.business_memberships values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','active','owner'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','active','owner');
insert into public.categories values ('30000000-0000-4000-8000-000000000001','product','active');
insert into public.listings values
 ('40000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','Test tray','product','published',null),
 ('40000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000001','Other fixture','product','published',null);
insert into public.product_variants values
 ('50000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','ZERO',true),
 ('50000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000001','POSITIVE',true),
 ('50000000-0000-4000-8000-000000000003','40000000-0000-4000-8000-000000000001','FAIL',true),
 ('50000000-0000-4000-8000-000000000004','40000000-0000-4000-8000-000000000002','FOREIGN',true),
 ('50000000-0000-4000-8000-000000000005','40000000-0000-4000-8000-000000000001','INACTIVE',false);
insert into public.markets values ('IN','active','INR');
insert into public.listing_markets values ('40000000-0000-4000-8000-000000000001','IN','available','approved');
insert into public.listing_prices(listing_id,product_variant_id,market_code,currency_code,status,amount_minor,valid_from)
 select listing_id,id,'IN','INR','active',84900,now()-interval '1 day' from public.product_variants where listing_id='40000000-0000-4000-8000-000000000001';

-- Client access to the private audit does not exist, including service_role.
do $$
declare r text;
begin
 foreach r in array array['anon','authenticated','service_role'] loop
  if has_schema_privilege(r,'vetit_initial_stock','USAGE') or
     has_table_privilege(r,'vetit_initial_stock.zero_initializations','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'audit grants exposed'; end if;
 end loop;
 if has_function_privilege('anon','public.initialize_seller_inventory(uuid,uuid,integer)','EXECUTE') or
    has_function_privilege('service_role','public.initialize_seller_inventory(uuid,uuid,integer)','EXECUTE') or
    not has_function_privilege('authenticated','public.initialize_seller_inventory(uuid,uuid,integer)','EXECUTE')
 then raise exception 'incorrect RPC grants'; end if;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"is_anonymous":false}',false);
do $$
declare
 b uuid:='20000000-0000-4000-8000-000000000001';
 v uuid:='50000000-0000-4000-8000-000000000001';
 p uuid:='50000000-0000-4000-8000-000000000002';
 lines jsonb:='[{"listing_id":"40000000-0000-4000-8000-000000000001","variant_id":"50000000-0000-4000-8000-000000000001","quantity":1}]';
 result jsonb;
begin
 if jsonb_array_length(public.list_seller_initial_stock_candidates())<>3 then raise exception 'candidate scope'; end if;
 if public.review_buyer_variant_availability(lines)->0->>'state' is distinct from 'unverified' then raise exception 'missing stock must be unverified'; end if;
 result:=public.initialize_seller_inventory(b,v,0);
 if result->>'quantityOnHand' is distinct from '0' or result->>'quantityReserved' is distinct from '0' or result->'stockLocation' is distinct from 'null'::jsonb then raise exception 'zero receipt mismatch'; end if;
 if public.review_buyer_variant_availability(lines)->0->>'state' is distinct from 'insufficient' then raise exception 'zero stock not distinguished'; end if;
 result:=public.initialize_seller_inventory(b,p,8);
 if result->>'quantityOnHand' is distinct from '8' then raise exception 'positive receipt mismatch'; end if;
 if jsonb_array_length(public.list_seller_initial_stock_candidates())<>1 then raise exception 'recorded variants still shown'; end if;
 begin perform public.initialize_seller_inventory(b,v,0); raise exception 'zero duplicate accepted'; exception when unique_violation then null; end;
 begin perform public.initialize_seller_inventory(b,v,3); raise exception 'zero overwritten'; exception when unique_violation then null; end;
 begin perform public.initialize_seller_inventory(b,p,0); raise exception 'positive overwritten'; exception when unique_violation then null; end;
 begin perform public.initialize_seller_inventory(b,'50000000-0000-4000-8000-000000000003',-1); raise exception 'negative accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.initialize_seller_inventory(b,'50000000-0000-4000-8000-000000000003',null); raise exception 'null accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.initialize_seller_inventory(b,'50000000-0000-4000-8000-000000000003',10000001); raise exception 'unbounded accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.initialize_seller_inventory(b,'50000000-0000-4000-8000-000000000005',0); raise exception 'inactive accepted'; exception when insufficient_privilege then null; end;
 begin perform public.initialize_seller_inventory('20000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000004',0); raise exception 'foreign accepted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"is_anonymous":true}',false);
do $$begin
 if jsonb_array_length(public.list_seller_initial_stock_candidates())<>0 then raise exception 'anonymous candidate data'; end if;
 begin perform public.initialize_seller_inventory('20000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000003',0); raise exception 'anonymous stock accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
-- Force an audit insert error; inventory creation must roll back with it.
create function vetit_initial_stock.reject_fixture_audit() returns trigger language plpgsql as $$begin raise exception 'synthetic audit failure' using errcode='23514'; end$$;
create trigger reject_fixture_audit before insert on vetit_initial_stock.zero_initializations for each row execute function vetit_initial_stock.reject_fixture_audit();
set role authenticated;
select set_config('request.jwt.claims','{"is_anonymous":false}',false);
do $$begin
 begin perform public.initialize_seller_inventory('20000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000003',0); raise exception 'audit failure ignored'; exception when check_violation then null; end;
end $$;
reset role;
do $$begin
 if (select count(*) from public.inventory_levels)<>2 or
    (select count(*) from public.inventory_movements)<>1 or
    (select count(*) from vetit_initial_stock.zero_initializations)<>1
 then raise exception 'unexpected stock or audit rows'; end if;
 if not exists(select 1 from vetit_initial_stock.zero_initializations a join public.inventory_levels i on i.id=a.stock_id and i.business_id=a.business_id and i.product_variant_id=a.product_variant_id
   where i.quantity_on_hand=0 and i.quantity_reserved=0 and i.stock_location is null and a.created_at=i.updated_at and a.actor_profile_id='10000000-0000-4000-8000-000000000001')
 then raise exception 'zero audit not bound to stock'; end if;
 if not exists(select 1 from public.inventory_movements m join public.inventory_levels i on i.id=m.inventory_level_id where m.quantity_change=8 and i.quantity_on_hand=8 and i.quantity_reserved=0)
 then raise exception 'positive movement mismatch'; end if;
end $$;
select 'PASS: zero initialization, private atomic audit, stock review, positive movement and role boundaries';
