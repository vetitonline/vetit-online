-- Disposable database fixture for the authoritative table contract.
create table public.businesses(id uuid primary key,is_active boolean,archived_at timestamptz,verification_status text);
create table public.categories(id uuid primary key,kind text,moderation_status text);
insert into public.categories values('00000000-0000-4000-8000-000000000001','product','active');
create table public.listings(id uuid primary key,business_id uuid,title text,kind text,moderation_status text,archived_at timestamptz,
  category_id uuid not null default '00000000-0000-4000-8000-000000000001' references public.categories);
create table public.markets(country_code text,currency_code text,market_status text);
create table public.listing_markets(listing_id uuid,market_code text,availability_status text,compliance_status text);
create table public.product_variants(id uuid primary key,listing_id uuid,active_status boolean,
  seller_sku text not null default 'SYNTHETIC');
create table public.inventory_levels(id uuid primary key,product_variant_id uuid,business_id uuid,stock_location text,quantity_on_hand integer,quantity_reserved integer,
  updated_at timestamptz not null default now(),check(quantity_reserved between 0 and quantity_on_hand),
  unique nulls not distinct(business_id,product_variant_id,stock_location));
create table public.listing_prices(listing_id uuid,product_variant_id uuid,market_code text,currency_code text,status text,valid_from timestamptz,valid_to timestamptz,amount_minor bigint,
  id uuid primary key default gen_random_uuid());
\ir authoritative-inventory.sql

do $$
declare
  seller_id uuid := gen_random_uuid(); foreign_seller uuid := gen_random_uuid(); listing_id uuid := gen_random_uuid();
  small uuid := gen_random_uuid(); large uuid := gen_random_uuid(); stock_id uuid := gen_random_uuid();
  observed record;
begin
  insert into public.businesses values(seller_id,true,null,'verified');
  insert into public.listings values(listing_id,seller_id,'Feed','product','published',null);
  insert into public.markets values('IN','INR','active');
  insert into public.listing_markets values(listing_id,'IN','available','approved');
  insert into public.product_variants values(small,listing_id,true),(large,listing_id,true);
  insert into public.inventory_levels values(stock_id,small,seller_id,null,9,3),
    (gen_random_uuid(),small,foreign_seller,null,100,0),(gen_random_uuid(),large,seller_id,null,2,2),
    (gen_random_uuid(),small,seller_id,'Other warehouse',100,0);
  insert into public.listing_prices values
    (listing_id,small,'IN','INR','active',now()-interval '1 day',null,800),
    (listing_id,small,'IN','INR','active',now()+interval '1 day',null,1),
    (listing_id,large,'IN','INR','active',now()-interval '1 day',null,1400);
  select * into strict observed from vetit_stock.resolve_inventory(listing_id,small);
  if observed.sku<>stock_id or observed.seller<>seller_id or observed.available<>6 or observed.unit_paise<>800 then
    raise exception 'Wrong authoritative inventory or price';
  end if;
  select * into strict observed from vetit_stock.resolve_inventory(listing_id,large);
  if observed.available<>0 or observed.unit_paise<>1400 then raise exception 'Variant stock was merged'; end if;
  if exists(select from vetit_stock.resolve_inventory(listing_id,null)) then raise exception 'Unmapped base product accepted'; end if;
  update public.categories set moderation_status='archived';
  if exists(select from vetit_stock.resolve_inventory(listing_id,small)) then raise exception 'Inactive category accepted'; end if;
  update public.categories set moderation_status='active';
  update public.product_variants set active_status=false where id=small;
  if exists(select from vetit_stock.resolve_inventory(listing_id,small)) then raise exception 'Inactive variant accepted'; end if;
  update public.listing_markets set compliance_status='pending';
  if exists(select from vetit_stock.resolve_inventory(listing_id,large)) then raise exception 'Unapproved market accepted'; end if;
end $$;
