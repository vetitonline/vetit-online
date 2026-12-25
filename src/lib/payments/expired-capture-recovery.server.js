// Private disposable-only adapter. No provider mutation, automatic refund,
// order confirmation, stock release or public case endpoint.
const id=(v,prefix)=>typeof v==='string'&&new RegExp('^'+prefix+'_[A-Za-z0-9]{1,96}$').test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const amount=v=>Number.isSafeInteger(v)&&v>0;
const manual=reason=>({state:'manual_review',reason});
const states=new Set(['recovery_capture_recorded','already_recorded','event_not_eligible','binding_not_eligible','hold_not_eligible','identifier_conflict']);
export function createExpiredCaptureRecovery({pool,lookup,enabled=false,environment,databaseMode,accountId}={}){
 if(!enabled)return{record:async()=>({state:'disabled'})};
 if(environment!=='test'||databaseMode!=='disposable-test'||!id(accountId,'acc')||typeof pool?.connect!=='function'||typeof lookup?.payment!=='function')throw Error('Disposable payment recovery configuration required.');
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
   return manual('recovery_transaction_unavailable');
  }finally{if(client)try{client.release(discard);}catch{/* Preserve the original outcome. */}}
 }
 async function record(bodyDigest){
  if(!digest(bodyDigest))return manual('invalid_event');
  const first=await tx(async client=>{
   const {rows}=await client.query(`select e.payment_id,e.provider_order_id,e.amount_minor from vetit_payments.events e
    join vetit_payments.checkout_bindings b using(provider,environment,account_id,provider_order_id)
    join vetit_stock.authoritative_holds h on h.attempt::text=b.hold_attempt and h.buyer::text=b.buyer_id
    join vetit_payments.expired_hold_reviews r on r.hold_attempt=h.attempt
    where e.provider='razorpay' and e.environment='test' and e.account_id=$1 and e.body_digest=$2
     and e.work_state='assessed' and e.kind='payment' and e.event_status='captured' and e.currency='INR'
     and (e.decision='capture_candidate' or (e.decision='manual_review' and e.reason='order_or_reservation_unavailable')
       or (e.decision='observe_only' and e.reason='capture_already_recorded'))
     and e.amount_minor=b.total_minor and h.released_at is null and h.consumed_order_id is null and h.expires_at<=clock_timestamp()`,[accountId,bodyDigest]);
   if(rows.length!==1)return null;
   const row=rows[0],n=Number(row.amount_minor);
   return id(row.provider_order_id,'order')&&id(row.payment_id,'pay')&&amount(n)?{order:row.provider_order_id,payment:row.payment_id,amount:n}:null;
  });
  if(first.state!=='committed')return first;
  if(!first.value)return manual('event_or_hold_not_eligible');
  const e=first.value;let p;
  // Do not hold DB locks while waiting for independently authenticated GET.
  try{p=await lookup.payment(e.payment);}catch{return manual('provider_lookup_unavailable');}
  if(p?.provider!=='razorpay'||p.environment!=='test'||p.accountId!==accountId||p.id!==e.payment||
    p.orderId!==e.order||p.currency!=='INR'||p.amountMinor!==e.amount||p.status!=='captured'||p.captured!==true||p.amountRefundedMinor!==0)return manual('provider_mismatch_or_refunded');
  const done=await tx(async client=>{
   const {rows}=await client.query('select vetit_payments.record_expired_capture($1,$2,$3,$4,$5) as state',[accountId,bodyDigest,e.order,e.payment,e.amount]);
   if(rows.length!==1||!states.has(rows[0]?.state))throw Error();
   return rows[0].state;
  });
  if(done.state!=='committed')return done;
  return ['recovery_capture_recorded','already_recorded'].includes(done.value)?{state:done.value}:manual(done.value);
 }
 return Object.freeze({record});
}
