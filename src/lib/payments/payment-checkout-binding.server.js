// Disposable Test server adapter. No client endpoint, provider mutation or order creation.
import {PayableCheckoutError} from '../commerce/payable-checkout.server.js';
import {testOrderReceipt,validOrderAmounts} from './order-receipt.server.js';
import {assessPaymentEvent} from './payment-reconciliation.server.js';
const id=(v,prefix)=>typeof v==='string'&&new RegExp('^'+prefix+'_[A-Za-z0-9]{1,96}$').test(v);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const money=v=>Number.isSafeInteger(v)&&v>=0;
const fail=()=>{throw Error('Test checkout binding not confirmed');};
const review=reason=>({state:'manual_review',reason});
const where='provider=$1 and environment=$2 and account_id=$3';
const sameScope=(a,b)=>a?.provider===b.provider&&a.environment===b.environment&&a.accountId===b.accountId;
const numberFields=['subtotal_minor','delivery_minor','tax_minor','total_minor','hold_expires_ms'];
const matching=(a,b)=>['hold_attempt','buyer_id','checkout_digest',...numberFields].every(k=>numberFields.includes(k)?Number(a[k])===Number(b[k]):a[k]===b[k]);
function payable(checkout,attempt,buyer,now){
 if(checkout?.state!=='payable_reviewed'||checkout.marketCode!=='IN'||checkout.currency!=='INR'||
    checkout.holdAttempt!==attempt||checkout.buyerId!==buyer||checkout.holdState!=='active'||
    !digest(checkout.checkoutDigest)||!money(checkout.subtotalMinor)||checkout.subtotalMinor===0||
    !money(checkout.deliveryMinor)||!money(checkout.taxMinor)||!money(checkout.totalMinor)||
    checkout.totalMinor!==checkout.subtotalMinor+checkout.deliveryMinor+checkout.taxMinor||
    !Number.isSafeInteger(checkout.expiresAtMs)||checkout.expiresAtMs<=now)return null;
 return {hold_attempt:attempt,buyer_id:buyer,checkout_digest:checkout.checkoutDigest,subtotal_minor:checkout.subtotalMinor,
  delivery_minor:checkout.deliveryMinor,tax_minor:checkout.taxMinor,total_minor:checkout.totalMinor,hold_expires_ms:checkout.expiresAtMs};
}
export function createTestCheckoutBinding({pool,enabled=false,databaseMode,environment,accountId,readLockedCheckout,lookup,returnPolicyAcceptance}={}){
 if(enabled!==true||databaseMode!=='disposable-test'||environment!=='test'||!id(accountId,'acc')||
    typeof pool?.connect!=='function'||typeof readLockedCheckout!=='function'||typeof lookup?.payment!=='function')fail();
 const scope={provider:'razorpay',environment:'test',accountId},params=['razorpay','test',accountId];
 // Reader must lock the authoritative hold and reviewed payable/address snapshot on THIS connection.
 // No default reader: existing subtotal-only quotes are not payable, even in Test.
 async function tx(work){
  const client=await pool.connect();let done=false;
  try{await client.query('begin isolation level read committed');
   const {rows:[database]}=await client.query('select current_database() as database_name');
   if(database?.database_name!=='vetit_payment_inbox_scratch')fail();
   const result=await work(client);await client.query('commit');done=true;return result;}
  catch(e){try{await client.query('rollback');}catch{}throw e;}finally{client.release(!done);}
 }
 async function now(client){
  const {rows}=await client.query('select floor(extract(epoch from clock_timestamp())*1000)::bigint as now_ms');
  const n=Number(rows[0]?.now_ms);if(!money(n))fail();return n;
 }
 async function checkout(client,attempt,buyer){
  let snapshot;
  try { snapshot=await readLockedCheckout(client,{holdAttempt:attempt,buyerId:buyer}); }
  catch(error) {
   // Real locked payable readers reject expired or changed reviews. This
   // is an unavailable checkout, not a transient database failure; preserve
   // the immutable binding so a signed late capture can be assessed for recovery.
   if(error instanceof PayableCheckoutError&&error.code!=='test_configuration_required')return {row:null};
   throw error;
  }
  return {row:payable(snapshot,attempt,buyer,await now(client)),snapshot};
 }
 async function binding(client,orderId){
  const {rows:[row]}=await client.query(`select * from vetit_payments.checkout_bindings where ${where} and provider_order_id=$4`,[...params,orderId]);return row;
 }
 async function evidence(client,orderId){
  const {rows:[row]}=await client.query(`select * from vetit_payments.capture_evidence where ${where} and provider_order_id=$4`,[...params,orderId]);return row;
 }
 // Only called by a future trusted checkout orchestrator with an independently
 // authenticated Test provider order snapshot. NEVER pass browser request fields as this snapshot.
 async function bind({holdAttempt,buyerId,providerOrder}){
  if(!uuid(holdAttempt)||!uuid(buyerId)||!sameScope(providerOrder,scope)||!id(providerOrder.id,'order')||
     providerOrder.currency!=='INR'||providerOrder.status!=='created'||!validOrderAmounts(providerOrder)||providerOrder.receipt!==testOrderReceipt(holdAttempt))fail();
  return tx(async client=>{
   const current=await checkout(client,holdAttempt,buyerId);
   if(!current.row||providerOrder.amountMinor!==current.row.total_minor)fail();
   const r=current.row;
   const acceptedDigest=returnPolicyAcceptance===undefined?null:await returnPolicyAcceptance.verifyCurrent(client,current.snapshot);
   if(returnPolicyAcceptance!==undefined&&!digest(acceptedDigest))fail();
   const t=await now(client);if(t>=r.hold_expires_ms)fail();
   const inserted=await client.query(`insert into vetit_payments.checkout_bindings
    (provider,environment,account_id,provider_order_id,hold_attempt,buyer_id,checkout_digest,subtotal_minor,delivery_minor,tax_minor,total_minor,hold_expires_ms,bound_at_ms,policy_acceptance_digest)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) on conflict do nothing returning provider_order_id`,
    [...params,providerOrder.id,r.hold_attempt,r.buyer_id,r.checkout_digest,r.subtotal_minor,r.delivery_minor,r.tax_minor,r.total_minor,r.hold_expires_ms,t,acceptedDigest]);
   const stored=await binding(client,providerOrder.id);
   if(!stored||!matching(stored,r)||stored.policy_acceptance_digest!==acceptedDigest||await evidence(client,providerOrder.id))fail();
   return {state:inserted.rows.length?'bound':'already_bound',providerOrderId:providerOrder.id};
  });
 }
 function workerOrder(r,captured,active){
  return {...scope,providerOrderId:r.provider_order_id,marketCode:'IN',currency:'INR',totalMinor:Number(r.total_minor),
   paymentState:captured?'captured':'pending',orderState:'pending',reservationState:active?'active':'unavailable',
   reservationExpiresAtMs:Number(r.hold_expires_ms),capturedPaymentId:captured?.payment_id??null,refundedMinor:0};
 }
 // Same interface used by the durable inbox assessment runner.
 async function readOrder(key){
  if(!sameScope(key,scope)||!id(key.providerOrderId,'order'))return null;
  return tx(async client=>{
   const r=await binding(client,key.providerOrderId);if(!r)return null;
   const c=await checkout(client,r.hold_attempt,r.buyer_id);
   const captured=await evidence(client,key.providerOrderId);
   return workerOrder(r,captured,!!c.row&&matching(r,c.row));
  });
 }
 async function event(client,bodyDigest){
  const {rows:[row]}=await client.query(`select * from vetit_payments.events where ${where} and body_digest=$4 for update`,[...params,bodyDigest]);
  if(row?.work_state!=='assessed'||row.decision!=='capture_candidate'||row.kind!=='payment'||row.event_status!=='captured'||
    !id(row.payment_id,'pay')||!id(row.provider_order_id,'order')||row.currency!=='INR')return null;
  return row;
 }
 async function recordCapture(bodyDigest){
  if(!digest(bodyDigest))fail();
  const first=await tx(client=>event(client,bodyDigest));if(!first)return review('not_assessed_capture');
  // Never hold database locks during a network request. Re-read both records after lookup.
  const verified=await lookup.payment(first.payment_id);
  return tx(async client=>{
   const e=await event(client,bodyDigest);
   if(!e||['payment_id','provider_order_id','amount_minor','currency'].some(k=>String(e[k])!==String(first[k])))return review('event_changed');
   const r=await binding(client,e.provider_order_id);if(!r)return review('unknown_binding');
   const c=await checkout(client,r.hold_attempt,r.buyer_id);
   const prior=await evidence(client,e.provider_order_id);
   const decision=assessPaymentEvent({event:{...scope,kind:'payment',status:'captured',paymentId:e.payment_id,providerOrderId:e.provider_order_id,
    currency:e.currency,amountMinor:Number(e.amount_minor)},order:workerOrder(r,prior,!!c.row&&matching(r,c.row)),providerPayment:verified,nowMs:await now(client)});
   if(prior&&decision.reason==='capture_already_recorded')return {state:'already_recorded'};
   if(decision.decision!=='capture_candidate')return review(decision.reason);
   const recordedAt=await now(client);if(recordedAt>=Number(r.hold_expires_ms))return review('order_or_reservation_unavailable');
   const recorded=await client.query(`insert into vetit_payments.capture_evidence(provider,environment,account_id,provider_order_id,payment_id,body_digest,amount_minor,recorded_at_ms)
    values($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing returning payment_id`,[...params,e.provider_order_id,e.payment_id,bodyDigest,decision.amountMinor,recordedAt]);
   if(recorded.rows.length!==1)return review('payment_identifier_conflict');
   return {state:'capture_recorded_pending_order'};
  });
 }
 return Object.freeze({bind,readOrder,recordCapture});
}
