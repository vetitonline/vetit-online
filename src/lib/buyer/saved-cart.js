import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {normalizeSelectionLines,selectionKey} from '../commerce/selection-quote.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const revision=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v));
export const allowSavedCartWrites=(url,flag)=>url===TEST_SUPABASE_ORIGIN&&flag==='true';
export class SavedCartError extends Error{constructor(status=503){super('Saved cart is unavailable.');this.status=status;}}
const fail=(status=503)=>{throw new SavedCartError(status);};
export function normalizeSavedCart(body){
 if(body?.apiVersion!==1||body.state!=='available'||!Array.isArray(body.items)||body.items.length>100||!(body.cart===null||uuid(body.cart?.id)&&body.cart.market_code==='IN'&&body.cart.currency_code==='INR'&&body.cart.status==='active')||(!body.cart&&body.items.length))fail();
 const ids=new Set(),keys=new Set();
 const items=body.items.map(row=>{
  if(!uuid(row?.id)||!uuid(row.listing_id)||!(row.product_variant_id===null||uuid(row.product_variant_id))||!Number.isSafeInteger(row.quantity)||row.quantity<1||row.quantity>999||!revision(row.updated_at)||ids.has(row.id))fail();
  const key=selectionKey(row.listing_id,row.product_variant_id);if(keys.has(key))fail();
  ids.add(row.id);keys.add(key);
  return {id:row.id,listingId:row.listing_id,variantId:row.product_variant_id,quantity:row.quantity,updatedAt:row.updated_at,
   title:typeof row.title==='string'&&row.title.length<=1000?row.title:null,variantLabel:typeof row.variantLabel==='string'&&row.variantLabel.length<=1000?row.variantLabel:null};
 });
 return {cartId:body.cart?.id??null,items,writeEnabled:body.writeEnabled===true};
}
export function cartQuoteLines(items){return normalizeSelectionLines({lines:items.map(({listingId,variantId,quantity})=>({listingId,variantId,quantity}))});}
export function normalizeSavedCartCommand(input){
 if(!uuid(input?.expectedUserId)||input.confirmed!==true||!['add','quantity','remove'].includes(input.action))fail(400);
 if(input.action==='add'){
  let line;try{[line]=normalizeSelectionLines({lines:[input]});}catch{fail(400);}
  return {action:'add',expectedUserId:input.expectedUserId,confirmed:true,listingId:line.listingId,variantId:line.variantId??null,quantity:line.quantity};
 }
 if(!uuid(input.itemId)||!uuid(input.cartId)||!revision(input.expectedUpdatedAt)||input.action==='quantity'&&(!Number.isSafeInteger(input.quantity)||input.quantity<1||input.quantity>99))fail(400);
 return {action:input.action,expectedUserId:input.expectedUserId,confirmed:true,cartId:input.cartId,itemId:input.itemId,expectedUpdatedAt:input.expectedUpdatedAt,...(input.action==='quantity'?{quantity:input.quantity}:{})};
}
/** Request-scoped RLS client. Updates/deletes compare the exact observed revision.
 * Add-only inserts rely on the existing unique cart/variant indexes and never upsert. */
export async function mutateSavedCart({client,actor,input,enabled,verifySelection,now=Date.now()}){
 if(!enabled)fail();
 const command=normalizeSavedCartCommand(input);if(command.expectedUserId!==actor)fail(409);
 const find=()=>client.from('carts').select('id').eq('profile_id',actor).eq('market_code','IN').eq('currency_code','INR').eq('status','active').maybeSingle();
 let current=await find();if(current.error)fail();
 if(command.action==='add'){
  await verifySelection(command);
  if(!current.data){
   const created=await client.from('carts').insert({profile_id:actor,market_code:'IN',currency_code:'INR',status:'active'}).select('id').maybeSingle();
   if(created.error&&created.error.code!=='23505')fail();
   current=await find();if(current.error||!current.data)fail();
  }
  const cartId=current.data.id;
  // Explicit add only; a matching item is never replaced. The unique index
  // also closes the concurrent-insert race once the prerequisite SQL is applied.
  let existing=client.from('cart_items').select('id').eq('cart_id',cartId).eq('listing_id',command.listingId);
  existing=command.variantId?existing.eq('product_variant_id',command.variantId):existing.is('product_variant_id',null);
  const match=await existing.maybeSingle();if(match.error)fail();if(match.data)fail(409);
  const result=await client.from('cart_items').insert({cart_id:cartId,listing_id:command.listingId,product_variant_id:command.variantId,quantity:command.quantity}).select('id').maybeSingle();
  if(result.error)fail(result.error.code==='23505'?409:503);if(!uuid(result.data?.id))fail();
  return {itemId:result.data.id};
 }
 if(current.data?.id!==command.cartId)fail(409);
 const timestamp=new Date(Math.max(now,Date.parse(command.expectedUpdatedAt)+1)).toISOString();
 let change=command.action==='remove'?client.from('cart_items').delete():client.from('cart_items').update({quantity:command.quantity,updated_at:timestamp});
 const result=await change.eq('cart_id',command.cartId).eq('id',command.itemId).eq('updated_at',command.expectedUpdatedAt).select('id').maybeSingle();
 if(result.error)fail(result.error.code==='42501'?403:503);if(result.data?.id!==command.itemId)fail(409);
 return {itemId:command.itemId};
}
export async function requestSavedCart({baseUrl=globalThis.location?.origin,expectedUserId,accessToken,signal,command,fetchImpl=fetch}={}){
 let origin;try{origin=new URL(baseUrl);}catch{fail(400);}
 if(!['https:','http:'].includes(origin.protocol)||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)fail(400);
 if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))fail(401);
 if(expectedUserId!==undefined&&!uuid(expectedUserId))fail(400);
 const body=command?JSON.stringify(normalizeSavedCartCommand(command)):undefined;
 let response;try{response=await fetchImpl(new URL('/api/buyer/cart?view=saved',origin).toString(),{method:body?'POST':'GET',headers:{accept:'application/json',...(expectedUserId?{'x-vetit-expected-user':expectedUserId}:{}),...(accessToken?{authorization:'Bearer '+accessToken}:{}),...(body?{'content-type':'application/json'}:{})},credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',signal,...(body?{body}:{})});}catch{fail();}
 if(response.redirected)fail();if(!response.ok)fail(response.status);
 let value;try{value=await response.json();}catch{fail();}
 if(body){if(value?.state!=='saved'||!uuid(value.itemId))fail();return {itemId:value.itemId};}
 return normalizeSavedCart(value);
}
