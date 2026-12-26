// Disposable-only server intake and one-event worker. No HTTP route,
// provider POST/capture/refund, scheduler, or payment configuration activation.
import {acceptRazorpayTestEvent} from './webhook-intake.server.js';
import {validOrderAmounts} from './order-receipt.server.js';
const id=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'_[A-Za-z0-9]{1,96}$').test(v);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
const nonnegative=v=>Number.isSafeInteger(v)&&v>=0;
const fail=()=>{throw Error('Appointment payment inbox operation not confirmed');};
export function createAppointmentPaymentInbox({enabled=false,databaseMode,configuration,intakePool,workerPool,lookup}={}){
 if(enabled!==true||databaseMode!=='disposable-test'||configuration?.environment!=='test'||!id(configuration.accountId,'acc')||
  typeof configuration.secret!=='string'||!configuration.secret||Buffer.byteLength(configuration.secret)>512||
  typeof intakePool?.connect!=='function'||typeof workerPool?.connect!=='function'||typeof lookup?.payment!=='function'||typeof lookup?.refund!=='function'||typeof lookup?.appointmentOrderCandidate!=='function')fail();
 const {accountId}=configuration,scope=v=>v?.provider==='razorpay'&&v.environment==='test'&&v.accountId===accountId;
 async function tx(intake,work){
  const client=await (intake?intakePool:workerPool).connect();let committed=false;
  try{
   await client.query('begin isolation level read committed');
   const {rows:[db]}=await client.query('select current_database() as name,host(inet_server_addr()) as host');
   if(!/^vetit_disposable_marketplace_[a-z0-9_]+$/.test(db?.name??'')||!['127.0.0.1','::1'].includes(db.host))fail();
   await client.query(intake?'set local role vetit_appointment_inbox_intake':'set local role vetit_appointment_inbox_worker');
   const result=await work(client);await client.query('commit');committed=true;return result;
  }catch(e){try{await client.query('rollback');}catch{}throw e;}finally{client.release(!committed);}
 }
 const invoke=(intake,query,params,states)=>tx(intake,async client=>{
  const {rows:[row]}=await client.query(query,params);if(!states.includes(row?.result?.state))fail();return row.result;
 });
 // Raw signatures verified before the DB can acknowledge a durable receipt.
 // Only normalized fields/digest/alias are persisted; no raw body or secret.
 async function accept(delivery){
  return acceptRazorpayTestEvent({configuration,delivery,inbox:{record:e=>invoke(true,'select vetit_appointments.store_payment_event($1::jsonb) as result',[JSON.stringify(e)],['stored','duplicate'])}});
 }
 function validateClaim(c){
  const e=c?.event;
  if(!uuid(c?.token)||!Number.isSafeInteger(c.attempt)||c.attempt<1||c.attempt>8||typeof c.bindingKnown!=='boolean'||!scope(e)||!digest(e.bodyDigest)||typeof e.eventId!=='string'||! /^[A-Za-z0-9_-]{1,128}$/.test(e.eventId)||!positive(e.occurredAt))fail();
  if(e.kind==='unsupported')return e;
  if(!id(e.paymentId,'pay')||!positive(e.amountMinor)||e.currency!=='INR')fail();
  if(e.kind==='payment'&&['authorized','captured','failed'].includes(e.status)&&id(e.providerOrderId,'order'))return e;
  if(e.kind==='refund'&&['created','processed','failed'].includes(e.status)&&id(e.refundId,'rfnd'))return e;
  fail();
 }
 function projectPayment(p){
  if(!scope(p)||!id(p.id,'pay')||!id(p.orderId,'order')||p.currency!=='INR'||!positive(p.amountMinor)||!nonnegative(p.amountRefundedMinor)||p.amountRefundedMinor>p.amountMinor||typeof p.captured!=='boolean'||!['created','authorized','captured','refunded','failed'].includes(p.status))return null;
  const {provider,environment,accountId,id:paymentId,orderId,currency,amountMinor,amountRefundedMinor,status,captured}=p;
  return {provider,environment,accountId,id:paymentId,orderId,currency,amountMinor,amountRefundedMinor,status,captured};
 }
 function projectRefund(r){
  if(!scope(r)||!id(r.id,'rfnd')||!id(r.paymentId,'pay')||r.currency!=='INR'||!positive(r.amountMinor)||!['pending','processed','failed'].includes(r.status))return null;
  const {provider,environment,accountId,id:refundId,paymentId,currency,amountMinor,status}=r;
  return {provider,environment,accountId,id:refundId,paymentId,currency,amountMinor,status};
 }
 function projectOrder(r){
  if(!scope(r)||!id(r.id,'order')||typeof r.receipt!=='string'||!/^va_[a-f0-9]{32}$/.test(r.receipt)||r.currency!=='INR'||!validOrderAmounts(r))return null;
  const {provider,environment,accountId,id:orderId,receipt,currency,amountMinor,paidMinor,dueMinor,attempts,status}=r;
  return {provider,environment,accountId,id:orderId,receipt,currency,amountMinor,paidMinor,dueMinor,attempts,status};
 }
 async function runOne(){
  const claim=await invoke(false,'select vetit_appointments.claim_payment_event($1) as result',[accountId],['idle','claimed']);
  if(claim.state==='idle')return {state:'idle'};
  const e=validateClaim(claim),lease=[accountId,e.bodyDigest,claim.token,claim.attempt];
  let payment=null,refund=null,order=null;
  try{
   if(e.kind==='payment'&&e.status==='captured'){
    payment=projectPayment(await lookup.payment(e.paymentId));
    if(!claim.bindingKnown&&payment?.id===e.paymentId&&payment.orderId===e.providerOrderId&&payment.amountMinor===e.amountMinor&&payment.status==='captured'&&payment.captured===true&&payment.amountRefundedMinor===0)
     order=projectOrder(await lookup.appointmentOrderCandidate(e.providerOrderId));
   }else if(e.kind==='refund'&&e.status==='processed'){
    refund=projectRefund(await lookup.refund(e.paymentId,e.refundId));
    if(refund?.id===e.refundId&&refund.paymentId===e.paymentId&&refund.amountMinor===e.amountMinor&&refund.status==='processed')payment=projectPayment(await lookup.payment(e.paymentId));
   }
  }catch{
   const result=await invoke(false,'select vetit_appointments.retry_payment_event($1,$2,$3,$4) as result',lease,['pending','exhausted']);
   return {state:result.state};
  }
  // Do not catch a failed/uncertain finish commit and resend it. The expiring
  // durable lease is the only recovery path; ledger/notice/outcome are atomic.
  const result=await invoke(false,'select vetit_appointments.finish_payment_event($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb) as result',
   [...lease,payment===null?null:JSON.stringify(payment),refund===null?null:JSON.stringify(refund),order===null?null:JSON.stringify(order)],['processed','observed','review_required']);
  return {state:result.state,outcome:result.outcome};
 }
 return Object.freeze({accept,runOne});
}
