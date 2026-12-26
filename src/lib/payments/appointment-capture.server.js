// Server-only disposable Test adapter. No HTTP route, provider mutation or
// client-controlled booking/payment data. Caller must supply a trusted actor
// identity, configured merchant scope, independently authenticated Test lookup.
import {verifyRazorpayWebhook} from './razorpay-webhook.server.js';
import {validOrderAmounts} from './order-receipt.server.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const id=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'_[A-Za-z0-9]{1,96}$').test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
const fail=()=>{throw Error('Appointment payment rehearsal not confirmed');};
const review=reason=>({state:'review_required',reason});
export function createAppointmentCaptureRehearsal({enabled=false,databaseMode,configuration,pool,lookup}={}){
 if(enabled!==true||databaseMode!=='disposable-test'||configuration?.environment!=='test'||!id(configuration.accountId,'acc')||
  typeof configuration.secret!=='string'||!configuration.secret||Buffer.byteLength(configuration.secret)>512||
  typeof pool?.connect!=='function'||typeof lookup?.appointmentOrder!=='function'||typeof lookup?.payment!=='function')fail();
 const {accountId}=configuration,scope=v=>v?.provider==='razorpay'&&v.environment==='test'&&v.accountId===accountId;
 // The role has only private function execution, not direct ledger/table DML.
 // All decisions are returned only after commit; no network under DB locks.
 async function tx(work){
  const client=await pool.connect();let committed=false;
  try{
   await client.query('begin isolation level read committed');
   const {rows:[db]}=await client.query('select current_database() as name,host(inet_server_addr()) as host');
   if(!/^vetit_disposable_marketplace_[a-z0-9_]+$/.test(db?.name??'')||!['127.0.0.1','::1'].includes(db.host))fail();
   await client.query('set local role vetit_appointment_payment_worker');
   const result=await work(client);
   await client.query('commit');committed=true;return result;
  }catch(e){try{await client.query('rollback');}catch{}throw e;}finally{client.release(!committed);}
 }
 const guarded=()=>tx(async()=>null);
 const invoke=(query,params,states)=>tx(async client=>{
  const {rows:[row]}=await client.query(query,params);
  const result=row?.result;if(!states.includes(result?.state))fail();return result;
 });
 async function prepare({bookingId,customerId,revision}={}){
  if(!uuid(bookingId)||!uuid(customerId)||!positive(revision)||revision>2147483647)fail();
  const result=await invoke('select vetit_appointments.prepare_payment_intent($1,$2,$3,$4) as result',[bookingId,customerId,revision,accountId],['prepared','existing_intent','review_required']);
  if(result.state==='review_required')return review('booking_unavailable');
  if(!uuid(result.intentId)||result.receipt!=='va_'+result.intentId.replaceAll('-','')||result.currency!=='INR'||!positive(result.amountMinor))fail();
  // existing_intent is never permission to create another provider order.
  return {state:result.state,intentId:result.intentId,receipt:result.receipt,amountMinor:result.amountMinor,currency:'INR'};
 }
 async function bind({intentId,providerOrderId}={}){
  if(!uuid(intentId)||!id(providerOrderId,'order'))fail();
  await guarded();
  const receipt='va_'+intentId.replaceAll('-','');
  const order=await lookup.appointmentOrder(providerOrderId,receipt);
  if(!scope(order)||order.id!==providerOrderId||order.receipt!==receipt||order.currency!=='INR'||!validOrderAmounts(order)||order.status!=='created')return review('order_mismatch');
  const result=await invoke('select vetit_appointments.bind_payment_order($1,$2,$3,$4,$5) as result',[intentId,accountId,providerOrderId,receipt,order.amountMinor],['bound','already_bound','review_required']);
  return {state:result.state};
 }
 async function recordCapture(delivery){
  const event=verifyRazorpayWebhook({...configuration,rawBody:delivery?.rawBody,signature:delivery?.signature,eventId:delivery?.eventId});
  if(event.kind!=='payment'||event.status!=='captured')return review('not_capture');
  await guarded();
  const payment=await lookup.payment(event.paymentId);
  if(!scope(payment)||payment.id!==event.paymentId||payment.orderId!==event.providerOrderId||payment.currency!=='INR'||payment.amountMinor!==event.amountMinor||
    payment.status!=='captured'||payment.captured!==true||payment.amountRefundedMinor!==0)return review('provider_mismatch');
  const result=await invoke('select vetit_appointments.record_payment_capture($1,$2,$3,$4,$5,$6,$7) as result',
   [accountId,event.eventId,event.bodyDigest,event.providerOrderId,event.paymentId,event.amountMinor,event.occurredAt],
   ['capture_recorded','already_recorded','review_required','unknown_binding','event_conflict']);
  // Unknown or conflicting events are not acknowledged as processed. A
  // future durable inbox/orchestrator must retain/route and retry them.
  return {state:result.state};
 }
 return Object.freeze({prepare,bind,recordCapture});
}
