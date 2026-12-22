import test from 'node:test';
import assert from 'node:assert/strict';
import {preparePayableChargeRequest,finalizePayableCheckout,PayableCheckoutError} from '../src/lib/commerce/payable-checkout.server.js';

export const uuid=n=>String(n).padStart(8,'0')+'-0000-0000-0000-000000000000';
export function fixture(){
 const buyerId=uuid(1),addressId=uuid(2),revision='2026-12-22T10:00:00.123456Z';
 const input={environment:'test',secret:Buffer.alloc(32,7),nowMs:1000,buyerId,selection:{id:addressId,revision},
  hold:{attempt:uuid(3),buyer:buyerId,expiresAtMs:10000,releasedAt:null,consumedOrderId:null,acceptedQuote:{
   [uuid(10)]:{listing:uuid(20),variant:uuid(30),seller:uuid(40),qty:2,unitPaise:5000},
   [uuid(11)]:{listing:uuid(21),variant:uuid(31),seller:uuid(40),qty:1,unitPaise:4000},
   [uuid(12)]:{listing:uuid(22),variant:uuid(32),seller:uuid(41),qty:3,unitPaise:2000}
  }},
  address:{id:addressId,ownerId:buyerId,updatedAt:revision,countryCode:'IN',recipientName:'Synthetic Buyer',
    phone:'9876543210',addressLine1:'Synthetic Test Street',city:'Chennai',stateRegion:'Tamil Nadu',postalCode:'600001'}};
 const r=preparePayableChargeRequest(input);
 const charges={state:'charges_reviewed',environment:'test',marketCode:'IN',currency:'INR',requestDigest:r.requestDigest,
  quoteId:'synthetic-quote-1',policyVersion:'synthetic-policy-1',expiresAtMs:9000,
  delivery:r.sellerIds.map((sellerId,i)=>({sellerId,serviceable:true,amountBasis:'all_in',amountMinor:(i+1)*1000})),
  tax:r.lines.map((l,i)=>({inventoryId:l.inventoryId,treatment:i===0?'additional':i===1?'included':'exempt',additionalTaxMinor:i===0?500:0}))};
 return {input,charges};
}
const fails=(fn,code)=>assert.throws(fn,e=>e instanceof PayableCheckoutError&&e.code===code);
test('trusted multi-seller totals and exact expiry: delivery once per seller and included tax not counted twice',()=>{
 const {input,charges}=fixture(),r=finalizePayableCheckout(input,charges);
 assert.deepEqual({...r,checkoutDigest:undefined},{state:'payable_reviewed',marketCode:'IN',currency:'INR',
  holdAttempt:input.hold.attempt,buyerId:input.buyerId,holdState:'active',checkoutDigest:undefined,
  subtotalMinor:20000,deliveryMinor:3000,taxMinor:500,totalMinor:23500,expiresAtMs:9000});
 assert.match(r.checkoutDigest,/^[0-9a-f]{64}$/);
 charges.expiresAtMs=12000;assert.equal(finalizePayableCheckout(input,charges).expiresAtMs,10000);
});
test('charge request omits full address, phone and recipient; digest stable under input ordering',()=>{
 const {input,charges}=fixture(),a=preparePayableChargeRequest(input);
 assert.equal(a.buyerId,undefined);assert.equal(a.holdAttempt,undefined);
 assert.deepEqual(a.destination,{countryCode:'IN',stateRegion:'Tamil Nadu',postalCode:'600001'});
 for(const privateField of ['Synthetic Buyer','Synthetic Test Street','9876543210'])assert.ok(!JSON.stringify(a).includes(privateField));
 const first=finalizePayableCheckout(input,charges);
 input.hold.acceptedQuote=Object.fromEntries(Object.entries(input.hold.acceptedQuote).reverse());
 charges.delivery.reverse();charges.tax.reverse();
 assert.deepEqual(finalizePayableCheckout(input,charges),first);
});
test('same buyer, hold and exact selected address revision required; reject live mode and expired or consumed holds',()=>{
 const mutations=[
  ['test_configuration_required',i=>i.environment='live'],
  ['test_configuration_required',i=>i.secret=Buffer.alloc(8)],
  ['hold_unavailable',i=>i.hold.buyer=uuid(90)],
  ['hold_unavailable',i=>i.hold.releasedAt=200],
  ['hold_unavailable',i=>i.hold.consumedOrderId=uuid(90)],
  ['hold_unavailable',i=>i.nowMs=i.hold.expiresAtMs],
  ['address_changed',i=>i.address.ownerId=uuid(90)],
  ['address_changed',i=>i.address.id=uuid(90)],
  ['address_changed',i=>i.address.updatedAt='2026-12-22T10:00:00.123457Z'],
  ['address_changed',i=>i.address.countryCode='GB'],
  ['invalid_address',i=>i.address.postalCode='bad'],
  ['invalid_address',i=>i.address.stateRegion=null]
 ];
 for(const [code,mutate] of mutations){const {input,charges}=fixture();mutate(input);fails(()=>finalizePayableCheckout(input,charges),code);}
});
test('old charge quotes cannot be reused after changes to recipient, line, hold, revision or key',()=>{
 const mutations=[
  i=>i.address.recipientName='Different Synthetic Recipient',
  i=>i.address.phone='different',
  i=>i.address.addressLine1='Another Test Street',
  i=>i.address.postalCode='600002',
  i=>{i.address.updatedAt='2026-12-22T10:00:00.123457Z';i.selection.revision=i.address.updatedAt;},
  i=>i.hold.acceptedQuote[uuid(10)].qty=3,
  i=>i.hold.acceptedQuote[uuid(10)].unitPaise=6000,
  i=>i.hold.attempt=uuid(99),
  i=>i.hold.expiresAtMs+=1,
  i=>i.secret=Buffer.alloc(32,8)
 ];
 for(const mutate of mutations){const {input,charges}=fixture();mutate(input);fails(()=>finalizePayableCheckout(input,charges),'charges_unavailable');}
});
test('reject missing, expired, mismatched or unserviceable quotes rather than assume zero charges',()=>{
 for(const changes of [{state:'quote_only'},{environment:'live'},{marketCode:'GB'},{currency:'GBP'},
  {requestDigest:'a'.repeat(64)},{quoteId:''},{policyVersion:null},{expiresAtMs:1000}]){
  const {input,charges}=fixture();fails(()=>finalizePayableCheckout(input,{...charges,...changes}),'charges_unavailable');
 }
 for(const mutate of [c=>c.delivery.pop(),c=>c.delivery[1]=c.delivery[0],c=>c.delivery[0].sellerId=uuid(99),
  c=>c.tax.pop(),c=>c.tax[1]=c.tax[0],c=>c.tax[0].inventoryId=uuid(99)]){
  const {input,charges}=fixture();mutate(charges);fails(()=>finalizePayableCheckout(input,charges),'incomplete_charges');
 }
 for(const changes of [{serviceable:false},{amountBasis:'before_tax'},{amountMinor:null},{amountMinor:-1},{amountMinor:1.5}]){
  const {input,charges}=fixture();Object.assign(charges.delivery[0],changes);fails(()=>finalizePayableCheckout(input,charges),'delivery_unavailable');
 }
 for(const changes of [{treatment:'unknown'},{treatment:'included'},{treatment:'exempt'},{additionalTaxMinor:null},{additionalTaxMinor:-1}]){
  const {input,charges}=fixture();Object.assign(charges.tax[0],changes);fails(()=>finalizePayableCheckout(input,charges),'tax_unavailable');
 }
});
test('reject malformed or duplicate reservation lines and arithmetic overflow',()=>{
 for(const changes of [{qty:0},{qty:100},{qty:1.5},{unitPaise:0},{unitPaise:'100'},{seller:'bad'},{variant:null}]){
  const {input}=fixture();Object.assign(input.hold.acceptedQuote[uuid(10)],changes);
  fails(()=>preparePayableChargeRequest(input),'invalid_hold_lines');
 }
 const {input,charges}=fixture();
 input.hold.acceptedQuote[uuid(11)]={...input.hold.acceptedQuote[uuid(10)]};
 fails(()=>preparePayableChargeRequest(input),'invalid_hold_lines');
 const f=fixture();f.input.hold.acceptedQuote[uuid(10)].unitPaise=Number.MAX_SAFE_INTEGER;
 fails(()=>preparePayableChargeRequest(f.input),'invalid_amount');
 charges.delivery[0].amountMinor=Number.MAX_SAFE_INTEGER;const normal=fixture();
 fails(()=>finalizePayableCheckout(normal.input,charges),'invalid_amount');
});
test('zero charges require explicit reviewed coverage and tax decisions; quote changes alter binding digest',()=>{
 const {input,charges}=fixture(),base=finalizePayableCheckout(input,charges);
 for(const changes of [{policyVersion:'synthetic-policy-2'},{quoteId:'synthetic-quote-2'},{expiresAtMs:8000}])
  assert.notEqual(finalizePayableCheckout(input,{...charges,...changes}).checkoutDigest,base.checkoutDigest);
 for(const item of charges.delivery)item.amountMinor=0;
 for(const item of charges.tax){item.treatment='included';item.additionalTaxMinor=0;}
 const zero=finalizePayableCheckout(input,charges);
 assert.equal(zero.totalMinor,zero.subtotalMinor);assert.notEqual(zero.checkoutDigest,base.checkoutDigest);
});
