import {resolveCheckoutUiLocale} from '../i18n/checkout-locales.js';
const messages={
 en:{idle:'Verify your basket, reservation and saved delivery destination.',checking:'Checking checkout details…',verified:'Checkout details verified for review.',signin:'Sign in again to check checkout.',changed:'Checkout details changed. Review your basket, reservation and address again.',unavailable:'Checkout details could not be verified.',button:'Verify checkout details'},
 hi:{idle:'अपनी टोकरी, आरक्षण और सहेजे गए डिलीवरी पते की पुष्टि करें।',checking:'चेकआउट विवरण जाँचे जा रहे हैं…',verified:'समीक्षा के लिए चेकआउट विवरण सत्यापित हैं।',signin:'चेकआउट जाँचने के लिए फिर साइन इन करें।',changed:'चेकआउट विवरण बदल गए हैं। टोकरी, आरक्षण और पता फिर देखें।',unavailable:'चेकआउट विवरण सत्यापित नहीं हो सके।',button:'चेकआउट विवरण सत्यापित करें'}
};
export function checkoutAdmissionSourceCopy(){return Object.freeze({...messages.en});}
export function guardedCheckoutAdmissionModel(phase,language='en'){
 const locale=resolveCheckoutUiLocale(language,'admission'),copy=messages[locale.language==='hi'?'hi':'en'];
 return {status:copy[phase]??copy.unavailable,button:copy.button,language:locale.language,direction:locale.direction,fallbackNotice:locale.fallback?'Checkout verification is currently available in English.':null,busy:phase==='checking'};
}

// Read-only admission for the shared web/native Test checkout.
// The cart supplies selections, never payable prices. The server must still
// lock and revalidate the hold, address and released terms on preparation.
import {allowTestCheckoutHold,normalizeHoldCommand,normalizeHoldReceipt,requestCheckoutHold} from './checkout-hold.js';
import {normalizeSelectionLines,selectionKey} from './selection-quote.js';
import {requestBuyerAddresses} from '../buyer/address-book.js';
import {deliveryChoices} from './delivery-review.js';
import {guardedCheckoutFlowKey} from './guarded-checkout-flow.js';
import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
const fail=(status=409)=>{throw Object.assign(Error('Checkout context could not be verified'),{status});};
function snapshot(input,config){
 if(!allowTestCheckoutHold(config.supabaseUrl,config.enabled))return null;
 try{
  const baseUrl=resolveMobileApiBase(config.baseUrl,config.testApiOrigin);
  const context={enabled:true,expectedUserId:input.expectedUserId,holdAttempt:input.holdAttempt,selection:{id:input.selection.id,revision:input.selection.revision},cartRevision:input.cartRevision,holdExpiresAtMs:1,baseUrl,testApiOrigin:baseUrl};
  if(!guardedCheckoutFlowKey(context))return null;
  const lines=normalizeSelectionLines({lines:input.lines});
  if(lines.some(l=>!l.variantId))return null;
  lines.sort((a,b)=>selectionKey(a.listingId,a.variantId).localeCompare(selectionKey(b.listingId,b.variantId)));
  return {context,lines,key:JSON.stringify([guardedCheckoutFlowKey(context),lines])};
 }catch{return null;}
}
export function createGuardedCheckoutContext({config,getIdentity,render,fetchImpl=fetch,timeoutMs=10000}={}){
 if(!config||typeof render!=='function'||typeof getIdentity!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>15000)throw Error('Invalid checkout context host');
 const settings={...config};
 let source=null,epoch=0,active=null,pending=null,disposed=false;
 const emit=(phase,context=null)=>{if(!disposed)render(Object.freeze({phase,context}));};
 function invalidate(){epoch++;active?.abort();active=null;pending=null;}
 function clear(){if(disposed)return;invalidate();source=null;emit('idle');}
 function setInput(input){if(disposed)return;const next=snapshot(input,settings);if(next&&next.key===source?.key)return;invalidate();source=next;emit(next?'idle':input?'unavailable':'idle');}
 function verify(){
  if(disposed||!source)return Promise.resolve();
  if(pending)return pending;
  const input=source,c=input.context,version=++epoch,controller=new AbortController(),signal=controller.signal;
  active=controller;emit('checking');
  const current=()=>!disposed&&epoch===version&&!signal.aborted;
  const guard=()=>{if(!current())fail(503);};
  async function identity(){const auth=await getIdentity(signal);guard();if(auth?.userId!==c.expectedUserId)fail(401);return auth;}
  async function work(){
   const first=await identity();
   const cmd=normalizeHoldCommand({action:'status',expectedActorId:c.expectedUserId,attemptId:c.holdAttempt});
   const hold=normalizeHoldReceipt(await requestCheckoutHold(cmd,{baseUrl:c.baseUrl,accessToken:first.accessToken,signal,fetchImpl}),cmd);guard();
   if(hold.state!=='held'||Date.parse(hold.expiresAt)<=Date.now()||hold.lines.length!==input.lines.length)fail();
   const held=new Map(hold.lines.map(l=>[selectionKey(l.listingId,l.variantId),l.quantity]));
   if(input.lines.some(l=>held.get(selectionKey(l.listingId,l.variantId))!==l.quantity))fail();
   const auth=await identity();
   const choices=deliveryChoices(await requestBuyerAddresses({baseUrl:c.baseUrl,accessToken:auth.accessToken,expectedUserId:c.expectedUserId,signal,fetchImpl}));guard();
   if(!choices.some(x=>x.id===c.selection.id&&x.revision===c.selection.revision))fail();
   await identity();guard();
   const expiry=Date.parse(hold.expiresAt);
   if(expiry<=Date.now())fail();
   const verified=Object.freeze({...c,selection:Object.freeze({...c.selection}),holdExpiresAtMs:expiry});
   if(!guardedCheckoutFlowKey(verified))fail();
   return verified;
  }
  let timer;
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Object.assign(Error('Verification timed out'),{status:503}));},timeoutMs);});
  const task=Promise.race([work(),deadline]).then(context=>{if(current())emit('verified',context);}).catch(error=>{if(!disposed&&epoch===version)emit(error?.status===401?'signin':error?.status===409?'changed':'unavailable');}).finally(()=>{clearTimeout(timer);if(epoch===version){controller.abort();active=null;pending=null;}});
  pending=task;return task;
 }
 return Object.freeze({setInput,verify,clear,dispose(){if(disposed)return;disposed=true;invalidate();source=null;}});
}
