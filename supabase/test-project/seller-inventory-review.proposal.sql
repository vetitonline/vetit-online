-- Review-only Test candidate. Apply only after isolated restore, review and
-- authenticated acceptance. Existing reservation / stock RPCs are unchanged.
begin;
create or replace function public.adjust_reviewed_seller_inventory(
  p_stock_id uuid, p_business_id uuid, p_variant_id uuid, p_stock_location text,
  p_expected_on_hand integer, p_expected_reserved integer,
  p_expected_updated_at timestamptz, p_quantity_on_hand integer
) returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  actor uuid := auth.uid();
  stock public.inventory_levels%rowtype;
  delta integer;
begin
  if actor is null then raise exception 'Authentication required.' using errcode = '42501'; end if;
  if p_stock_id is null or p_business_id is null or p_variant_id is null or p_expected_updated_at is null
     or p_expected_on_hand is null or p_expected_reserved is null or p_quantity_on_hand is null
     or p_expected_on_hand not between 0 and 10000000 or p_expected_reserved not between 0 and p_expected_on_hand
     or p_quantity_on_hand not between p_expected_reserved and 10000000
     or p_quantity_on_hand = p_expected_on_hand or coalesce(length(p_stock_location),0)>100 then
    raise exception 'Stock review is invalid.' using errcode = '22023';
  end if;
  -- Match the established stock RPC's lock order before locking the row.
  perform 1 from public.product_variants v join public.listings l on l.id=v.listing_id
  where v.id=p_variant_id and v.active_status and l.business_id=p_business_id
    and l.kind='product' and l.archived_at is null for share of v,l;
  if not found then raise exception 'Product unavailable.' using errcode = '42501'; end if;
  perform 1 from public.businesses b where b.id=p_business_id and b.is_active and b.archived_at is null for share;
  if not found then raise exception 'Business unavailable.' using errcode = '42501'; end if;
  perform 1 from public.business_memberships bm where bm.business_id=p_business_id and bm.profile_id=actor
    and bm.membership_status='active' and bm.member_role in ('owner','admin','fulfillment_manager') for share;
  if not found then raise exception 'Stock access denied.' using errcode = '42501'; end if;

  select il.* into stock from public.inventory_levels il where il.id=p_stock_id
    and il.business_id=p_business_id and il.product_variant_id=p_variant_id
    and il.stock_location is not distinct from p_stock_location for update;
  if not found then raise exception 'Stock unavailable.' using errcode = '42501'; end if;
  -- Compare all three mutable inputs under the row lock, including the full
  -- PostgreSQL timestamp precision. No insert/upsert or reservation mutation.
  if stock.quantity_on_hand is distinct from p_expected_on_hand
    or stock.quantity_reserved is distinct from p_expected_reserved
    or stock.updated_at is distinct from p_expected_updated_at then
    raise exception 'Stock changed; refresh and review.' using errcode = '40001';
  end if;
  if p_quantity_on_hand < stock.quantity_reserved then
    raise exception 'Reserved stock must be preserved.' using errcode = '23514';
  end if;
  delta := p_quantity_on_hand - stock.quantity_on_hand;
  update public.inventory_levels il set quantity_on_hand=p_quantity_on_hand,
    updated_at=greatest(clock_timestamp(),stock.updated_at+interval '1 microsecond')
    where il.id=stock.id returning il.* into stock;
  insert into public.inventory_movements(inventory_level_id,product_variant_id,actor_profile_id,quantity_change,reason)
    values(stock.id,stock.product_variant_id,actor,delta,'seller_stock_adjustment');
  return jsonb_build_object('stockId',stock.id,'businessId',stock.business_id,'productVariantId',stock.product_variant_id,
    'stockLocation',stock.stock_location,'quantityOnHand',stock.quantity_on_hand,'quantityReserved',stock.quantity_reserved,'updatedAt',stock.updated_at);
end;
$function$;
revoke all on function public.adjust_reviewed_seller_inventory(uuid,uuid,uuid,text,integer,integer,timestamptz,integer) from public,anon,authenticated;
grant execute on function public.adjust_reviewed_seller_inventory(uuid,uuid,uuid,text,integer,integer,timestamptz,integer) to authenticated;
commit;
