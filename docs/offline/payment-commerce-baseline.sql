-- Synthetic PostgreSQL commerce baseline for the combined payment rehearsal.
-- Never run against hosted Supabase or an existing database.
begin;
do $guard$ begin if current_database() <> 'vetit_payment_inbox_scratch' then raise exception 'Disposable payment inbox database required'; end if; end; $guard$;
create schema vetit_stock;
revoke all on schema vetit_stock from public;
create table public.profiles(id uuid primary key);
create table public.businesses(id uuid primary key,is_active boolean not null,archived_at timestamptz,verification_status text not null);
create table public.categories(id uuid primary key,kind text not null,moderation_status text not null);
create table public.listings(id uuid primary key,business_id uuid not null references public.businesses,title text not null,kind text not null,
 moderation_status text not null,archived_at timestamptz,category_id uuid not null references public.categories);
create table public.markets(country_code text primary key,currency_code text not null,market_status text not null);
create table public.listing_markets(listing_id uuid not null references public.listings,market_code text not null references public.markets,
 availability_status text not null,compliance_status text not null,primary key(listing_id,market_code));
create table public.product_variants(id uuid primary key,listing_id uuid not null references public.listings,active_status boolean not null,
 seller_sku text not null,unique(listing_id,id));
create table public.inventory_levels(id uuid primary key,business_id uuid not null references public.businesses,
 product_variant_id uuid not null references public.product_variants,stock_location text,quantity_on_hand integer not null check(quantity_on_hand>=0),
 quantity_reserved integer not null check(quantity_reserved between 0 and quantity_on_hand),updated_at timestamptz not null default now(),
 unique nulls not distinct(business_id,product_variant_id,stock_location));
create table public.listing_prices(id uuid primary key default gen_random_uuid(),listing_id uuid not null references public.listings,
 product_variant_id uuid not null references public.product_variants,market_code text not null references public.markets,currency_code text not null,
 status text not null,valid_from timestamptz not null,valid_to timestamptz,amount_minor bigint not null check(amount_minor>0));
create table public.addresses(id uuid primary key,profile_id uuid not null references public.profiles,updated_at timestamptz not null,
 recipient_name text not null,phone text,address_line1 text not null,address_line2 text,locality text,city text not null,state_region text not null,postal_code text not null,
 country_code text not null,latitude double precision,longitude double precision);
create table public.orders(id uuid primary key,customer_profile_id uuid not null references public.profiles,
 market_code text not null references public.markets,order_status text not null check(order_status in ('confirmed','processing','fulfilled','cancelled','refunded')),
 currency_code text not null,subtotal_minor bigint not null check(subtotal_minor>0),delivery_minor bigint not null check(delivery_minor>=0),
 tax_minor bigint not null check(tax_minor>=0),total_minor bigint not null check(total_minor=subtotal_minor+delivery_minor+tax_minor),
 delivery_address_snapshot jsonb not null check(jsonb_typeof(delivery_address_snapshot)='object'),
 updated_at timestamptz not null default now());
create table public.order_items(id uuid primary key,order_id uuid not null references public.orders,listing_id uuid not null references public.listings,
 business_id uuid not null references public.businesses,product_variant_id uuid not null,title_snapshot text not null,seller_sku_snapshot text not null,
 quantity integer not null check(quantity between 1 and 99),unit_price_minor bigint not null check(unit_price_minor>0),currency_code text not null,
 foreign key(listing_id,product_variant_id) references public.product_variants(listing_id,id));
create table public.inventory_movements(id uuid primary key,inventory_level_id uuid not null references public.inventory_levels,
 product_variant_id uuid not null references public.product_variants,actor_profile_id uuid not null references public.profiles,
 related_order_item_id uuid not null references public.order_items,quantity_change integer not null check(quantity_change<>0),reason text not null);
create table public.payments(id uuid primary key,order_id uuid not null references public.orders,customer_profile_id uuid not null references public.profiles,
 provider text not null,provider_payment_reference text not null,status text not null check(status in ('captured','refunded')),
 amount_minor bigint not null check(amount_minor>0),currency_code text not null,updated_at timestamptz not null default now(),unique(provider,provider_payment_reference));
create table public.fulfilments(id uuid primary key,order_id uuid not null references public.orders,business_id uuid not null references public.businesses,
 status text not null check(status in ('pending','packed','shipped','delivered','cancelled')),carrier text,tracking_reference text,shipped_at timestamptz,
 delivered_at timestamptz,updated_at timestamptz not null default now(),unique(order_id,business_id));
create table public.fulfilment_items(id uuid primary key,fulfilment_id uuid not null references public.fulfilments on delete cascade,
 order_item_id uuid not null references public.order_items,quantity_shipped integer not null check(quantity_shipped>0),unique(fulfilment_id,order_item_id));
create table public.fulfilment_events(id uuid primary key,fulfilment_id uuid not null references public.fulfilments,
 actor_profile_id uuid not null references public.profiles,previous_status text not null,new_status text not null,check(previous_status<>new_status));
-- Test-only reviewed charge snapshot. Never exposed to a browser.
create table vetit_stock.reviewed_checkouts(
 attempt uuid primary key, buyer uuid not null references public.profiles,address_id uuid not null references public.addresses,
 address_revision text not null,charges jsonb not null);
revoke all on all tables in schema vetit_stock from public;
revoke all on public.profiles,public.businesses,public.categories,public.listings,public.markets,public.listing_markets,
 public.product_variants,public.inventory_levels,public.listing_prices,public.addresses,public.orders,public.order_items,
 public.inventory_movements,public.payments,public.fulfilments,public.fulfilment_items,public.fulfilment_events from public;
commit;
