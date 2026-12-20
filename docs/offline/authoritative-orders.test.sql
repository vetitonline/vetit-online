-- psql only, on a NEW disposable database named vetit_stock_scratch.
-- This file creates synthetic tables and data, not a hosted migration.
\set ON_ERROR_STOP on
do $$ begin
  if current_database()<>'vetit_stock_scratch' then
    raise exception 'Disposable Vetit stock database required';
  end if;
end $$;
create schema vetit_stock;
\ir authoritative-reservations.test.sql

-- Minimal projection of the canonical Test baseline commerce columns.
create table public.profiles(id uuid primary key);
create table public.orders(
  id uuid primary key default gen_random_uuid(),
  customer_profile_id uuid not null references public.profiles,
  market_code text not null check(market_code='IN'),
  order_status text not null check(order_status='pending'),
  currency_code text not null check(currency_code='INR'),
  subtotal_minor bigint not null check(subtotal_minor>0),
  delivery_minor bigint not null check(delivery_minor=0),
  tax_minor bigint not null check(tax_minor=0),
  total_minor bigint not null check(total_minor=subtotal_minor+delivery_minor+tax_minor),
  delivery_address_snapshot jsonb check(delivery_address_snapshot is null),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.order_items(
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders,
  listing_id uuid not null references public.listings,
  business_id uuid not null references public.businesses,
  product_variant_id uuid not null references public.product_variants,
  title_snapshot text not null,seller_sku_snapshot text not null,
  quantity integer not null check(quantity between 1 and 99),
  unit_price_minor bigint not null check(unit_price_minor>0),
  currency_code text not null check(currency_code='INR'),
  created_at timestamptz not null default now()
);
create table public.inventory_movements(
  id uuid primary key default gen_random_uuid(),
  inventory_level_id uuid not null references public.inventory_levels,
  product_variant_id uuid not null references public.product_variants,
  actor_profile_id uuid not null references public.profiles,
  related_order_item_id uuid not null references public.order_items,
  quantity_change integer not null check(quantity_change<0),reason text not null
);
\ir authoritative-orders.sql

do $$
declare
  buyer uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); seller_id uuid:=gen_random_uuid();
  listing_id uuid:=gen_random_uuid(); small uuid:=gen_random_uuid(); large uuid:=gen_random_uuid();
  small_stock uuid:='03000000-0000-4000-8000-000000000003';
  large_stock uuid:='04000000-0000-4000-8000-000000000004';
  attempt_id uuid:=gen_random_uuid(); cancelled_id uuid:=gen_random_uuid(); expired_id uuid:=gen_random_uuid();
  created_order uuid;
  quote jsonb:=jsonb_build_object(
    small_stock,jsonb_build_object('listing',listing_id,'seller',seller_id,'variant',small,'qty',2,'unitPaise',800),
    large_stock,jsonb_build_object('listing',listing_id,'seller',seller_id,'variant',large,'qty',1,'unitPaise',1400));
begin
  insert into public.profiles values(buyer),(other);
  insert into public.businesses values(seller_id,true,null,'verified');
  insert into public.listings values(listing_id,seller_id,'Synthetic feed','product','published',null);
  insert into public.listing_markets values(listing_id,'IN','available','approved');
  insert into public.product_variants values(small,listing_id,true,'SMALL'),(large,listing_id,true,'LARGE');
  insert into public.inventory_levels values(small_stock,small,seller_id,null,5,0),(large_stock,large,seller_id,null,3,0);
  insert into public.listing_prices values(listing_id,small,'IN','INR','active',now(),null,800),
    (listing_id,large,'IN','INR','active',now(),null,1400);

  perform vetit_stock.reserve_authoritative(attempt_id,buyer,quote);
  begin
    perform vetit_stock.confirm_authoritative(attempt_id,other);
    raise exception 'Wrong buyer confirmed';
  exception when raise_exception then if sqlerrm<>'Attempt unavailable' then raise; end if; end;

  update public.listing_prices set amount_minor=1401 where product_variant_id=large;
  begin
    perform vetit_stock.confirm_authoritative(attempt_id,buyer);
    raise exception 'Stale price accepted';
  exception when raise_exception then if sqlerrm<>'Refresh quote and inventory' then raise; end if; end;
  update public.listing_prices set amount_minor=1400 where product_variant_id=large;

  update public.categories set moderation_status='archived';
  begin
    perform vetit_stock.confirm_authoritative(attempt_id,buyer);
    raise exception 'Archived category accepted';
  exception when raise_exception then if sqlerrm<>'Refresh quote and inventory' then raise; end if; end;
  update public.categories set moderation_status='active';

  -- A failure on the second item must roll back the first item's stock,
  -- header, movement and snapshot, not merely prevent the second item.
  alter table public.order_items add constraint synthetic_item_failure check(unit_price_minor<>1400);
  begin
    perform vetit_stock.confirm_authoritative(attempt_id,buyer);
    raise exception 'Forced item failure did not roll back';
  exception when check_violation then
    if sqlerrm not like '%synthetic_item_failure%' then raise; end if;
  end;
  alter table public.order_items drop constraint synthetic_item_failure;
  if exists(select from public.orders) or exists(select from public.order_items)
     or exists(select from public.inventory_movements)
     or (select quantity_on_hand from public.inventory_levels where id=small_stock)<>5
     or (select quantity_reserved from public.inventory_levels where id=small_stock)<>2
     or (select quantity_on_hand from public.inventory_levels where id=large_stock)<>3
     or (select quantity_reserved from public.inventory_levels where id=large_stock)<>1
     or (select consumed_order_id from vetit_stock.authoritative_holds where attempt=attempt_id) is not null
  then raise exception 'Partial order persisted'; end if;

  created_order:=vetit_stock.confirm_authoritative(attempt_id,buyer);
  if vetit_stock.confirm_authoritative(attempt_id,buyer)<>created_order
     or (select count(*) from public.orders)<>1
     or (select count(*) from public.order_items where order_id=created_order)<>2
     or (select count(*) from public.inventory_movements)<>2
     or not exists(select from public.orders where id=created_order and customer_profile_id=buyer
       and subtotal_minor=3000 and total_minor=3000 and order_status='pending' and currency_code='INR')
     or not exists(select from public.order_items where order_id=created_order and product_variant_id=small
       and business_id=seller_id and title_snapshot='Synthetic feed' and seller_sku_snapshot='SMALL'
       and quantity=2 and unit_price_minor=800)
     or not exists(select from public.order_items where order_id=created_order and product_variant_id=large
       and business_id=seller_id and seller_sku_snapshot='LARGE' and quantity=1 and unit_price_minor=1400)
     or not exists(select from public.inventory_movements im join public.order_items oi on oi.id=im.related_order_item_id
       where oi.order_id=created_order and im.inventory_level_id=small_stock and im.actor_profile_id=buyer and im.quantity_change=-2)
     or (select quantity_on_hand from public.inventory_levels where id=small_stock)<>3
     or (select quantity_on_hand from public.inventory_levels where id=large_stock)<>2
     or exists(select from public.inventory_levels where id in(small_stock,large_stock) and quantity_reserved<>0)
  then raise exception 'Incorrect stock or order snapshot'; end if;

  -- Retries never charge new prices or restore stock after consumption.
  update public.listing_prices set amount_minor=2000 where product_variant_id=large;
  if vetit_stock.confirm_authoritative(attempt_id,buyer)<>created_order then raise exception 'Retry duplicated order'; end if;
  begin
    perform vetit_stock.release_authoritative(attempt_id,buyer);
    raise exception 'Consumed order released';
  exception when raise_exception then if sqlerrm<>'Attempt already consumed' then raise; end if; end;
  update public.listing_prices set amount_minor=1400 where product_variant_id=large;

  perform vetit_stock.reserve_authoritative(cancelled_id,buyer,quote);
  perform vetit_stock.release_authoritative(cancelled_id,buyer);
  begin
    perform vetit_stock.confirm_authoritative(cancelled_id,buyer);
    raise exception 'Cancelled hold confirmed';
  exception when raise_exception then if sqlerrm<>'Hold unavailable' then raise; end if; end;
  perform vetit_stock.reserve_authoritative(expired_id,buyer,quote);
  update vetit_stock.authoritative_holds set expires_at=clock_timestamp()-interval '1 second' where attempt=expired_id;
  begin
    perform vetit_stock.confirm_authoritative(expired_id,buyer);
    raise exception 'Expired hold confirmed';
  exception when raise_exception then if sqlerrm<>'Hold unavailable' then raise; end if; end;
  if vetit_stock.release_expired_authoritative()<>1 or vetit_stock.release_expired_authoritative()<>0
     or exists(select from public.inventory_levels where id in(small_stock,large_stock) and quantity_reserved<>0)
     or (select count(*) from public.orders)<>1 then raise exception 'Expiry corrupted order or stock'; end if;
end $$;
