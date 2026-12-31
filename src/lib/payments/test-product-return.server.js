// Disposable Test-only product return receipt, inspection and stock accounting.
// No customer endpoint, actual inspection, refund initiation or policy inference.
import {randomUUID} from 'node:crypto';
import {readPurchasedReturnPolicy} from './return-policy-acceptance.server.js';
import {planRoutineReturnRefund} from './return-automation.server.js';
import {previewRoutineReturnBatch} from './return-batch-review.server.js';
const order=v=>typeof v==='string'&&/^order_[A-Za-z0-9]{1,96}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
const token=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v);
const fail=()=>{throw Error('Test product return not confirmed');};
const review=reason=>({state:'manual_review',reason});
const where='provider=$1 and environment=$2 and account_id=$3';
export function createTestProductReturn({pool,enabled=false,databaseMode,environment,accountId,readLockedRestockPolicy,readLockedAutomationEvidence}={}){
 if(enabled!==true||databaseMode!=='disposable-test'||environment!=='test'||typeof accountId!=='string'||
    !/^acc_[A-Za-z0-9]{1,96}$/.test(accountId)||typeof pool?.connect!=='function'||typeof readLockedRestockPolicy!=='function')fail();
 const params=['razorpay','test',accountId];
 async function tx(work){
  const client=await pool.connect();let committed=false;
  try{
   await client.query('begin isolation level read committed');
   const {rows:[db]}=await client.query('select current_database() as database_name, host(inet_server_addr()) as host');if(db?.database_name!=='vetit_payment_inbox_scratch'||db.host!=='127.0.0.1')fail();
   const result=await work(client);await client.query('commit');committed=true;return result;
  }catch(e){try{await client.query('rollback');}catch{}throw e;}finally{client.release(!committed);}
 }
 async function now(client){
  const {rows:[r]}=await client.query('select floor(extract(epoch from clock_timestamp())*1000)::bigint as now_ms');
  const n=Number(r?.now_ms);if(!Number.isSafeInteger(n)||n<0)fail();return n;
 }
 async function write(client,sql,args){
  const r=await client.query(sql,args);if(r.rows.length!==1)fail();
 }
 async function read(client,providerOrderId,orderItemId){
  const key=[...params,providerOrderId];
  const {rows:[c]}=await client.query(`select * from vetit_payments.capture_evidence where ${where} and provider_order_id=$4 for update`,key);
  if(!c)return null;
  const {rows:[b]}=await client.query(`select * from vetit_payments.checkout_bindings where ${where} and provider_order_id=$4`,key);
  const {rows:[receipt]}=await client.query(`select * from vetit_payments.order_receipts where ${where} and provider_order_id=$4`,key);
  if(!receipt||!b||receipt.hold_attempt!==b.hold_attempt||Number(c.amount_minor)!==Number(b.total_minor))return null;
  const {rows:[cancel]}=await client.query(`select * from vetit_payments.cancellation_requests where ${where} and provider_order_id=$4`,key);
  if(cancel)return null;
  const {rows:fulfilments}=await client.query('select * from public.fulfilments where order_id=$1 order by id for update',[receipt.order_id]);
  const {rows:[o]}=await client.query('select * from public.orders where id=$1 for update',[receipt.order_id]);
  const {rows:[line]}=await client.query('select * from public.order_items where id=$1 and order_id=$2 for update',[orderItemId,receipt.order_id]);
  if(!o||!['confirmed','processing','fulfilled'].includes(o.order_status)||o.customer_profile_id!==b.buyer_id||
    o.market_code!=='IN'||o.currency_code!=='INR'||Number(o.total_minor)!==Number(c.amount_minor)||!line||
    line.currency_code!=='INR'||!positive(Number(line.quantity))||!positive(Number(line.unit_price_minor)))return null;
  const {rows:allocations}=await client.query('select * from public.fulfilment_items where order_item_id=$1 for update',[orderItemId]);
  let delivered=0,shipped=0;const deliveredParcels=[];
  for(const a of allocations){
   const f=fulfilments.find(f=>f.id===a.fulfilment_id),quantity=Number(a.quantity_shipped);
   if(!f||f.business_id!==line.business_id||!positive(quantity)||quantity>Number(line.quantity))return null;
   if(['shipped','delivered'].includes(f.status))shipped+=quantity;
   if(f.status==='delivered'&&f.shipped_at!=null&&f.delivered_at!=null){delivered+=quantity;deliveredParcels.push(f);}
   else if(f.status==='delivered')return null;
  }
  if(!positive(delivered)||shipped>Number(line.quantity)||delivered>Number(line.quantity))return null;
  const {rows:requests}=await client.query(`select * from vetit_payments.return_requests where ${where} and provider_order_id=$4`,key);
  const {rows:refunds}=await client.query(`select * from vetit_payments.refund_requests where ${where} and provider_order_id=$4`,key);
  const {rows:moves}=await client.query('select * from public.inventory_movements where related_order_item_id=$1 for update',[orderItemId]);
  const {rows:[hold]}=await client.query('select * from vetit_stock.authoritative_holds where attempt=$1 and buyer=$2 for update',[b.hold_attempt,b.buyer_id]);
  if(!hold||hold.consumed_order_id!==receipt.order_id||hold.released_at!==null)return null;
  const original=moves.filter(m=>m.reason==='synthetic_paid_test_order');
  if(original.length!==1)return null;
  const m=original[0],sku=m.inventory_level_id,accepted=typeof hold.accepted_quote==='string'?JSON.parse(hold.accepted_quote):hold.accepted_quote;
  const a=accepted?.[sku];
  if(!uuid(sku)||Number(m.quantity_change)!==-Number(line.quantity)||m.product_variant_id!==line.product_variant_id||
    m.actor_profile_id!==b.buyer_id||!a||a.listing!==line.listing_id||a.variant!==line.product_variant_id||a.seller!==line.business_id||
    a.qty!==Number(line.quantity)||a.unitPaise!==Number(line.unit_price_minor))return null;
  const prior=requests.filter(r=>r.order_item_id===orderItemId&&r.state==='completed'&&r.disposition==='restock');
  if(moves.length!==1+prior.length||prior.some(r=>!moves.some(x=>x.id===r.restock_movement_id&&x.reason==='synthetic_inspected_return'&&
     x.inventory_level_id===sku&&x.product_variant_id===line.product_variant_id&&Number(x.quantity_change)===Number(r.quantity))))return null;
  return {c,b,receipt,line,sku,delivered,deliveredParcels,requests,refunds};
 }
 const validKey=x=>order(x.providerOrderId)&&uuid(x.orderItemId)&&uuid(x.requestId);
 const select=(s,x)=>s.requests.find(r=>r.request_id===x.requestId&&r.order_item_id===x.orderItemId);
 const sum=(rows,field)=>{let n=0;for(const r of rows){const v=Number(r[field]);if(!positive(v)||!Number.isSafeInteger(n+=v))fail();}return n;};
 // Read-only preview under the existing capture/order/item locks. The trusted
 // evidence reader must load accepted purchase policy, current SKU review,
 // actual inspection and risk state; never accept them from a caller.
 async function previewAutomatic(x){
  if(!x||!validKey(x)||Object.keys(x).sort().join(',')!=='orderItemId,providerOrderId,requestId')fail();
  if(typeof readLockedAutomationEvidence!=='function')return review('automation_evidence_unavailable');
  return tx(async client=>{
   const s=await read(client,x.providerOrderId,x.orderItemId);if(!s)return review('delivered_item_unavailable');
   if(s.requests.some(r=>r.request_id===x.requestId)||s.refunds.some(r=>r.request_id===x.requestId))return review('existing_return_or_refund');
   // A split delivery needs allocation-specific timing; don't extend an
   // earlier parcel's policy window using the latest parcel.
   if(s.deliveredParcels.length!==1)return review('delivery_timing_review');
   const f=s.deliveredParcels[0],deliveryMs=new Date(f.delivered_at).getTime(),shippingMs=new Date(f.shipped_at).getTime();
   if(!Number.isSafeInteger(deliveryMs)||!Number.isSafeInteger(shippingMs)||shippingMs>deliveryMs)return review('delivery_timing_review');
   const line={orderId:s.receipt.order_id,orderItemId:s.line.id,listingId:s.line.listing_id,variantId:s.line.product_variant_id,businessId:s.line.business_id,
    quantity:Number(s.line.quantity),unitPriceMinor:Number(s.line.unit_price_minor),purchasedAtMs:Number(s.receipt.created_at_ms)};
   let policy;try{policy=await readPurchasedReturnPolicy(client,line,s.sku,s.b);}catch{return review('purchase_policy_unverified');}
   if(!policy)return review('purchase_policy_unverified');
   if(policy.classification!=='ordinary_nonregulated')return review('sensitive_or_unclassified');
   const checkedAt=await now(client);
   let e;try{e=await readLockedAutomationEvidence(client,{...line,requestId:x.requestId,providerOrderId:x.providerOrderId,nowMs:checkedAt});}catch{return review('automation_evidence_unavailable');}
   if(!e||e.claim?.requestId!==x.requestId||e.claim.deliveredAtMs!==deliveryMs)return review('automation_evidence_unavailable');
   const remainingDeliveredQuantity=s.delivered-sum(s.requests.filter(r=>r.order_item_id===x.orderItemId),'quantity');
   const reserved=sum(s.requests,'refund_minor')+sum(s.refunds.filter(r=>r.reason!=='return_approved'),'amount_minor');
   const remainingMinor=Number(s.c.amount_minor)-reserved;
   if(!Number.isSafeInteger(reserved)||!Number.isSafeInteger(remainingMinor))return review('refund_budget_unavailable');
   return planRoutineReturnRefund({line,claim:e.claim,policy,currentReview:e.currentReview,inspection:e.inspection,risk:e.risk,
    payment:{scopeVerified:true,currencyCode:'INR',merchandiseOnlyVerified:e.merchandiseOnlyVerified===true,remainingMinor,remainingDeliveredQuantity},nowMs:checkedAt});
  });
 }
 // Approved item quantity and refundable merchandise amount come from an
 // authorized upstream staff decision. Shipping/tax/fee adjustments need review.
 async function approve(x){
  if(!validKey(x)||!uuid(x.actorId)||!positive(x.quantity)||x.quantity>99||!positive(x.refundMinor))fail();
  return tx(async client=>{
   const s=await read(client,x.providerOrderId,x.orderItemId);if(!s)return review('delivered_item_unavailable');
   const existing=s.requests.find(r=>r.request_id===x.requestId);
   if(existing){
    if(existing.order_item_id!==x.orderItemId||existing.approved_by!==x.actorId||Number(existing.quantity)!==x.quantity||Number(existing.refund_minor)!==x.refundMinor)fail();
    return {state:'already_approved',requestId:x.requestId};
   }
   if(s.refunds.some(f=>f.request_id===x.requestId))fail();
   const remaining=s.delivered-sum(s.requests.filter(r=>r.order_item_id===x.orderItemId),'quantity');
   const limit=x.quantity*Number(s.line.unit_price_minor);
   const reserved=sum(s.requests,'refund_minor')+sum(s.refunds.filter(r=>r.reason!=='return_approved'),'amount_minor');
   if(remaining<x.quantity||!positive(limit)||x.refundMinor>limit||!Number.isSafeInteger(reserved)||x.refundMinor>Number(s.c.amount_minor)-reserved)
    return review('return_quantity_or_amount_unavailable');
   await write(client,`insert into vetit_payments.return_requests(provider,environment,account_id,provider_order_id,request_id,order_id,order_item_id,quantity,refund_minor,approved_by,state,created_at_ms)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'approved',$11) returning request_id`,
    [...params,x.providerOrderId,x.requestId,s.receipt.order_id,x.orderItemId,x.quantity,x.refundMinor,x.actorId,await now(client)]);
   return {state:'return_approved',requestId:x.requestId};
  });
 }
 // Inspection is an explicit trusted human receipt; condition is not inferred.
 // Only a locked, approved policy for sealed, nonregulated goods allows restock.
 async function inspect(x){
  if(!validKey(x)||!uuid(x.actorId)||!uuid(x.inspectionId)||!positive(x.receivedQuantity)||
     !['restock','no_restock'].includes(x.disposition)||!token(x.policyRevision))fail();
  return tx(async client=>{
   const s=await read(client,x.providerOrderId,x.orderItemId);if(!s)return review('delivered_item_unavailable');
   const r=select(s,x);if(!r)return review('return_not_approved');
   if(Number(r.quantity)!==x.receivedQuantity)return review('inspection_quantity_mismatch');
   if(r.state!=='approved'){
    if(r.inspection_id!==x.inspectionId||r.inspected_by!==x.actorId||r.disposition!==x.disposition||r.policy_revision!==x.policyRevision)fail();
    return {state:'already_inspected',requestId:x.requestId};
   }
   if(x.disposition==='restock'){
    const p=await readLockedRestockPolicy(client,{orderItemId:s.line.id,listingId:s.line.listing_id,variantId:s.line.product_variant_id});
    if(p?.classification!=='sealed_nonregulated_goods'||p.restockAllowed!==true||p.revision!==x.policyRevision)return review('restock_not_approved');
   }
   await write(client,`update vetit_payments.return_requests set state='inspected',inspection_id=$5,inspected_by=$6,disposition=$7,policy_revision=$8,inspected_at_ms=$9
    where ${where} and request_id=$4 and state='approved' returning request_id`,
    [...params,x.requestId,x.inspectionId,x.actorId,x.disposition,x.policyRevision,await now(client)]);
   return {state:'return_inspected',requestId:x.requestId};
  });
 }
 async function complete(x){
  if(!validKey(x))fail();
  return tx(async client=>{
   const s=await read(client,x.providerOrderId,x.orderItemId);if(!s)return review('delivered_item_unavailable');
   const r=select(s,x);if(!r)return review('return_not_approved');
   if(r.state==='completed')return {state:'already_completed',requestId:x.requestId};
   const refund=s.refunds.find(f=>f.request_id===x.requestId);
   if(r.state!=='inspected'||refund?.reason!=='return_approved'||refund.state!=='processed'||Number(refund.amount_minor)!==Number(r.refund_minor))return review('inspection_and_refund_required');
   let movement=null;
   if(r.disposition==='restock'){
    const p=await readLockedRestockPolicy(client,{orderItemId:s.line.id,listingId:s.line.listing_id,variantId:s.line.product_variant_id});
    if(p?.classification!=='sealed_nonregulated_goods'||p.restockAllowed!==true||p.revision!==r.policy_revision)return review('restock_not_approved');
    const quantity=Number(r.quantity);movement=randomUUID();
    await write(client,`update public.inventory_levels set quantity_on_hand=quantity_on_hand+$4,updated_at=clock_timestamp()
     where id=$1 and business_id=$2 and product_variant_id=$3 and stock_location is null
     and quantity_on_hand<=10000000-$4 returning id`,[s.sku,s.line.business_id,s.line.product_variant_id,quantity]);
    await write(client,`insert into public.inventory_movements(id,inventory_level_id,product_variant_id,actor_profile_id,related_order_item_id,quantity_change,reason)
     values($1,$2,$3,$4,$5,$6,'synthetic_inspected_return') returning id`,[movement,s.sku,s.line.product_variant_id,r.inspected_by,s.line.id,quantity]);
   }
   await write(client,`update vetit_payments.return_requests set state='completed',restock_movement_id=$5,completed_at_ms=$6
    where ${where} and request_id=$4 and state='inspected' returning request_id`,[...params,x.requestId,movement,await now(client)]);
   return {state:movement?'returned_stock_restored':'returned_no_restock',requestId:x.requestId};
  });
 }
 // Only the internal disposable adapter may supply the exact request keys.
 return Object.freeze({approve,inspect,complete,previewAutomatic,previewAutomaticBatch:input=>previewRoutineReturnBatch(input,previewAutomatic)});
}
