// Internal helpers for the combined disposable PostgreSQL rehearsal.
// No network access, permissions grants or production configuration.
import {finalizePayableCheckout} from '../../src/lib/commerce/payable-checkout.server.js';

export async function readReview(client,{holdAttempt,buyerId}){
 const {rows:[r]}=await client.query('select * from vetit_stock.reviewed_checkouts where attempt=$1 and buyer=$2 for update',[holdAttempt,buyerId]);
 if(!r)return null;
 const {rows:[a]}=await client.query(`select *,to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as revision
  from public.addresses where id=$1 and profile_id=$2 for share`,[r.address_id,buyerId]);
 if(!a||a.revision!==r.address_revision)return null;
 return {selection:{id:a.id,revision:a.revision},address:{id:a.id,ownerId:a.profile_id,updatedAt:a.revision,countryCode:a.country_code,
  recipientName:a.recipient_name,phone:a.phone,addressLine1:a.address_line1,addressLine2:a.address_line2,locality:a.locality,
  city:a.city,stateRegion:a.state_region,postalCode:a.postal_code,latitude:a.latitude,longitude:a.longitude},charges:r.charges};
}
export function createLockedCheckout(secret){
 return async(client,{holdAttempt,buyerId})=>{
  const {rows:[h]}=await client.query('select * from vetit_stock.authoritative_holds where attempt=$1 and buyer=$2 for update',[holdAttempt,buyerId]);
  if(!h)return null;
  const source=await readReview(client,{holdAttempt,buyerId});if(!source)return null;
  const {rows:[clock]}=await client.query('select floor(extract(epoch from clock_timestamp())*1000)::bigint as now_ms');
  return finalizePayableCheckout({environment:'test',secret,buyerId,nowMs:Number(clock.now_ms),
   hold:{attempt:h.attempt,buyer:h.buyer,acceptedQuote:h.accepted_quote,expiresAtMs:new Date(h.expires_at).getTime(),
    releasedAt:h.released_at,consumedOrderId:h.consumed_order_id},address:source.address,selection:source.selection},source.charges);
 };
}
export async function readCatalogue(client,lines){
 const sellers=[...new Set(lines.map(l=>l.sellerId))].sort(),listings=[...new Set(lines.map(l=>l.listingId))].sort();
 await client.query('select id from public.businesses where id=any($1::uuid[]) order by id for share',[sellers]);
 await client.query('select id from public.listings where id=any($1::uuid[]) order by id for share',[listings]);
 const result=[];
 for(const line of lines){
  const {rows:[variant]}=await client.query(`select v.seller_sku from public.listings l
   join public.categories c on c.id=l.category_id join public.product_variants v on v.listing_id=l.id
   join public.listing_markets lm on lm.listing_id=l.id and lm.market_code='IN'
   join public.markets m on m.country_code=lm.market_code
   where l.id=$1 and v.id=$2 for share of c,v,lm,m`,[line.listingId,line.variantId]);
  if(!variant)return [];
  // Lock price rows; parent-listing lock contract must cover insertion too.
  await client.query(`select id from public.listing_prices where listing_id=$1 and product_variant_id=$2 and market_code='IN' order by id for share`,[line.listingId,line.variantId]);
  const {rows:[s]}=await client.query('select * from vetit_stock.resolve_inventory($1,$2)',[line.listingId,line.variantId]);
  if(!s)return [];
  result.push({inventoryId:s.sku,listingId:line.listingId,variantId:line.variantId,sellerId:s.seller,unitMinor:Number(s.unit_paise),
   title:s.title,sellerSku:variant.seller_sku,eligible:true});
 }
 return result;
}
