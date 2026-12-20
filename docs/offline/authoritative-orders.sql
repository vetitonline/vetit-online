-- Disposable checkout candidate only. Uses the authoritative commerce table
-- contract, but creates synthetic pending orders without delivery, tax or payment.
-- Do not move this file into hosted migrations or expose it through an API.
do $$ begin
  if current_database()<>'vetit_stock_scratch' then
    raise exception 'Disposable Vetit stock database required';
  end if;
end $$;

alter table vetit_stock.authoritative_holds add foreign key(consumed_order_id)
  references public.orders(id) on delete restrict;

create function vetit_stock.confirm_authoritative(p_attempt uuid,p_buyer uuid)
returns uuid language plpgsql security invoker set search_path=pg_catalog as $$
declare
  h vetit_stock.authoritative_holds%rowtype;
  line record;
  stock record;
  sku_snapshot text;
  item_id uuid;
  created_order_id uuid;
  subtotal numeric;
  qty integer;
begin
  if current_database()<>'vetit_stock_scratch' then
    raise exception 'Disposable Vetit stock database required';
  end if;
  select * into h from vetit_stock.authoritative_holds
    where attempt=p_attempt and buyer=p_buyer for update;
  if not found then raise exception 'Attempt unavailable'; end if;
  -- The hold row serializes confirmations and releases, including retries.
  if h.consumed_order_id is not null then return h.consumed_order_id; end if;
  if h.released_at is not null or h.expires_at<=clock_timestamp() then
    raise exception 'Hold unavailable';
  end if;

  select sum((value->>'qty')::numeric*(value->>'unitPaise')::numeric)
    into subtotal from jsonb_each(h.accepted_quote);
  if subtotal is null or subtotal not between 1 and 9007199254740991 then
    raise exception 'Invalid order subtotal';
  end if;

  -- Lock catalogue owners and listings first. Reviewed catalogue mutations
  -- acquire the parent listing lock before changing variant or price rows.
  -- The hosted release must separately verify that trigger coverage is intact.
  perform b.id from public.businesses b where b.id in
    (select (value->>'seller')::uuid from jsonb_each(h.accepted_quote))
    order by b.id for share;
  perform l.id from public.listings l where l.id in
    (select (value->>'listing')::uuid from jsonb_each(h.accepted_quote))
    order by l.id for share;

  insert into public.orders(customer_profile_id,market_code,order_status,currency_code,
    subtotal_minor,delivery_minor,tax_minor,total_minor,delivery_address_snapshot)
    values(p_buyer,'IN','pending','INR',subtotal,0,0,subtotal,null) returning id into created_order_id;

  for line in select key,value from jsonb_each(h.accepted_quote) order by key::uuid loop
    qty:=(line.value->>'qty')::integer;
    -- Lock all related eligibility rows before the final authoritative read.
    select v.seller_sku into sku_snapshot
    from public.listings l
    join public.categories c on c.id=l.category_id
    join public.product_variants v on v.listing_id=l.id
    join public.listing_markets lm on lm.listing_id=l.id and lm.market_code='IN'
    join public.markets m on m.country_code=lm.market_code
    where l.id=(line.value->>'listing')::uuid and v.id=(line.value->>'variant')::uuid
    for share of c,v,lm,m;
    if not found or sku_snapshot is null then raise exception 'Refresh quote and inventory'; end if;
    select * into stock from vetit_stock.resolve_inventory(
      (line.value->>'listing')::uuid,(line.value->>'variant')::uuid);
    if not found or stock.sku is distinct from line.key::uuid
       or stock.seller is distinct from (line.value->>'seller')::uuid
       or stock.unit_paise is distinct from (line.value->>'unitPaise')::bigint then
      raise exception 'Refresh quote and inventory';
    end if;

    update public.inventory_levels as i set
      quantity_reserved=i.quantity_reserved-qty,
      quantity_on_hand=i.quantity_on_hand-qty,
      updated_at=clock_timestamp()
    where i.id=stock.sku and i.quantity_reserved>=qty and i.quantity_on_hand>=qty
      and i.business_id=stock.seller and i.product_variant_id=(line.value->>'variant')::uuid
      and i.stock_location is null;
    if not found then raise exception 'Reserved stock changed'; end if;

    insert into public.order_items(order_id,listing_id,business_id,product_variant_id,
      title_snapshot,seller_sku_snapshot,quantity,unit_price_minor,currency_code)
    values(created_order_id,(line.value->>'listing')::uuid,stock.seller,(line.value->>'variant')::uuid,
      stock.title,sku_snapshot,qty,stock.unit_paise,'INR') returning id into item_id;
    insert into public.inventory_movements(inventory_level_id,product_variant_id,
      actor_profile_id,related_order_item_id,quantity_change,reason)
    values(stock.sku,(line.value->>'variant')::uuid,p_buyer,item_id,-qty,'synthetic_test_order');
  end loop;
  if h.expires_at<=clock_timestamp() then raise exception 'Hold unavailable'; end if;
  update vetit_stock.authoritative_holds set consumed_order_id=created_order_id where attempt=p_attempt;
  return created_order_id;
end $$;
revoke execute on function vetit_stock.confirm_authoritative(uuid,uuid) from public;
