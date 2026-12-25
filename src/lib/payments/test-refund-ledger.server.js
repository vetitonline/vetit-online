// Disposable Test ledger for approved requests and independently verified refunds.
// No provider mutation, client endpoint, stock return, cancellation or settlement.
import {assessRefundEvent} from './payment-reconciliation.server.js';
const id=(v,prefix)=>typeof v==='string'&&new RegExp('^'+prefix+'_[A-Za-z0-9]{1,96}$').test(v);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const money=v=>Number.isSafeInteger(v)&&v>=0;
const positive=v=>money(v)&&v>0;
const fail=()=>{throw Error('Test refund ledger operation not confirmed');};
const review=reason=>({state:'manual_review',reason});
const where='provider=$1 and environment=$2 and account_id=$3';
const reasons=new Set(['customer_cancellation','return_approved','payment_recovery','price_adjustment']);
export function createTestRefundLedger({pool,enabled=false,databaseMode,environment,accountId,lookup}={}){
 if(enabled!==true||databaseMode!=='disposable-test'||environment!=='test'||!id(accountId,'acc')||
   typeof pool?.connect!=='function'||typeof lookup?.payment!=='function'||typeof lookup?.refund!=='function')fail();
 const scope={provider:'razorpay',environment:'test',accountId},params=['razorpay','test',accountId];
 const scoped=v=>v?.provider===scope.provider&&v.environment===scope.environment&&v.accountId===scope.accountId;
 async function tx(work){
  const client=await pool.connect();let committed=false;
  try{
   await client.query('begin isolation level read committed');
   const {rows:[db]}=await client.query('select current_database() as database_name, host(inet_server_addr()) as host');
   if(db?.database_name!=='vetit_payment_inbox_scratch'||db.host!=='127.0.0.1')fail();
   const result=await work(client);await client.query('commit');committed=true;return result;
  }catch(e){try{await client.query('rollback');}catch{}throw e;}finally{client.release(!committed);}
 }
 async function now(client){
  const {rows:[r]}=await client.query('select floor(extract(epoch from clock_timestamp())*1000)::bigint as now_ms');
  const n=Number(r?.now_ms);if(!money(n))fail();return n;
 }
 async function capture(client,identifier,byPayment=false){
  // Same capture lock as order confirmation. Serializes pending refund budget,
  // provider binding and processed evidence, as well as recovery versus order.
  const selector=byPayment?'payment_id':'provider_order_id';
  let {rows:[c]}=await client.query(`select * from vetit_payments.capture_evidence where ${where} and ${selector}=$4 for update`,[...params,identifier]);
  const unconfirmed=!c;
  if(unconfirmed){
   ({rows:[c]}=await client.query(`select * from vetit_payments.unconfirmed_capture_observations where ${where} and ${selector}=$4 for update`,[...params,identifier]));
   if(!c)return null;
  }
  const key=[...params,c.provider_order_id];
  const {rows:[b]}=await client.query(`select * from vetit_payments.checkout_bindings where ${where} and provider_order_id=$4`,key);
  const {rows:[receipt]}=await client.query(`select * from vetit_payments.order_receipts where ${where} and provider_order_id=$4`,key);
  if(!id(c.payment_id,'pay')||!positive(Number(c.amount_minor)))fail();
  if(unconfirmed?(b||receipt||!uuid(c.hold_attempt)):
      (!b||Number(c.amount_minor)!==Number(b.total_minor)||(receipt&&(!uuid(receipt.order_id)||receipt.hold_attempt!==b.hold_attempt))))fail();
  const {rows:requests}=await client.query(`select * from vetit_payments.refund_requests where ${where} and provider_order_id=$4`,key);
  let reserved=0,processed=0;
  for(const r of requests){
   const amount=Number(r.amount_minor);if(!positive(amount)||r.capture_kind!==(unconfirmed?'unconfirmed':'bound'))fail();
   reserved+=amount;if(r.state==='processed')processed+=amount;
   if(!money(reserved)||!money(processed)||reserved>Number(c.amount_minor))fail();
  }
  return {c,b,receipt,requests,reserved,processed,total:Number(c.amount_minor),unconfirmed};
 }
 async function request(client,requestId){
  const {rows:[r]}=await client.query(`select * from vetit_payments.refund_requests where ${where} and request_id=$4`,[...params,requestId]);return r;
 }
 const refundMatches=(v,c,r,refundId)=>scoped(v)&&v.id===refundId&&v.paymentId===c.payment_id&&v.currency==='INR'&&
   v.amountMinor===Number(r.amount_minor)&&['pending','processed'].includes(v.status);
 // Internal approved request ID, NOT a public customer/seller command. Authorize
 // reason and amount upstream; no new request or provider call on replay.
 async function reserve({providerOrderId,requestId,amountMinor,reason}){
  if(!id(providerOrderId,'order')||!uuid(requestId)||!positive(amountMinor)||!reasons.has(reason))fail();
  return tx(async client=>{
   const s=await capture(client,providerOrderId);if(!s)return review('capture_not_recorded');
   const existing=await request(client,requestId);
   if(existing){
    if(existing.provider_order_id!==providerOrderId||Number(existing.amount_minor)!==amountMinor||existing.reason!==reason||
       existing.capture_kind!==(s.unconfirmed?'unconfirmed':'bound'))fail();
    return {state:'already_reserved',requestId};
   }
   // An unplaced captured checkout can only reserve full payment recovery.
   // A recovery reservation permanently blocks automatic order confirmation.
   if(!s.receipt?(reason!=='payment_recovery'||amountMinor!==s.total):reason==='payment_recovery')return review('refund_reason_or_order_state');
   const {rows:[cancel]}=await client.query(`select * from vetit_payments.cancellation_requests where ${where} and provider_order_id=$4`,[...params,providerOrderId]);
   if(reason==='customer_cancellation'){
    if(!cancel||cancel.state!=='awaiting_refund'||cancel.request_id!==requestId||cancel.order_id!==s.receipt?.order_id||amountMinor!==s.total)
     return review('approved_cancellation_required');
   }else if(cancel)return review('approved_cancellation_required');
   const {rows:returns}=await client.query(`select * from vetit_payments.return_requests where ${where} and provider_order_id=$4`,[...params,providerOrderId]);
   if(reason!=='return_approved'&&returns.some(r=>r.request_id===requestId))return review('inspected_return_required');
   if(reason==='return_approved'){
    const r=returns.find(x=>x.request_id===requestId);
    if(!r||r.state!=='inspected'||r.order_id!==s.receipt?.order_id||Number(r.refund_minor)!==amountMinor)return review('inspected_return_required');
   }
   // Preserve monetary commitments already approved for other item returns.
   const held=returns.filter(r=>r.request_id!==requestId||reason!=='return_approved')
    .filter(r=>!s.requests.some(f=>f.request_id===r.request_id&&f.reason==='return_approved'))
    .reduce((sum,r)=>sum+Number(r.refund_minor),0);
   if(!money(held)||amountMinor>s.total-s.reserved-held)return review('refund_budget_unavailable');
   const inserted=await client.query(`insert into vetit_payments.refund_requests(provider,environment,account_id,request_id,provider_order_id,amount_minor,reason,state,reserved_at_ms,capture_kind)
    values($1,$2,$3,$4,$5,$6,$7,'reserved',$8,$9) on conflict do nothing returning request_id`,
    [...params,requestId,providerOrderId,amountMinor,reason,await now(client),s.unconfirmed?'unconfirmed':'bound']);
   if(inserted.rows.length!==1)fail();
   return {state:'reserved',requestId};
  });
 }
 async function bindProviderRefund({requestId,providerRefundId}){
  if(!uuid(requestId)||!id(providerRefundId,'rfnd'))fail();
  const first=await tx(async client=>{
   const r=await request(client,requestId);if(!r)return null;
   const s=await capture(client,r.provider_order_id);if(!s)fail();
   return {s,r:s.requests.find(x=>x.request_id===requestId)};
  });
  if(!first?.r)return review('unknown_refund_request');
  if(first.r.provider_refund_id===providerRefundId)return {state:'already_bound',requestId};
  if(first.r.state!=='reserved'||first.r.provider_refund_id!==null)return review('refund_identifier_conflict');
  // Only GET existing provider refund; no refund creation/retry.
  const verified=await lookup.refund(first.s.c.payment_id,providerRefundId);
  return tx(async client=>{
   const s=await capture(client,first.r.provider_order_id);if(!s)fail();
   const r=s.requests.find(x=>x.request_id===requestId);if(!r)fail();
   if(!refundMatches(verified,s.c,r,providerRefundId))return review('provider_refund_mismatch');
   if(r.provider_refund_id===providerRefundId)return {state:'already_bound',requestId};
   if(r.state!=='reserved'||r.provider_refund_id!==null)return review('refund_identifier_conflict');
   const {rows:[other]}=await client.query(`select request_id from vetit_payments.refund_requests where ${where} and provider_refund_id=$4`,[...params,providerRefundId]);
   if(other)return review('refund_identifier_conflict');
   const result=await client.query(`update vetit_payments.refund_requests set provider_refund_id=$5,state='pending'
    where ${where} and request_id=$4 and state='reserved' returning request_id`,[...params,requestId,providerRefundId]);
   if(result.rows.length!==1)fail();
   return {state:'bound',requestId};
  });
 }
 function workerRecord(s,r){
  return {order:{...scope,marketCode:'IN',currency:'INR',totalMinor:s.total,capturedPaymentId:s.c.payment_id,
   paymentState:s.processed===s.total?'refunded':s.processed>0?'partially_refunded':'captured',refundedMinor:s.processed},
   refund:{...scope,paymentId:s.c.payment_id,providerRefundId:r.provider_refund_id,currency:'INR',amountMinor:Number(r.amount_minor),state:r.state}};
 }
 async function readRefund(key){
  if(!scoped(key)||!id(key.paymentId,'pay')||!id(key.providerRefundId,'rfnd'))return null;
  return tx(async client=>{
   const s=await capture(client,key.paymentId,true);if(!s)return null;
   const r=s.requests.find(x=>x.provider_refund_id===key.providerRefundId);return r?workerRecord(s,r):null;
  });
 }
 async function event(client,bodyDigest){
  const {rows:[e]}=await client.query(`select * from vetit_payments.events where ${where} and body_digest=$4 for update`,[...params,bodyDigest]);
  return e?.work_state==='assessed'&&e.decision==='refund_candidate'&&e.kind==='refund'&&e.event_status==='processed'&&
   id(e.payment_id,'pay')&&id(e.refund_id,'rfnd')&&e.currency==='INR'&&positive(Number(e.amount_minor))?e:null;
 }
 async function recordRefund(bodyDigest){
  if(!digest(bodyDigest))fail();
  const first=await tx(client=>event(client,bodyDigest));if(!first)return review('not_assessed_refund');
  const verified=await lookup.refund(first.payment_id,first.refund_id);
  const payment=await lookup.payment(first.payment_id);
  return tx(async client=>{
   const e=await event(client,bodyDigest);
   if(!e||['payment_id','refund_id','amount_minor','currency'].some(k=>String(e[k])!==String(first[k])))return review('event_changed');
   const s=await capture(client,e.payment_id,true);if(!s)return review('capture_not_recorded');
   const r=s.requests.find(x=>x.provider_refund_id===e.refund_id);if(!r)return review('unknown_refund_request');
   const decision=assessRefundEvent({event:{...scope,kind:'refund',status:'processed',paymentId:e.payment_id,refundId:e.refund_id,
    amountMinor:Number(e.amount_minor),currency:e.currency},...workerRecord(s,r),providerRefund:verified});
   if(decision.reason==='refund_already_recorded')return {state:'already_recorded'};
   if(decision.decision!=='refund_candidate')return review(decision.reason);
   const totalAfter=s.processed+decision.amountMinor;
   if(!scoped(payment)||payment.id!==e.payment_id||payment.orderId!==s.c.provider_order_id||payment.currency!=='INR'||
     payment.amountMinor!==s.total||payment.captured!==true||!['captured','refunded'].includes(payment.status)||
     !money(payment.amountRefundedMinor)||payment.amountRefundedMinor<totalAfter||payment.amountRefundedMinor>s.total||
     (payment.status==='refunded'&&payment.amountRefundedMinor!==s.total)||
     (s.unconfirmed&&(payment.status!=='refunded'||payment.amountRefundedMinor!==s.total||totalAfter!==s.total)))return review('provider_refund_total_mismatch');
   const done=await client.query(`update vetit_payments.refund_requests set state='processed',body_digest=$5,processed_at_ms=$6,provider_refunded_minor=$7
    where ${where} and request_id=$4 and state='pending' returning request_id`,[...params,r.request_id,bodyDigest,await now(client),payment.amountRefundedMinor]);
   if(done.rows.length!==1)fail();
   // Public commerce baseline has no partially_refunded payment status.
   // Only the full, reconciled amount updates the Test payment row; order,
   // fulfilment, stock and returns are independent guarded workflows.
   if(s.receipt&&totalAfter===s.total){
    const result=await client.query(`update public.payments set status='refunded',updated_at=clock_timestamp()
     where order_id=$1 and customer_profile_id=$2 and provider='razorpay' and provider_payment_reference=$3
     and amount_minor=$4 and currency_code='INR' and status='captured' returning id`,[s.receipt.order_id,s.b.buyer_id,e.payment_id,s.total]);
    if(result.rows.length!==1)fail();
   }
   return {state:totalAfter===s.total?'full_refund_recorded':'partial_refund_recorded',refundedMinor:totalAfter,
    reconciliationRequired:payment.amountRefundedMinor!==totalAfter};
  });
 }
 return Object.freeze({reserve,bindProviderRefund,readRefund,recordRefund});
}
