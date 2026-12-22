// Server-only Test checkout calculation. No route, stock mutation, payment,
// shipping-provider request or tax rate is created here.
import {createHmac} from 'node:crypto';
import {normalizeAddressInput} from '../buyer/validation.js';
import {isAddressRevision} from '../buyer/address-edit.js';

const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const token=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v);
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export class PayableCheckoutError extends Error{
 constructor(code){super('Checkout review is unavailable.');this.name='PayableCheckoutError';this.code=code;}
}
const reject=code=>{throw new PayableCheckoutError(code);};
function add(a,b){const n=a+b;if(!integer(a)||!integer(b)||!integer(n))reject('invalid_amount');return n;}
const sign=(secret,domain,value)=>createHmac('sha256',secret).update(domain+'\0'+JSON.stringify(value)).digest('hex');

// Inputs come from the authenticated server, with hold and address read under
// locks in the caller's transaction. The address selection comes from the
// customer's reviewed ID and exact revision, never submitted address fields.
function project({environment,secret,nowMs,buyerId,hold,address,selection}){
 if(environment!=='test'||!Buffer.isBuffer(secret)||secret.length<32||!integer(nowMs))reject('test_configuration_required');
 if(!uuid(buyerId)||!uuid(hold?.attempt)||hold.buyer!==buyerId||hold.releasedAt!==null||hold.consumedOrderId!==null||
    !integer(hold.expiresAtMs)||hold.expiresAtMs<=nowMs||!object(hold.acceptedQuote))reject('hold_unavailable');
 if(!uuid(selection?.id)||!isAddressRevision(selection.revision)||address?.id!==selection.id||
    address.ownerId!==buyerId||address.updatedAt!==selection.revision||address.countryCode!=='IN')reject('address_changed');
 let a;try{a=normalizeAddressInput(address);}catch{reject('invalid_address');}
 if(!a.stateRegion||!a.postalCode)reject('invalid_address');
 // Bind exact normalized delivery information and revision without disclosing
 // recipient, phone or street to the charge calculator or payment ledger.
 const deliveryAddress={id:a.id,revision:address.updatedAt,recipientName:a.recipientName,phone:a.phone,
  addressLine1:a.addressLine1,addressLine2:a.addressLine2,locality:a.locality,city:a.city,stateRegion:a.stateRegion,
  postalCode:a.postalCode,countryCode:a.countryCode,latitude:a.latitude,longitude:a.longitude};
 const ids=Object.keys(hold.acceptedQuote).sort();
 if(ids.length<1||ids.length>50)reject('invalid_hold_lines');
 let subtotalMinor=0;const selections=new Set();
 const lines=ids.map(inventoryId=>{
  const line=hold.acceptedQuote[inventoryId];
  if(!uuid(inventoryId)||!object(line)||!uuid(line.listing)||!uuid(line.variant)||!uuid(line.seller)||
     !integer(line.qty)||line.qty<1||line.qty>99||!integer(line.unitPaise)||line.unitPaise<1)reject('invalid_hold_lines');
  const key=line.listing+':'+line.variant;if(selections.has(key))reject('invalid_hold_lines');selections.add(key);
  const lineSubtotalMinor=line.qty*line.unitPaise;
  subtotalMinor=add(subtotalMinor,lineSubtotalMinor);
  return {inventoryId,listingId:line.listing,variantId:line.variant,sellerId:line.seller,quantity:line.qty,unitMinor:line.unitPaise,lineSubtotalMinor};
 });
 const sellerIds=[...new Set(lines.map(l=>l.sellerId))].sort();
 const requestDigest=sign(secret,'vetit-test-charge-request-v1',{buyerId,holdAttempt:hold.attempt,
  holdExpiresAtMs:hold.expiresAtMs,marketCode:'IN',currency:'INR',deliveryAddress,lines});
 return {requestDigest,holdAttempt:hold.attempt,buyerId,holdExpiresAtMs:hold.expiresAtMs,marketCode:'IN',
  currency:'INR',destination:{countryCode:'IN',stateRegion:a.stateRegion,postalCode:a.postalCode},
  lines,sellerIds,subtotalMinor};
}

// Only the trusted charge-calculator receives this projection. No full
// address or contact information, no browser amounts, no inferred rates.
export function preparePayableChargeRequest(input){
 const {buyerId,holdAttempt,...request}=project(input);return request;
}

function exactItems(items,expected,key){
 if(!Array.isArray(items)||items.length!==expected.length)reject('incomplete_charges');
 const byId=new Map();
 for(const item of items){
  if(!object(item)||!expected.includes(item[key])||byId.has(item[key]))reject('incomplete_charges');
  byId.set(item[key],item);
 }
 return expected.map(id=>byId.get(id));
}

/** Validate a server-owned quote from an approved charge engine, not a client
 * or an arbitrary provider blob. The engine is responsible for tax treatment,
 * shipping coverage and all-in delivery charges; no rate is assumed here.
 * Re-project the locked hold/address for every read, never trust a previously
 * returned mutable projection. Output matches the Test payment binding reader.
 */
export function finalizePayableCheckout(input,charges){
 const r=project(input);
 if(charges?.state!=='charges_reviewed'||charges.environment!=='test'||charges.marketCode!==r.marketCode||
    charges.currency!==r.currency||charges.requestDigest!==r.requestDigest||!token(charges.quoteId)||
    !token(charges.policyVersion)||!integer(charges.expiresAtMs)||charges.expiresAtMs<=input.nowMs)
  reject('charges_unavailable');
 let deliveryMinor=0,taxMinor=0;
 // Delivery amount is the final amount payable per seller, including any
 // delivery-related charges/taxes. Unserviceable destinations never pass.
 const delivery=exactItems(charges.delivery,r.sellerIds,'sellerId').map(item=>{
  if(item.serviceable!==true||item.amountBasis!=='all_in'||!integer(item.amountMinor))reject('delivery_unavailable');
  deliveryMinor=add(deliveryMinor,item.amountMinor);
  return {sellerId:item.sellerId,amountMinor:item.amountMinor};
 });
 // The supplier's price basis must be explicit: already included/exempt taxes
 // must not be added again. Additional tax is provided per complete line.
 const tax=exactItems(charges.tax,r.lines.map(l=>l.inventoryId),'inventoryId').map(item=>{
  if(!['included','additional','exempt'].includes(item.treatment)||!integer(item.additionalTaxMinor)||
    (item.treatment!=='additional'&&item.additionalTaxMinor!==0))reject('tax_unavailable');
  taxMinor=add(taxMinor,item.additionalTaxMinor);
  return {inventoryId:item.inventoryId,treatment:item.treatment,additionalTaxMinor:item.additionalTaxMinor};
 });
 const totalMinor=add(add(r.subtotalMinor,deliveryMinor),taxMinor);
 const expiresAtMs=Math.min(r.holdExpiresAtMs,charges.expiresAtMs);
 const checkoutDigest=sign(input.secret,'vetit-test-payable-checkout-v1',{requestDigest:r.requestDigest,
  quoteId:charges.quoteId,policyVersion:charges.policyVersion,chargeExpiresAtMs:charges.expiresAtMs,
  delivery,tax,totalMinor,expiresAtMs});
 return {state:'payable_reviewed',marketCode:r.marketCode,currency:r.currency,holdAttempt:r.holdAttempt,
  buyerId:r.buyerId,holdState:'active',checkoutDigest,subtotalMinor:r.subtotalMinor,deliveryMinor,taxMinor,totalMinor,expiresAtMs};
}
