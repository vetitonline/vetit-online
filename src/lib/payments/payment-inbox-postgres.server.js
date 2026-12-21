// Server-only disposable Test adapter. No connection is opened by this module.
// All queries use a trusted injected PostgreSQL pool and bind values.
import {randomUUID} from 'node:crypto';

const MAX_ATTEMPTS=8,LEASE_MS=60_000;
const id=(v,prefix)=>typeof v==='string'&&new RegExp('^'+prefix+'_[A-Za-z0-9]{1,96}$').test(v);
const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const deliveryId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const safePositive=v=>Number.isSafeInteger(v)&&v>0;
const scopes=(e,s)=>e?.provider===s.provider&&e.environment===s.environment&&e.accountId===s.accountId;
const error=()=>{throw Error('Payment inbox operation not confirmed');};
const fields=['kind','status','paymentId','providerOrderId','refundId','amountMinor','currency','occurredAt'];
function project(event,scope){
 if(!scopes(event,scope)||!digest(event.bodyDigest)||!deliveryId(event.eventId)||!safePositive(event.occurredAt))error();
 const base={...scope,eventId:event.eventId,bodyDigest:event.bodyDigest,occurredAt:event.occurredAt};
 if(event.kind==='unsupported')return {...base,kind:'unsupported'};
 if(!id(event.paymentId,'pay')||!safePositive(event.amountMinor)||event.currency!=='INR')error();
 if(event.kind==='payment'&&['authorized','captured','failed'].includes(event.status)&&id(event.providerOrderId,'order'))
  return {...base,kind:event.kind,status:event.status,paymentId:event.paymentId,providerOrderId:event.providerOrderId,amountMinor:event.amountMinor,currency:'INR'};
 if(event.kind==='refund'&&['created','processed','failed'].includes(event.status)&&id(event.refundId,'rfnd'))
  return {...base,kind:event.kind,status:event.status,paymentId:event.paymentId,refundId:event.refundId,amountMinor:event.amountMinor,currency:'INR'};
 error();
}
function fromRow(row,scope){
 return project({...scope,eventId:row.first_event_id,bodyDigest:row.body_digest,occurredAt:Number(row.occurred_at),kind:row.kind,
  status:row.event_status,paymentId:row.payment_id,providerOrderId:row.provider_order_id,refundId:row.refund_id,
  amountMinor:row.amount_minor===null?null:Number(row.amount_minor),currency:row.currency},scope);
}
const scopeParams=s=>[s.provider,s.environment,s.accountId];
const whereScope='provider=$1 and environment=$2 and account_id=$3';
const clockSql='select floor(extract(epoch from clock_timestamp())*1000)::bigint as now_ms';
async function dbNow(client){
 const {rows}=await client.query(clockSql);
 const value=Number(rows[0]?.now_ms);if(!Number.isSafeInteger(value)||value<0)error();return value;
}
const allowedReasons=new Set(['order_mismatch','non_capture_event','unsupported_state','provider_mismatch','different_captured_payment','capture_already_recorded','payment_already_refunded','order_or_reservation_unavailable','refund_mismatch','non_processed_refund','refund_already_recorded','refund_limit_or_state','invalid_inbox_event','unsupported_event','unknown_order','unknown_refund']);
function decisionFor(event,result){
 if(result?.decision==='observe_only'||result?.decision==='manual_review'){
  if(!allowedReasons.has(result.reason))error();
  return [result.decision,result.reason];
 }
 if(result?.decision==='capture_candidate'&&event.kind==='payment'&&event.status==='captured'&&result.providerPaymentId===event.paymentId&&result.providerOrderId===event.providerOrderId&&result.amountMinor===event.amountMinor&&result.currency==='INR')return [result.decision,null];
 if(result?.decision==='refund_candidate'&&event.kind==='refund'&&event.status==='processed'&&result.providerPaymentId===event.paymentId&&result.providerRefundId===event.refundId&&result.amountMinor===event.amountMinor&&result.currency==='INR')return [result.decision,null];
 error();
}
export function createPostgresTestPaymentInbox({pool,enabled=false,databaseMode,environment,accountId}={}){
 if(enabled!==true||databaseMode!=='disposable-test'||environment!=='test'||!id(accountId,'acc')||typeof pool?.connect!=='function')error();
 const scope={provider:'razorpay',environment:'test',accountId};
 const params=scopeParams(scope);
 // One checked-out connection and one transaction. A commit error is ambiguous;
 // no success receipt is returned and a retry must be deduplicated by constraints.
 async function transaction(work){
  const client=await pool.connect();let completed=false;
  try{
   await client.query('begin isolation level read committed');
   const result=await work(client);
   await client.query('commit');completed=true;return result;
  }catch(e){try{await client.query('rollback');}catch{/* Do not reuse failed connection. */}throw e;}
  finally{client.release(!completed);}
 }
 async function record(input){
  const event=project(input,scope);
  return transaction(async client=>{
   const now=await dbNow(client);
   const insertion=await client.query(`insert into vetit_payments.events
    (provider,environment,account_id,body_digest,first_event_id,occurred_at,kind,event_status,payment_id,provider_order_id,refund_id,amount_minor,currency,received_at_ms,available_at_ms)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14)
    on conflict(provider,environment,account_id,body_digest) do nothing returning body_digest`,
    [...params,event.bodyDigest,event.eventId,event.occurredAt,event.kind,event.status??null,event.paymentId??null,event.providerOrderId??null,event.refundId??null,event.amountMinor??null,event.currency??null,now]);
   const {rows:[stored]}=await client.query(`select * from vetit_payments.events where ${whereScope} and body_digest=$4`,[...params,event.bodyDigest]);
   if(!stored)error();
   const canonical=fromRow(stored,scope);
   if(fields.some(field=>canonical[field]!==event[field]))error();
   await client.query(`insert into vetit_payments.deliveries(provider,environment,account_id,event_id,body_digest)
    values($1,$2,$3,$4,$5) on conflict(provider,environment,account_id,event_id) do nothing`,[...params,event.eventId,event.bodyDigest]);
   const {rows:[alias]}=await client.query(`select body_digest from vetit_payments.deliveries where ${whereScope} and event_id=$4`,[...params,event.eventId]);
   // A conflicting ID rolls back even a newly inserted canonical event.
   if(alias?.body_digest!==event.bodyDigest)error();
   return {state:insertion.rows.length===1?'stored':'duplicate',...scope,eventId:canonical.eventId,bodyDigest:canonical.bodyDigest};
  });
 }
 async function claim(){
  return transaction(async client=>{
   const now=await dbNow(client);
   // Exhaust an abandoned final lease. No new work is granted after the cap.
   await client.query(`with expired as (
      select body_digest from vetit_payments.events where ${whereScope} and work_state='leased' and lease_until_ms<=$4 and attempt_count>=$5
      order by lease_until_ms,body_digest limit 25 for update skip locked
     ) update vetit_payments.events set work_state='exhausted',lease_token=null,lease_until_ms=null,completed_at_ms=$4
     where ${whereScope} and body_digest in (select body_digest from expired)`,[...params,now,MAX_ATTEMPTS]);
   const {rows:[row]}=await client.query(`select * from vetit_payments.events where ${whereScope} and attempt_count<$5
    and ((work_state='pending' and available_at_ms<=$4) or (work_state='leased' and lease_until_ms<=$4))
    order by received_at_ms,body_digest limit 1 for update skip locked`,[...params,now,MAX_ATTEMPTS]);
   if(!row)return null;
   const token=randomUUID(),until=now+LEASE_MS;
   const result=await client.query(`update vetit_payments.events set work_state='leased',lease_token=$5,lease_until_ms=$6,attempt_count=attempt_count+1
     where ${whereScope} and body_digest=$4 returning *`,[...params,row.body_digest,token,until]);
   if(result.rows.length!==1)error();
   return {event:Object.freeze(fromRow(result.rows[0],scope)),token,attempt:Number(result.rows[0].attempt_count),expiresAtMs:until};
  });
 }
 function leaseParams(claimed){
  if(!claimed||!scopes(claimed.event,scope)||!digest(claimed.event.bodyDigest)||typeof claimed.token!=='string'||!/^[0-9a-f-]{36}$/.test(claimed.token)||
   !Number.isSafeInteger(claimed.attempt)||claimed.attempt<1||claimed.attempt>MAX_ATTEMPTS)error();
  return [...params,claimed.event.bodyDigest,claimed.token,claimed.attempt];
 }
 async function finish(claimed,result){
  const inputs=leaseParams(claimed);
  return transaction(async client=>{
   let now=await dbNow(client);
   const {rows:[row]}=await client.query(`select * from vetit_payments.events where ${whereScope} and body_digest=$4
      and lease_token=$5 and attempt_count=$6 and work_state='leased' and lease_until_ms>$7 for update`,[...inputs,now]);
   if(!row)error();
   now=await dbNow(client);if(Number(row.lease_until_ms)<=now)error();
   const [decision,reason]=decisionFor(fromRow(row,scope),result);
   const done=await client.query(`update vetit_payments.events set work_state='assessed',decision=$8,reason=$9,completed_at_ms=$7,lease_token=null,lease_until_ms=null
      where ${whereScope} and body_digest=$4 and lease_token=$5 and attempt_count=$6 and work_state='leased' returning body_digest`,[...inputs,now,decision,reason]);
   if(done.rows.length!==1)error();
   return {state:'assessed',decision};
  });
 }
 async function retry(claimed){
  const inputs=leaseParams(claimed);
  return transaction(async client=>{
   const {rows:[row]}=await client.query(`select lease_until_ms from vetit_payments.events where ${whereScope} and body_digest=$4 and lease_token=$5 and attempt_count=$6 and work_state='leased' for update`,inputs);
   const now=await dbNow(client);
   if(!row||Number(row.lease_until_ms)<=now)error();
   const exhausted=claimed.attempt>=MAX_ATTEMPTS,next=now+Math.min(300_000,1000*2**claimed.attempt);
   const done=await client.query(`update vetit_payments.events set work_state=$8,available_at_ms=$9,completed_at_ms=$10,lease_token=null,lease_until_ms=null
    where ${whereScope} and body_digest=$4 and lease_token=$5 and attempt_count=$6 and work_state='leased' and lease_until_ms>$7 returning body_digest`,
    [...inputs,now,exhausted?'exhausted':'pending',next,exhausted?now:null]);
   if(done.rows.length!==1)error();
   return {state:exhausted?'exhausted':'pending'};
  });
 }
 return Object.freeze({record,claim,finish,retry});
}
