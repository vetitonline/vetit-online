// Private, disposable Test-only recovery. Never creates/retries an order,
// binds a payable checkout, issues a refund, or releases/consumes stock.
import {testOrderReceipt,validOrderAmounts} from './order-receipt.server.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const id=(v,prefix)=>typeof v==='string'&&new RegExp('^'+prefix+'_[A-Za-z0-9]{1,96}$').test(v);
const manual=reason=>({state:'manual_review',reason});
export function createTestUnconfirmedOrderRecovery({pool,lookup,enabled=false,environment,databaseMode,accountId}={}){
 if(!enabled)return Object.freeze({observe:async()=>({state:'disabled'}),recordCapture:async()=>({state:'disabled'})});
 if(environment!=='test'||databaseMode!=='disposable-test'||!id(accountId,'acc')||typeof pool?.connect!=='function'||typeof lookup?.orderByReceipt!=='function')
  throw Error('Disposable Test payment recovery configuration required.');
 async function tx(work){
  let client,begun=false,committing=false,committed=false,discard=false;
  try{
   client=await pool.connect();
   const {rows:[target]}=await client.query("select current_database() as name, host(inet_server_addr()) as host");
   if(target?.name!=='vetit_payment_inbox_scratch'||target.host!=='127.0.0.1')throw Error();
   await client.query('begin isolation level read committed');begun=true;
   await client.query("set local lock_timeout='2s'");
   await client.query("set local statement_timeout='5s'");
   await client.query("set local idle_in_transaction_session_timeout='8s'");
   const value=await work(client);
   committing=true;await client.query('commit');committed=true;return{state:'committed',value};
  }catch{
   if(begun&&!committed)try{await client.query('rollback');}catch{discard=true;}
   if(committing){discard=true;return{state:'uncertain',reason:'commit_not_confirmed'};}
   if(!begun)discard=true;
   return manual('observation_transaction_unavailable');
  }finally{if(client)try{client.release(discard);}catch{/* Preserve result. */}}
 }
 async function unresolved(client,attempt){
  const {rows}=await client.query(`select i.receipt,i.total_minor
    from vetit_payments.checkout_intents i join vetit_payments.expired_hold_reviews r using(hold_attempt)
    join vetit_stock.authoritative_holds h on h.attempt=i.hold_attempt
    where i.hold_attempt=$1 and i.account_id=$2 and i.buyer_id=h.buyer
    and r.reason='provider_order_unconfirmed' and h.released_at is null and h.consumed_order_id is null
    and h.expires_at<=clock_timestamp()
    and not exists(select 1 from vetit_payments.checkout_bindings b where b.hold_attempt=h.attempt::text)`,[attempt,accountId]);
  if(rows.length!==1)return null;
  const amount=Number(rows[0].total_minor);
  return rows[0].receipt===testOrderReceipt(attempt)&&Number.isSafeInteger(amount)&&amount>0?{receipt:rows[0].receipt,amount}:null;
 }
 async function observe(holdAttempt){
  if(!uuid(holdAttempt))return manual('invalid_intent');
  const first=await tx(client=>unresolved(client,holdAttempt));
  if(first.state!=='committed')return first;
  if(!first.value)return manual('unconfirmed_intent_unavailable');
  const {receipt,amount}=first.value;
  // Fetch only after the first transaction ends. The trusted Test lookup
  // scopes credentials to the configured account and independently verifies
  // a single exact receipt candidate. No response authorizes creation.
  let found;
  try{found=await lookup.orderByReceipt(receipt);}catch{return manual('provider_lookup_unavailable');}
  if(found?.state==='not_observed')return manual('provider_order_not_observed');
  if(found?.state==='ambiguous')return manual('provider_order_ambiguous');
  const o=found?.order?{...found.order}:null;
  if(found?.state!=='candidate'||o?.provider!=='razorpay'||o.environment!=='test'||o.accountId!==accountId||
     !id(o.id,'order')||o.receipt!==receipt||o.currency!=='INR'||o.amountMinor!==amount||!validOrderAmounts(o))return manual('provider_order_mismatch');
  const result=await tx(async client=>{
   // A fresh hold lock before rechecking prevents reasoning from the
   // pre-lookup snapshot after a concurrent release/binding.
   const locked=await client.query('select attempt from vetit_stock.authoritative_holds where attempt=$1 for update',[holdAttempt]);
   if(locked.rows.length!==1)return 'unconfirmed_intent_unavailable';
   const current=await unresolved(client,holdAttempt);
   if(!current||current.receipt!==receipt||current.amount!==amount)return 'unconfirmed_intent_unavailable';
   const {rows}=await client.query(`insert into vetit_payments.unconfirmed_order_observations
      (hold_attempt,account_id,receipt,provider_order_id,amount_minor,paid_minor,due_minor,attempts,status)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing returning hold_attempt`,
    [holdAttempt,accountId,receipt,o.id,amount,o.paidMinor,o.dueMinor,o.attempts,o.status]);
   if(rows.length===1)return 'order_observed_review_required';
   const existing=await client.query('select provider_order_id,account_id,receipt,amount_minor from vetit_payments.unconfirmed_order_observations where hold_attempt=$1',[holdAttempt]);
   const prior=existing.rows[0];
   return existing.rows.length===1&&prior.provider_order_id===o.id&&prior.account_id===accountId&&prior.receipt===receipt&&Number(prior.amount_minor)===amount
     ?'order_already_observed_review_required':'conflicting_order_observation';
  });
  if(result.state!=='committed')return result;
  return manual(result.value);
 }
 // A capture associated with an order whose creation acknowledgement was
 // lost must remain recovery-only. The original observation, assessed signed
 // event, and fresh independent order/payment reads must all agree. The
 // normal binding/capture ledger is intentionally not written by this path.
 async function captureCandidate(client,bodyDigest){
  const {rows}=await client.query(`select o.hold_attempt,o.receipt,o.provider_order_id,e.payment_id,e.amount_minor
    from vetit_payments.events e join vetit_payments.unconfirmed_order_observations o
      on o.account_id=e.account_id and o.provider_order_id=e.provider_order_id and o.amount_minor=e.amount_minor
    join vetit_payments.checkout_intents i on i.hold_attempt=o.hold_attempt
    join vetit_stock.authoritative_holds h on h.attempt=i.hold_attempt and h.buyer=i.buyer_id
    where e.provider='razorpay' and e.environment='test' and e.account_id=$1 and e.body_digest=$2
      and e.work_state='assessed' and e.decision='manual_review' and e.reason='unknown_order'
      and e.kind='payment' and e.event_status='captured' and e.currency='INR'
      and i.account_id=o.account_id and i.receipt=o.receipt and i.total_minor=o.amount_minor
      and h.released_at is null and h.consumed_order_id is null and h.expires_at<=clock_timestamp()
      and not exists(select 1 from vetit_payments.checkout_bindings b where b.hold_attempt=h.attempt::text)`,[accountId,bodyDigest]);
  if(rows.length!==1)return null;
  const r=rows[0],amount=Number(r.amount_minor);
  return uuid(r.hold_attempt)&&r.receipt===testOrderReceipt(r.hold_attempt)&&id(r.provider_order_id,'order')&&id(r.payment_id,'pay')&&Number.isSafeInteger(amount)&&amount>0
   ?{holdAttempt:r.hold_attempt,receipt:r.receipt,order:r.provider_order_id,payment:r.payment_id,amount}:null;
 }
 async function recordCapture(bodyDigest){
  if(typeof bodyDigest!=='string'||!/^[0-9a-f]{64}$/.test(bodyDigest))return manual('invalid_event');
  if(typeof lookup.payment!=='function')return manual('provider_lookup_unavailable');
  const first=await tx(client=>captureCandidate(client,bodyDigest));
  if(first.state!=='committed')return first;
  const c=first.value;
  if(!c)return manual('unconfirmed_capture_unavailable');
  let found,p;
  try{
   found=await lookup.orderByReceipt(c.receipt);
   const o=found?.order?{...found.order}:null;
   if(found?.state!=='candidate'||o?.provider!=='razorpay'||o.environment!=='test'||o.accountId!==accountId||
      o.id!==c.order||o.receipt!==c.receipt||o.currency!=='INR'||o.amountMinor!==c.amount||!validOrderAmounts(o)||
      o.status!=='paid'||o.paidMinor!==c.amount||o.dueMinor!==0)return manual('provider_order_capture_mismatch');
   p=await lookup.payment(c.payment);
  }catch{return manual('provider_lookup_unavailable');}
  if(p?.provider!=='razorpay'||p.environment!=='test'||p.accountId!==accountId||p.id!==c.payment||
     p.orderId!==c.order||p.currency!=='INR'||p.amountMinor!==c.amount||p.status!=='captured'||p.captured!==true||
     p.amountRefundedMinor!==0)return manual('provider_payment_capture_mismatch');
  const result=await tx(async client=>{
   const {rows}=await client.query(`select vetit_payments.record_unconfirmed_capture($1,$2,$3,$4,$5,$6) as state`,
    [accountId,bodyDigest,c.holdAttempt,c.order,c.payment,c.amount]);
   if(rows.length!==1||!['unconfirmed_capture_recorded','already_recorded','unconfirmed_capture_unavailable','identifier_conflict'].includes(rows[0].state))throw Error();
   return rows[0].state;
  });
  if(result.state!=='committed')return result;
  return ['unconfirmed_capture_recorded','already_recorded'].includes(result.value)
   ?{state:'manual_review',reason:result.value}:manual(result.value);
 }
 return Object.freeze({observe,recordCapture});
}
