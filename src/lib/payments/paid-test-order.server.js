// Disposable Test transaction only. No web/API route; no payment provider mutation.
import {randomUUID} from 'node:crypto';
import {finalizePayableCheckout,preparePayableChargeRequest,PayableCheckoutError} from '../commerce/payable-checkout.server.js';
import {acceptedPoliciesForOrder} from './return-policy-acceptance.server.js';
import {normalizeAddressInput} from '../buyer/validation.js';

const id=(v,prefix)=>typeof v==='string'&&new RegExp('^'+prefix+'_[A-Za-z0-9]{1,96}$').test(v);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const fail=()=>{throw Error('Test order transaction not confirmed');};
const review=reason=>({state:'manual_review',reason});
const where='provider=$1 and environment=$2 and account_id=$3 and provider_order_id=$4';
const keys=['subtotal_minor','delivery_minor','tax_minor','total_minor','hold_expires_ms'];
const props=['subtotalMinor','deliveryMinor','taxMinor','totalMinor','expiresAtMs'];
function matches(binding,r){
 return binding.hold_attempt===r.holdAttempt&&binding.buyer_id===r.buyerId&&binding.checkout_digest===r.checkoutDigest&&
  keys.every((key,index)=>Number(binding[key])===r[props[index]]);
}
export function createPaidTestOrder({pool,enabled=false,databaseMode,environment,accountId,secret,lookup,readLockedReview,readLockedCatalogue}={}){
 if(enabled!==true||databaseMode!=='disposable-test'||environment!=='test'||!id(accountId,'acc')||
   !Buffer.isBuffer(secret)||secret.length<32||typeof pool?.connect!=='function'||typeof lookup?.payment!=='function'||
   typeof readLockedReview!=='function'||typeof readLockedCatalogue!=='function')fail();
 const scope=['razorpay','test',accountId];
 async function tx(work){
  const client=await pool.connect();let committed=false;
  try{
   await client.query('begin isolation level read committed');
   const {rows:[db]}=await client.query('select current_database() as database_name');
   if(db?.database_name!=='vetit_payment_inbox_scratch')fail();
   const result=await work(client);await client.query('commit');committed=true;return result;
  }catch(e){try{await client.query('rollback');}catch{}throw e;}finally{client.release(!committed);}
 }
 async function now(client){
  const {rows:[r]}=await client.query('select floor(extract(epoch from clock_timestamp())*1000)::bigint as now_ms');
  const n=Number(r?.now_ms);if(!Number.isSafeInteger(n)||n<0)fail();return n;
 }
 async function read(client,params){
  // Lock the committed capture evidence before the hold. All order attempts
  // for this payment serialize here, including lost-acknowledgement retries.
  const {rows:[capture]}=await client.query(`select * from vetit_payments.capture_evidence where ${where} for update`,params);
  if(!capture)return null;
  const {rows:[binding]}=await client.query(`select * from vetit_payments.checkout_bindings where ${where}`,params);
  if(!binding||!uuid(binding.hold_attempt)||!uuid(binding.buyer_id)||!id(capture.payment_id,'pay')||
   Number(capture.amount_minor)!==Number(binding.total_minor))fail();
  const {rows:[receipt]}=await client.query(`select * from vetit_payments.order_receipts where ${where}`,params);
  if(receipt&&(receipt.hold_attempt!==binding.hold_attempt||!uuid(receipt.order_id)))fail();
  return {capture,binding,receipt};
 }
 const receiptResult=r=>({state:'already_confirmed',orderId:r.order_id});
 async function write(client,sql,params){
  const r=await client.query(sql,params);if(r.rows.length!==1)fail();
 }
 async function confirm(providerOrderId){
  if(!id(providerOrderId,'order'))fail();
  const params=[...scope,providerOrderId];
  const first=await tx(client=>read(client,params));
  if(!first)return review('capture_not_recorded');
  if(first.receipt)return receiptResult(first.receipt);
  // Fresh authenticated payment read OUTSIDE database locks; never use only a
  // historical event. A refund/stale amount sends this to manual reconciliation.
  const payment=await lookup.payment(first.capture.payment_id);
  return tx(async client=>{
   const record=await read(client,params);if(!record)return review('capture_not_recorded');
   if(record.receipt)return receiptResult(record.receipt);
   const {capture,binding}=record;
   const {rows:refunds}=await client.query(`select request_id from vetit_payments.refund_requests where ${where} limit 1`,params);
   if(refunds.length)return review('refund_recovery_reserved');
   if(capture.payment_id!==first.capture.payment_id||capture.body_digest!==first.capture.body_digest||
     payment?.provider!=='razorpay'||payment.environment!=='test'||payment.accountId!==accountId||
     payment.id!==capture.payment_id||payment.orderId!==providerOrderId||payment.currency!=='INR'||
     payment.status!=='captured'||payment.captured!==true||payment.amountMinor!==Number(binding.total_minor)||
     payment.amountRefundedMinor!==0)return review('provider_payment_changed');
   const {rows:[hold]}=await client.query(`select attempt,buyer,accepted_quote,expires_at,released_at,consumed_order_id
    from vetit_stock.authoritative_holds where attempt=$1 and buyer=$2 for update`,[binding.hold_attempt,binding.buyer_id]);
   if(!hold||hold.released_at!==null||hold.consumed_order_id!==null)return review('hold_unavailable');
   // Trusted reader locks the reviewed address/charge revision on THIS
   // connection. It cannot substitute a different hold or buyer.
   const source=await readLockedReview(client,{holdAttempt:binding.hold_attempt,buyerId:binding.buyer_id});
   if(!source)return review('checkout_unavailable');
   let input,checkout,request;
   try{
    input={environment:'test',secret,nowMs:await now(client),buyerId:binding.buyer_id,
     hold:{attempt:hold.attempt,buyer:hold.buyer,acceptedQuote:typeof hold.accepted_quote==='string'?JSON.parse(hold.accepted_quote):hold.accepted_quote,
      expiresAtMs:new Date(hold.expires_at).getTime(),releasedAt:hold.released_at,consumedOrderId:hold.consumed_order_id},
     address:source.address,selection:source.selection};
    checkout=finalizePayableCheckout(input,source.charges);request=preparePayableChargeRequest(input);
   }catch(e){if(e instanceof PayableCheckoutError)return review('checkout_unavailable');throw e;}
   if(!matches(binding,checkout))return review('checkout_changed');
   // Existing catalogue eligibility/price lock contract; reader must lock all
   // suppliers/listings and related eligibility rows in stable order on this
   // connection, then resolve each currently eligible authoritative SKU.
   const current=await readLockedCatalogue(client,request.lines);
   if(!Array.isArray(current)||current.length!==request.lines.length)return review('catalogue_changed');
   const byId=new Map(current.map(x=>[x?.inventoryId,x]));
   if(byId.size!==current.length||request.lines.some(l=>{
    const x=byId.get(l.inventoryId);return !x||x.listingId!==l.listingId||x.variantId!==l.variantId||
     x.sellerId!==l.sellerId||x.unitMinor!==l.unitMinor||x.eligible!==true||
     typeof x.title!=='string'||!x.title.trim()||typeof x.sellerSku!=='string'||!x.sellerSku.trim();
   }))return review('catalogue_changed');
   if(await now(client)>=checkout.expiresAtMs)return review('checkout_expired');
   const acceptedPolicies=await acceptedPoliciesForOrder(client,binding,checkout,request.lines);
   const a=normalizeAddressInput(source.address);
   const addressSnapshot={id:a.id,revision:source.address.updatedAt,recipientName:a.recipientName,phone:a.phone,
    addressLine1:a.addressLine1,addressLine2:a.addressLine2,locality:a.locality,city:a.city,stateRegion:a.stateRegion,postalCode:a.postalCode,
    countryCode:a.countryCode,latitude:a.latitude,longitude:a.longitude};
   const orderId=randomUUID();
   await write(client,`insert into public.orders(id,customer_profile_id,market_code,order_status,currency_code,
    subtotal_minor,delivery_minor,tax_minor,total_minor,delivery_address_snapshot)
    values($1,$2,'IN','confirmed','INR',$3,$4,$5,$6,$7) returning id`,
    [orderId,binding.buyer_id,checkout.subtotalMinor,checkout.deliveryMinor,checkout.taxMinor,checkout.totalMinor,JSON.stringify(addressSnapshot)]);
   const itemAllocations=[];
   for(const l of request.lines){
    const x=byId.get(l.inventoryId),itemId=randomUUID();
    await write(client,`update public.inventory_levels set quantity_reserved=quantity_reserved-$4,quantity_on_hand=quantity_on_hand-$4,updated_at=clock_timestamp()
     where id=$1 and business_id=$2 and product_variant_id=$3 and stock_location is null
     and quantity_reserved>=$4 and quantity_on_hand>=$4 returning id`,[l.inventoryId,l.sellerId,l.variantId,l.quantity]);
    await write(client,`insert into public.order_items(id,order_id,listing_id,business_id,product_variant_id,title_snapshot,seller_sku_snapshot,quantity,unit_price_minor,currency_code)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9,'INR') returning id`,[itemId,orderId,l.listingId,l.sellerId,l.variantId,x.title,x.sellerSku,l.quantity,l.unitMinor]);
    itemAllocations.push({itemId,sellerId:l.sellerId,quantity:l.quantity,inventoryId:l.inventoryId});
    await write(client,`insert into public.inventory_movements(id,inventory_level_id,product_variant_id,actor_profile_id,related_order_item_id,quantity_change,reason)
     values($1,$2,$3,$4,$5,$6,'synthetic_paid_test_order') returning id`,[randomUUID(),l.inventoryId,l.variantId,binding.buyer_id,itemId,-l.quantity]);
   }
   await write(client,`insert into public.payments(id,order_id,customer_profile_id,provider,provider_payment_reference,status,amount_minor,currency_code)
    values($1,$2,$3,'razorpay',$4,'captured',$5,'INR') returning id`,[randomUUID(),orderId,binding.buyer_id,capture.payment_id,checkout.totalMinor]);
   for(const sellerId of request.sellerIds){
    const fulfilmentId=randomUUID();
    await write(client,`insert into public.fulfilments(id,order_id,business_id,status)
     values($1,$2,$3,'pending') returning id`,[fulfilmentId,orderId,sellerId]);
    // quantity_shipped is the baseline's pre-shipment allocation column;
    // it counts as shipped only after the existing guarded status transition.
    for(const allocation of itemAllocations.filter(x=>x.sellerId===sellerId))
     await write(client,`insert into public.fulfilment_items(id,fulfilment_id,order_item_id,quantity_shipped)
      values($1,$2,$3,$4) returning id`,[randomUUID(),fulfilmentId,allocation.itemId,allocation.quantity]);
   }
   const completedAt=await now(client);if(completedAt>=checkout.expiresAtMs)fail();
   await write(client,`update vetit_stock.authoritative_holds set consumed_order_id=$3 where attempt=$1 and buyer=$2
    and released_at is null and consumed_order_id is null returning attempt`,[binding.hold_attempt,binding.buyer_id,orderId]);
   await write(client,`insert into vetit_payments.order_receipts(provider,environment,account_id,provider_order_id,order_id,hold_attempt,created_at_ms)
    values($1,$2,$3,$4,$5,$6,$7) returning order_id`,[...params,orderId,binding.hold_attempt,completedAt]);
   if(acceptedPolicies)for(const line of itemAllocations)await write(client,`insert into vetit_payments.order_return_policy_links(order_item_id,order_id,hold_attempt,inventory_id,manifest_digest) values($1,$2,$3,$4,$5) returning order_item_id`,
    [line.itemId,orderId,binding.hold_attempt,line.inventoryId,acceptedPolicies.manifestDigest]);
   if(await now(client)>=checkout.expiresAtMs)fail();
   return {state:'confirmed_test_order',orderId};
  });
 }
 return Object.freeze({confirm});
}
