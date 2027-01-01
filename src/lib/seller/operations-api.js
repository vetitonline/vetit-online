import {readSellerOperations} from './operations.js';
import {normalizeSellerOperations} from './operations-contract.js';
import {parseFulfilmentQuery,assertFulfilmentPage} from './fulfilment-queue.js';

/** Only use the authenticated, RLS-bound request client. No buyer personal data. */
export async function loadSellerOperations(supabase, userId, initialStock=false, fulfilmentQuery=null) {
 const {data:memberships,error,count} = await supabase.from('business_memberships')
  .select('business_id,member_role,profile_id,membership_status',{count:'exact'})
  .eq('profile_id',userId).eq('membership_status','active').limit(101);
 if (error || !Array.isArray(memberships) || count !== memberships.length || count > 100
     || memberships.some(row=>row.profile_id!==userId || row.membership_status!=='active')) throw Error('Membership unavailable');
 const result = await readSellerOperations(supabase,memberships,initialStock,fulfilmentQuery);
 const rows = [...result.inventory.rows,...result.fulfilments.rows];
 const ids = new Set(rows.map(row=>row.business_id));
 const variantIds = [...new Set(result.inventory.rows.map(row=>row.product_variant_id))];
 // Labels are optional: a failed lookup must not invent a zero or hide a valid stock row.
 const names = new Map(), variants = new Map();
 if (ids.size) {
  try {
   const {data,error} = await supabase.rpc('get_my_seller_businesses');
   if (!error && Array.isArray(data)) for (const row of data) if (ids.has(row.id) && typeof row.display_name==='string') names.set(row.id,row.display_name);
  } catch { /* Show the verified business ID instead. */ }
 }
 if (variantIds.length) {
  try {
   const {data,error} = await supabase.from('product_variants').select('id,seller_sku,listings!inner(business_id)')
    .in('id',variantIds).in('listings.business_id',[...ids]);
   if (!error && Array.isArray(data)) for (const row of data) {
    if (variantIds.includes(row.id) && ids.has(row.listings?.business_id) && typeof row.seller_sku==='string')
     variants.set(row.id,{business:row.listings.business_id,sku:row.seller_sku});
   }
  } catch { /* Show the verified variant ID instead. */ }
 }
 return normalizeSellerOperations({apiVersion:1,...(result.initialStock?{initialStock:result.initialStock}:{}),
  inventory:{...result.inventory,rows:result.inventory.rows.map(row=>({...row,business_name:names.get(row.business_id)??null,
   seller_sku:variants.get(row.product_variant_id)?.business===row.business_id?variants.get(row.product_variant_id).sku:null}))},
  fulfilments:{...result.fulfilments,rows:result.fulfilments.rows.map(row=>({...row,business_name:names.get(row.business_id)??null}))},
 });
}

/** Shared private API response. Expected identity is a consistency guard only;
 * access is always derived from the independently verified Auth user. */
export async function sellerOperationsResponse(request, auth, forwardActions, load=loadSellerOperations, inventoryActions=false, initialStock=false, dispatchAddress=false) {
 const json=(body,status=200)=>new Response(JSON.stringify(body),{
  status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Vary':'Authorization, Cookie','Referrer-Policy':'no-referrer'},
 });
 if(auth.state==='unavailable')return json({state:'unavailable'},503);
 if(auth.state!=='authenticated')return json({state:'unauthorized'},401);
 const expected=request.headers.get('x-vetit-expected-user');
 if(expected!==null&&expected!==auth.user.id)return json({state:'unauthorized'},401);
 let scope;try{scope=parseFulfilmentQuery(new URL(request.url).searchParams);}catch{return json({state:'invalid_request'},400);}
 if(scope&&expected!==auth.user.id)return json({state:'unauthorized'},401);
 try{const data=await load(auth.supabase,auth.user.id,initialStock,scope);assertFulfilmentPage(data.fulfilments,scope);return json({...data,forwardActions:forwardActions===true,inventoryActions:inventoryActions===true,...(dispatchAddress===true?{dispatchAddress:true}:{})});}
 catch{return json({state:'unavailable'},503);}
}
