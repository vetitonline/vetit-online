// Private synthetic-only rehearsal. Never mount as a customer endpoint or
// supply a live provider. A receipt is correlation, not provider idempotency.
import {testOrderReceipt,validOrderAmounts} from './order-receipt.server.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'_[A-Za-z0-9]{1,96}$').test(v);
const recovery=()=>({state:'recovery_required'});
const unavailable=()=>({state:'unavailable'});
async function bounded(work,ms){
 const controller=new AbortController();let timer;
 try{return await Promise.race([Promise.resolve().then(()=>work(controller.signal)),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Synthetic request timed out'));},ms);})]);}
 finally{clearTimeout(timer);controller.abort();}
}
export function createSyntheticTestOrderOrchestrator({enabled=false,databaseMode,environment,providerMode,accountId,intents,createOrder,lookup,binding,timeoutMs=3000}={}){
 if(enabled!==true)return Object.freeze({start:async()=>({state:'disabled'})});
 if(databaseMode!=='disposable-test'||environment!=='test'||providerMode!=='synthetic-test'||!id(accountId,'acc')||
 typeof intents?.prepareAcceptedIntent!=='function'||typeof createOrder!=='function'||typeof lookup?.orderByReceipt!=='function'||typeof binding?.bind!=='function'||
 !Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>5000)throw Error('Synthetic disposable order configuration required.');
 async function start(key){
  if(!key||Object.keys(key).length!==4||!uuid(key.holdAttempt)||!uuid(key.buyerId)||!digest(key.checkoutDigest)||!digest(key.manifestDigest))return unavailable();
  const command={holdAttempt:key.holdAttempt,buyerId:key.buyerId,checkoutDigest:key.checkoutDigest,manifestDigest:key.manifestDigest};
  let marker;
  try{marker=await intents.prepareAcceptedIntent(command);}catch{return recovery();}
  if(marker?.state!=='intent_recorded')return ['recovery_only','uncertain'].includes(marker?.state)?recovery():unavailable();
  // No attempt on a duplicate or ambiguous commit; after a new marker every
  // failure is recovery-only, including the interval before provider creation.
  const receipt=testOrderReceipt(command.holdAttempt);
  if(marker.receipt!==receipt||marker.accountId!==accountId||marker.currency!=='INR'||!Object.keys(command).every(k=>marker[k]===command[k])||
   !Number.isSafeInteger(marker.amountMinor)||marker.amountMinor<=0||!Number.isSafeInteger(marker.expiresAtMs)||marker.expiresAtMs<=Date.now())return recovery();
  try{
   const ack=await bounded(signal=>createOrder({receipt,currency:'INR',amountMinor:marker.amountMinor},signal),timeoutMs);
   if(!id(ack?.id,'order'))return recovery();
   const observed=await bounded(signal=>lookup.orderByReceipt(receipt,signal),timeoutMs);
   const o=observed?.order;
   if(observed?.state!=='candidate'||o?.id!==ack.id||o.provider!=='razorpay'||o.environment!=='test'||o.accountId!==accountId||
    o.receipt!==receipt||o.currency!=='INR'||o.amountMinor!==marker.amountMinor||o.status!=='created'||!validOrderAmounts(o)||marker.expiresAtMs<=Date.now())return recovery();
   const bound=await binding.bind({holdAttempt:command.holdAttempt,buyerId:command.buyerId,providerOrder:o});
   if(bound?.state!=='bound'||bound.providerOrderId!==o.id)return recovery();
   return {state:'bound_test_order',providerOrderId:o.id};
  }catch{return recovery();}
 }
 return Object.freeze({start});
}
