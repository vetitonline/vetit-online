-- Unapplied Test-only buyer availability projection. No reservation or stock mutation.
-- Mirrors the authoritative default-location eligibility rules; no stock IDs or counts.
begin;
create or replace function public.review_buyer_variant_availability(p_lines jsonb)
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare
 result jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required.' using errcode='42501'; end if;
 if jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'Invalid stock review.' using errcode='22023'; end if;
 if jsonb_array_length(p_lines) not between 1 and 50 then raise exception 'Invalid stock review.' using errcode='22023'; end if;
 if exists(select 1 from jsonb_to_recordset(p_lines) as r(listing_id uuid,variant_id uuid,quantity integer)
     where r.listing_id is null or r.variant_id is null or r.quantity is null or r.quantity not between 1 and 99)
 or exists(select 1 from jsonb_to_recordset(p_lines) as r(listing_id uuid,variant_id uuid,quantity integer)
     group by r.listing_id,r.variant_id having count(*)>1)
 then raise exception 'Invalid stock review.' using errcode='22023'; end if;
 select jsonb_agg(jsonb_build_object('listingId',r.listing_id,'variantId',r.variant_id,'quantity',r.quantity,
   'state',case when s.id is null then 'unverified' when s.available>=r.quantity then 'available' else 'insufficient' end)
   order by r.listing_id,r.variant_id) into result
 from jsonb_to_recordset(p_lines) as r(listing_id uuid,variant_id uuid,quantity integer)
 left join lateral (
  select i.id,i.quantity_on_hand-i.quantity_reserved as available
  from public.listings l
  join public.businesses b on b.id=l.business_id and b.is_active and b.archived_at is null and b.verification_status='verified'
  join public.categories c on c.id=l.category_id and c.kind in ('product','both') and c.moderation_status='active'
  join public.listing_markets lm on lm.listing_id=l.id and lm.market_code='IN' and lm.availability_status='available' and lm.compliance_status='approved'
  join public.markets m on m.country_code=lm.market_code and m.market_status='active' and m.currency_code='INR'
  join public.product_variants v on v.listing_id=l.id and v.id=r.variant_id and v.active_status
  join public.inventory_levels i on i.product_variant_id=v.id and i.business_id=l.business_id and i.stock_location is null
  join lateral (
    select lp.amount_minor from public.listing_prices lp where lp.listing_id=l.id and lp.product_variant_id=v.id
     and lp.market_code=m.country_code and lp.currency_code=m.currency_code and lp.status='active'
     and lp.valid_from<=statement_timestamp() and (lp.valid_to is null or lp.valid_to>statement_timestamp())
    order by lp.valid_from desc,lp.id desc limit 1
  ) price on true
  where l.id=r.listing_id and l.kind='product' and l.moderation_status='published' and l.archived_at is null
   and price.amount_minor between 1 and 9007199254740991
 ) s on true;
 return result;
end;
$function$;
revoke all on function public.review_buyer_variant_availability(jsonb) from public,anon,authenticated;
grant execute on function public.review_buyer_variant_availability(jsonb) to authenticated;
commit;
