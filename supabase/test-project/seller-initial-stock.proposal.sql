-- Revised review-only Test proposal: explicit zero or positive initial quantity.
-- Not an approved or frozen migration. No existing stock row may be overwritten.
-- Preserve inventory_movements' nonzero-delta contract. An initial zero is a
-- distinct immutable initialization event, not a stock movement.

begin;
create schema vetit_initial_stock;
revoke all on schema vetit_initial_stock from public,anon,authenticated,service_role;
create table vetit_initial_stock.zero_initializations (
  stock_id uuid primary key,
  business_id uuid not null,
  product_variant_id uuid not null,
  actor_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null
);
-- Historical stock/business/variant identifiers are retained even if an
-- independently authorized retention workflow later removes a stock row.
-- No client or service-role table access; only the guarded function inserts.
alter table vetit_initial_stock.zero_initializations enable row level security;
revoke all on table vetit_initial_stock.zero_initializations from public,anon,authenticated,service_role;

create or replace function public.list_seller_initial_stock_candidates()
returns jsonb language sql stable security definer set search_path = ''
as $function$
 select coalesce(jsonb_agg(to_jsonb(candidate) order by candidate."variantId"),'[]'::jsonb)
 from (
  select b.id as "businessId",v.id as "variantId",l.title,v.seller_sku as sku,b.display_name as "businessName"
  from public.product_variants v join public.listings l on l.id=v.listing_id
  join public.businesses b on b.id=l.business_id
  where auth.uid() is not null and coalesce(auth.jwt()->>'is_anonymous','false')<>'true' and v.active_status and l.kind='product' and l.archived_at is null
   and b.is_active and b.archived_at is null
   and exists(select 1 from public.business_memberships m where m.business_id=b.id and m.profile_id=auth.uid()
    and m.membership_status='active' and m.member_role in ('owner','admin','fulfillment_manager'))
   and not exists(select 1 from public.inventory_levels i where i.business_id=b.id and i.product_variant_id=v.id and i.stock_location is null)
  order by v.id limit 26
 ) candidate;
$function$;
create or replace function public.initialize_seller_inventory(p_business_id uuid,p_variant_id uuid,p_quantity_on_hand integer)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
 actor uuid := auth.uid();
 stock public.inventory_levels%rowtype;
begin
 if actor is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then raise exception 'Authentication required.' using errcode='42501'; end if;
 if p_business_id is null or p_variant_id is null or p_quantity_on_hand is null or p_quantity_on_hand not between 0 and 10000000
 then raise exception 'Invalid initial stock.' using errcode='22023'; end if;
 perform 1 from public.product_variants v join public.listings l on l.id=v.listing_id
 where v.id=p_variant_id and v.active_status and l.business_id=p_business_id and l.kind='product' and l.archived_at is null for share of v,l;
 if not found then raise exception 'Product unavailable.' using errcode='42501'; end if;
 perform 1 from public.businesses b where b.id=p_business_id and b.is_active and b.archived_at is null for share;
 if not found then raise exception 'Business unavailable.' using errcode='42501'; end if;
 perform 1 from public.business_memberships m where m.business_id=p_business_id and m.profile_id=actor
 and m.membership_status='active' and m.member_role in ('owner','admin','fulfillment_manager') for share;
 if not found then raise exception 'Stock access denied.' using errcode='42501'; end if;
 -- Actual unique NULLS NOT DISTINCT constraint arbitrates concurrent creation.
 insert into public.inventory_levels(business_id,product_variant_id,stock_location,quantity_on_hand,quantity_reserved,updated_at)
 values(p_business_id,p_variant_id,null,p_quantity_on_hand,0,clock_timestamp())
 on conflict (business_id,product_variant_id,stock_location) do nothing returning * into stock;
 if not found then raise exception 'Stock already exists; refresh.' using errcode='23505'; end if;
 if p_quantity_on_hand=0 then
   insert into vetit_initial_stock.zero_initializations(stock_id,business_id,product_variant_id,actor_profile_id,created_at)
   values(stock.id,stock.business_id,stock.product_variant_id,actor,stock.updated_at);
 else
   insert into public.inventory_movements(inventory_level_id,product_variant_id,actor_profile_id,quantity_change,reason)
   values(stock.id,stock.product_variant_id,actor,p_quantity_on_hand,'seller_stock_initialization');
 end if;
 return jsonb_build_object('stockId',stock.id,'businessId',stock.business_id,'productVariantId',stock.product_variant_id,
 'stockLocation',stock.stock_location,'quantityOnHand',stock.quantity_on_hand,'quantityReserved',stock.quantity_reserved,'updatedAt',stock.updated_at);
end;
$function$;
revoke all on function public.list_seller_initial_stock_candidates() from public,anon,authenticated,service_role;
revoke all on function public.initialize_seller_inventory(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.list_seller_initial_stock_candidates() to authenticated;
grant execute on function public.initialize_seller_inventory(uuid,uuid,integer) to authenticated;
commit;
