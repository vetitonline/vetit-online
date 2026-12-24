import {prepareHoldReview,normalizeHoldCommand,normalizeHoldReceipt,requestCheckoutHold} from './checkout-hold.js';
import {requestCheckoutQuote} from './quote-client.js';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const closed=r=>r?.state==='none'||r?.state==='released'||r?.state==='closed';
const releasable=r=>r?.state==='held'||r?.state==='expired';
const sameHold=(a,b)=>a?.state!=='none'&&b?.state!=='none'&&a?.attemptId===b?.attemptId&&a?.expiresAt===b?.expiresAt&&a?.subtotalMinor===b?.subtotalMinor&&same(a?.lines,b?.lines);
const command=(action,owner,attemptId=null)=>normalizeHoldCommand({action,expectedActorId:owner,attemptId,...(action==='release'?{confirmed:true}:{})});
/** Account-bound, explicit review and recovery. Never automatically replays a mutation. */
export function createCheckoutHoldWorkspace({getIdentity,baseUrl,makeAttemptId,render,read=requestCheckoutHold,readQuote=requestCheckoutQuote,timeoutMs=15000}){
 let owner=null,quote=null,receipt=null,review=null,phase='idle',busy=false,revision=0,active,disposed=false,pending=null;
 function canReserve(){
  if(phase!=='ready'||!owner||!closed(receipt)||quote?.holdReviewOwnerId!==owner)return false;
  try{prepareHoldReview(quote,owner,'00000000-0000-4000-8000-000000000001');return true;}catch{return false;}
 }
 function publish(next){phase=next;render({phase,receipt:['ready','review_reserve','review_release'].includes(phase)?receipt:null,
  review:['review_reserve','review_release'].includes(phase)?review:null,canReserve:canReserve()});}
 function invalidate(){revision++;active?.abort();active=null;busy=false;review=null;}
 function clear(){if(disposed)return;invalidate();owner=null;quote=null;receipt=null;publish('idle');}
 function setQuote(value){
  if(disposed)return;
  const changed=!same(value,quote);quote=value;
  if(!changed)return;
  if(phase==='review_reserve'){review=null;publish('ready');}
  else if(phase==='submitting'&&review?.command.action==='reserve'){invalidate();receipt=null;publish('uncertain');}
  else if(!busy)publish(phase);
 }
 async function executeTask(task,mutation=false){
  if(disposed||busy)return;
  busy=true;const version=++revision,c=new AbortController();active=c;
  const valid=()=>!disposed&&revision===version&&!c.signal.aborted;
  let timer;const guard=()=>{if(!valid())throw Error('Interrupted');};
  try{
   await Promise.race([task(c.signal,guard),new Promise((_,reject)=>{timer=setTimeout(()=>{c.abort();reject(Error('Timed out'));},timeoutMs);})]);
  }catch(error){
   if(!disposed&&revision===version){review=null;receipt=null;if(error?.status===401){owner=null;quote=null;publish('signin');}
    else if(error?.disabled===true)publish(mutation?'uncertain':'disabled');
    else publish(mutation?'uncertain':'unavailable');}
  }finally{clearTimeout(timer);if(active===c){active=null;busy=false;}}
 }
 async function identity(signal,guard,expected){
  const auth=await getIdentity(signal);guard();
  if(!auth?.userId||expected&&auth.userId!==expected)throw Object.assign(Error('Session changed'),{status:401});
  return auth;
 }
 async function status(auth,attempt,signal,guard){
  const c=command('status',auth.userId,attempt);
  const result=await read(c,{baseUrl,accessToken:auth.accessToken,signal});guard();
  await identity(signal,guard,auth.userId);return normalizeHoldReceipt(result,c);
 }
 async function load(){
  if(disposed||busy)return;review=null;receipt=null;publish('checking');
  return executeTask(async(signal,guard)=>{
   const auth=await identity(signal,guard);
   if(owner!==auth.userId){owner=auth.userId;if(quote?.holdReviewOwnerId!==owner)quote=null;}
   let result=await status(auth,pending?.owner===owner?pending.attempt:null,signal,guard);guard();
   if(pending?.owner===owner&&result.state==='none')result=await status(auth,null,signal,guard);
   // A historical terminal result does not rule out a newer active hold on another device.
   if(pending?.owner===owner&&['released','closed'].includes(result.state)){
    const current=await status(auth,null,signal,guard);if(current.state!=='none')result=current;
   }
   guard();if(pending?.owner===owner)pending=null;
   receipt=result;publish('ready');
  });
 }
 function stageReserve(){
  if(disposed||busy||!canReserve())return;
  try{const c=prepareHoldReview(quote,owner,makeAttemptId());review={command:c,subtotalMinor:quote.subtotalMinor,lines:quote.lines.map(l=>({title:l.title,variantLabel:l.variantLabel??null,listingId:l.listingId,variantId:l.variantId,quantity:l.quantity,unitAmountMinor:l.unitAmountMinor}))};publish('review_reserve');}catch{quote=null;publish('ready');}
 }
 function stageRelease(){
  if(disposed||busy||phase!=='ready'||!owner||!releasable(receipt))return;
  review={command:command('release',owner,receipt.attemptId),subtotalMinor:receipt.subtotalMinor,lines:receipt.lines,expiresAt:receipt.expiresAt};publish('review_release');
 }
 function back(){if(disposed||busy||!review)return;review=null;publish('ready');}
 async function confirm(){
  if(disposed||busy||!['review_reserve','review_release'].includes(phase)||!review)return;
  const c=review.command,prior=receipt,reviewed=review;publish('submitting');
  return executeTask(async(signal,guard)=>{
   const auth=await identity(signal,guard,c.expectedActorId);
   const before=await status(auth,c.action==='reserve'?null:c.attemptId,signal,guard);guard();
   if(c.action==='reserve'){
    if(!closed(before)){receipt=before;review=null;publish('ready');return;}
    const fresh=await readQuote(c.lines.map(l=>({listingId:l.listingId,variantId:l.variantId,quantity:l.quantity})),{baseUrl,accessToken:auth.accessToken,expectedUserId:auth.userId,signal});guard();
    if(fresh.holdReviewOwnerId!==auth.userId||!same(prepareHoldReview(fresh,auth.userId,c.attemptId),c)||fresh.subtotalMinor!==reviewed.subtotalMinor){quote=null;throw Error('Review changed');}
   }else{
    if(before.state==='released'){receipt=before;review=null;publish('ready');return;}
    if(!releasable(before)||!sameHold(before,prior))throw Error('Hold changed');
   }
   const verified=await identity(signal,guard,auth.userId);guard();
   pending={owner:auth.userId,attempt:c.attemptId};
   const result=normalizeHoldReceipt(await read(c,{baseUrl,accessToken:verified.accessToken,signal}),c);guard();
   const after=await status(verified,c.attemptId,signal,guard);guard();
   if(result.state!==after.state||!sameHold(result,after))throw Error('Hold outcome changed');
   pending=null;receipt=after;review=null;quote=null;publish('ready');
  },true);
 }
 return{load,setQuote,stageReserve,stageRelease,back,confirm,clear,dispose(){disposed=true;invalidate();owner=null;quote=null;receipt=null;pending=null;}};
}
