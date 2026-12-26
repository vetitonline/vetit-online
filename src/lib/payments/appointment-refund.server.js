// Server-only isolated Test rehearsal. No API route, refund creation, void,
// transfer, bank-settlement claim or customer/seller authority. Provision the
// reviewer and worker roles independently before any real integration.
import {verifyRazorpayWebhook} from './razorpay-webhook.server.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const id=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'_[A-Za-z0-9]{1,96}$').test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
const nonnegative=v=>Number.isSafeInteger(v)&&v>=0;
const fail=()=>{throw Error('Appointment refund rehearsal not confirmed');};
const review=reason=>({state:'review_required',reason});
export function createAppointmentRefundRehearsal({enabled=false,databaseMode,configuration,reviewerPool,workerPool,lookup}={}){
 if(enabled!==true||databaseMode!=='disposable-test'||configuration?.environment!=='test'||!id(configuration.accountId,'acc')||
  typeof configuration.secret!=='string'||!configuration.secret||Buffer.byteLength(configuration.secret)>512||
  typeof reviewerPool?.connect!=='function'||typeof workerPool?.connect!=='function'||typeof lookup?.refund!=='function'||typeof lookup?.payment!=='function')fail();
 const {accountId}=configuration,scope=v=>v?.provider==='razorpay'&&v.environment==='test'&&v.accountId===accountId;
 async function tx(reviewer,work){
  const client=await (reviewer?reviewerPool:workerPool).connect();let committed=false;
  try{
   await client.query('begin isolation level read committed');
   const {rows:[db]}=await client.query('select current_database() as name,host(inet_server_addr()) as host');
   if(!/^vetit_disposable_marketplace_[a-z0-9_]+$/.test(db?.name??'')||!['127.0.0.1','::1'].includes(db.host))fail();
   await client.query(reviewer?'set local role vetit_appointment_refund_reviewer':'set local role vetit_appointment_refund_worker');
   const result=await work(client);await client.query('commit');committed=true;return result;
  }catch(e){try{await client.query('rollback');}catch{}throw e;}finally{client.release(!committed);}
 }
 const guarded=()=>tx(false,async()=>null);
 const invoke=(reviewer,query,params,states)=>tx(reviewer,async client=>{
  const {rows:[row]}=await client.query(query,params);
  if(!states.includes(row?.result?.state))fail();return row.result;
 });
 // Internal verified staff identity and exact reviewed amount only. The
 // resulting reservation is NOT permission to create or retry a refund.
 async function reserve({bookingId,revision,reviewerId,amountMinor}={}){
  if(!uuid(bookingId)||!uuid(reviewerId)||!positive(revision)||revision>2147483647||!positive(amountMinor))fail();
  const r=await invoke(true,'select vetit_appointments.reserve_refund_intent($1,$2,$3,$4,$5) as result',
   [bookingId,revision,reviewerId,accountId,amountMinor],['reserved','existing_intent','review_required']);
  if(r.state==='review_required')return review('cancellation_review_unavailable');
  if(!uuid(r.intentId)||!id(r.paymentId,'pay')||r.amountMinor!==amountMinor||r.currency!=='INR')fail();
  return {state:r.state,intentId:r.intentId,paymentId:r.paymentId,amountMinor:r.amountMinor,currency:'INR'};
 }
 async function bind({intentId,paymentId,providerRefundId}={}){
  if(!uuid(intentId)||!id(paymentId,'pay')||!id(providerRefundId,'rfnd'))fail();
  await guarded();
  const r=await lookup.refund(paymentId,providerRefundId);
  if(!scope(r)||r.id!==providerRefundId||r.paymentId!==paymentId||r.currency!=='INR'||!positive(r.amountMinor)||!['pending','processed'].includes(r.status))return review('provider_refund_mismatch');
  const result=await invoke(false,'select vetit_appointments.bind_refund_evidence($1,$2,$3,$4,$5) as result',
   [intentId,accountId,paymentId,providerRefundId,r.amountMinor],['bound','already_bound','review_required']);
  return {state:result.state};
 }
 async function recordRefund(delivery){
  const e=verifyRazorpayWebhook({...configuration,rawBody:delivery?.rawBody,signature:delivery?.signature,eventId:delivery?.eventId});
  if(e.kind!=='refund'||e.status!=='processed')return review('not_processed_refund');
  await guarded();
  // Both GET lookups must match the signed event and configured Test scope.
  // Fresh aggregate refund amount can detect an additional/unknown refund.
  const r=await lookup.refund(e.paymentId,e.refundId);
  if(!scope(r)||r.id!==e.refundId||r.paymentId!==e.paymentId||r.currency!=='INR'||r.amountMinor!==e.amountMinor||r.status!=='processed')return review('provider_refund_mismatch');
  const p=await lookup.payment(e.paymentId);
  if(!scope(p)||p.id!==e.paymentId||!id(p.orderId,'order')||p.currency!=='INR'||!positive(p.amountMinor)||!nonnegative(p.amountRefundedMinor)||p.amountRefundedMinor>p.amountMinor||p.captured!==true||
     !(p.status==='captured'&&p.amountRefundedMinor<p.amountMinor||p.status==='refunded'&&p.amountRefundedMinor===p.amountMinor))return review('provider_payment_mismatch');
  const result=await invoke(false,'select vetit_appointments.record_refund_evidence($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as result',
   [accountId,e.eventId,e.bodyDigest,p.orderId,e.paymentId,e.refundId,e.amountMinor,p.amountMinor,p.amountRefundedMinor,e.occurredAt],
   ['refund_recorded','already_recorded','review_required','unknown_capture','event_conflict']);
  return {state:result.state};
 }
 return Object.freeze({reserve,bind,recordRefund});
}
