-- Local Test candidate only. An authenticated server must independently
-- authorize the buyer. No grants or stock writes are installed by this file.
create function vetit_stock.resolve_inventory(p_listing uuid,p_variant uuid)
returns table(sku uuid,seller uuid,title text,unit_paise bigint,available integer)
language sql volatile security invoker set search_path=pg_catalog as $$
  select i.id,l.business_id,l.title,price.amount_minor,i.quantity_on_hand-i.quantity_reserved
  from public.listings l
  join public.businesses b on b.id=l.business_id and b.is_active and b.archived_at is null and b.verification_status='verified'
  join public.categories c on c.id=l.category_id and c.kind in ('product','both') and c.moderation_status='active'
  join public.listing_markets lm on lm.listing_id=l.id and lm.market_code='IN'
    and lm.availability_status='available' and lm.compliance_status='approved'
  join public.markets m on m.country_code=lm.market_code and m.market_status='active' and m.currency_code='INR'
  join public.product_variants v on v.listing_id=l.id and v.id=p_variant and v.active_status
  join public.inventory_levels i on i.product_variant_id=v.id and i.business_id=l.business_id and i.stock_location is null
  join lateral (
    select lp.amount_minor
    from public.listing_prices lp
    where lp.listing_id=l.id and lp.product_variant_id=v.id and lp.market_code=m.country_code
      and lp.currency_code=m.currency_code and lp.status='active' and lp.valid_from<=clock_timestamp()
      and (lp.valid_to is null or lp.valid_to>clock_timestamp())
    order by lp.valid_from desc,lp.id desc limit 1
  ) price on true
  where l.id=p_listing and l.kind='product' and l.moderation_status='published' and l.archived_at is null
    and price.amount_minor between 1 and 9007199254740991;
$$;
revoke execute on function vetit_stock.resolve_inventory(uuid,uuid) from public;
