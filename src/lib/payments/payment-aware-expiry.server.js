// Private disposable-only payment intent/expiry coordinator. No provider
// call, account details, scheduler, refund or stock release of marked holds.
import {testOrderReceipt} from './order-receipt.server.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const count=n=>Number.isInteger(n)&&n>=0&&n<=25;
const error=code=>Object.assign(Error('Payment expiry operation unavailable.'),{code});
const attention=reason=>({state:'attention_required',reason});

export function createTestPaymentExpiry({pool,enabled=false,environment,databaseMode,accountId,maxBatches=4,readLockedCheckout,returnPolicyAcceptance}={}){
 if(!enabled)return{prepareAcceptedIntent:async()=>({state:'disabled'}),prepareIntent:async()=>({state:'disabled'}),runCycle:async()=>({state:'disabled',released:0,queued:0})};
 if(environment!=='test'||databaseMode!=='disposable-test'||typeof accountId!=='string'||!/^acc_[A-Za-z0-9]{1,96}$/.test(accountId)||typeof pool?.connect!=='function'||
   !Number.isSafeInteger(maxBatches)||maxBatches<1||maxBatches>4)throw Error('Disposable local payment expiry configuration required.');
 async function tx(work){
  let client,begun=false,committing=false,committed=false,discard=false;
  try{
   client=await pool.connect();
   const {rows:[target]}=await client.query("select current_database() as name, host(inet_server_addr()) as host");
   if(target?.name!=='vetit_payment_inbox_scratch'||target.host!=='127.0.0.1')throw error('TARGET');
   await client.query('begin isolation level read committed');begun=true;
   await client.query("set local lock_timeout='2s'");
   await client.query("set local statement_timeout='5s'");
   await client.query("set local idle_in_transaction_session_timeout='8s'");
   const value=await work(client);
   committing=true;await client.query('commit');committed=true;return{state:'committed',value};
  }catch(e){
   if(begun&&!committed)try{await client.query('rollback');}catch{discard=true;}
   if(committing){discard=true;return{state:'uncertain',reason:'commit_not_confirmed'};}
   if(!begun)discard=true;
   return attention(e?.code==='TARGET'?'not_disposable_loopback_database':e?.code==='RECEIPT'?'invalid_receipt':e?.code==='REVIEW'?'payable_review_unavailable':e?.code==='POLICY'?'return_policy_review_unavailable':'transaction_unavailable');
  }finally{if(client)try{client.release(discard);}catch{/* Do not replace the outcome. */}}
 }
 // Transaction-bound reader must verify payable checkout before marking;
 // the binding adapter must recheck it before binding. Only a newly committed marker may allow one
 // first provider creation attempt: existing/uncertain markers are recovery
 // only. Do not pass a marker receipt to a browser or replay a provider call.
 async function prepareIntent(key){return prepare(key);}
 async function prepareAcceptedIntent(key){
  if(!key||Object.keys(key).length!==4||!digest(key.checkoutDigest)||!digest(key.manifestDigest))return attention('invalid_intent');
  if(typeof returnPolicyAcceptance?.verifyCurrent!=='function')return attention('return_policy_review_unavailable');
  return prepare(key,key);
 }
 async function prepare({holdAttempt,buyerId}={},expected){
  if(!uuid(holdAttempt)||!uuid(buyerId))return attention('invalid_intent');
  if(typeof readLockedCheckout!=='function')return attention('payable_review_unavailable');
  const outcome=await tx(async client=>{
   const r=await readLockedCheckout(client,{holdAttempt,buyerId});
   if(r?.state!=='payable_reviewed'||r.holdAttempt!==holdAttempt||r.buyerId!==buyerId||r.holdState!=='active'||
      r.marketCode!=='IN'||r.currency!=='INR'||typeof r.checkoutDigest!=='string'||!/^[a-f0-9]{64}$/.test(r.checkoutDigest)||
      ![r.subtotalMinor,r.deliveryMinor,r.taxMinor,r.totalMinor].every(n=>Number.isSafeInteger(n)&&n>=0)||
      r.subtotalMinor<=0||r.totalMinor!==r.subtotalMinor+r.deliveryMinor+r.taxMinor||!Number.isSafeInteger(r.expiresAtMs)||r.expiresAtMs<=0)throw error('REVIEW');
   if(expected&&(r.checkoutDigest!==expected.checkoutDigest||r.expiresAtMs<=Date.now()))throw error('REVIEW');
   let manifestDigest;
   if(returnPolicyAcceptance!==undefined){
    try{manifestDigest=await returnPolicyAcceptance.verifyCurrent(client,r);if(!digest(manifestDigest)||(expected&&manifestDigest!==expected.manifestDigest))throw Error();}catch{throw error('POLICY');}
   }
   const {rows}=await client.query('select vetit_payments.prepare_checkout_intent($1,$2,$3,$4,$5,$6) as created',[holdAttempt,buyerId,r.checkoutDigest,r.totalMinor,r.expiresAtMs,accountId]);
   if(rows.length!==1||typeof rows[0]?.created!=='boolean')throw error('RECEIPT');
   return {created:rows[0].created,amountMinor:r.totalMinor,expiresAtMs:r.expiresAtMs,checkoutDigest:r.checkoutDigest,manifestDigest};
  });
  return outcome.state==='committed'?(outcome.value.created?{state:'intent_recorded',receipt:testOrderReceipt(holdAttempt),...(expected?{holdAttempt,buyerId,accountId,currency:'INR',amountMinor:outcome.value.amountMinor,expiresAtMs:outcome.value.expiresAtMs,checkoutDigest:outcome.value.checkoutDigest,manifestDigest:outcome.value.manifestDigest}:{})}:{state:'recovery_only'}):outcome;
 }
 let active;
 async function cycle(){
  let released=0,queued=0,reviewPending=false,batches=0;
  while(batches<maxBatches){
   const outcome=await tx(async client=>{
    const {rows}=await client.query('select * from vetit_stock.drain_payment_aware_expiries()');
    const r=rows[0];
    if(rows.length!==1||!count(r?.released)||!count(r?.queued)||typeof r.backlog!=='boolean'||
       typeof r.review_pending!=='boolean'||r.queued>0&&!r.review_pending)throw error('RECEIPT');
    return r;
   });
   if(outcome.state!=='committed')return{...outcome,released,queued,batches,reviewPending};
   const v=outcome.value;batches++;released+=v.released;queued+=v.queued;reviewPending=v.review_pending;
   if(!v.backlog)return{state:reviewPending?'review_required':'drained',released,queued,batches,reviewPending};
   // Locked work may remain; never spin through repeated no-progress batches.
   if(v.released+v.queued===0)break;
  }
  return{state:'bounded',released,queued,batches,reviewPending,reason:'expiry_backlog_remains'};
 }
 return Object.freeze({prepareIntent,prepareAcceptedIntent,runCycle(){if(active)return active;active=cycle().finally(()=>{active=null;});return active;}});
}
