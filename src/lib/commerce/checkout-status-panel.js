// Shared status-only customer presentation and controller. A trusted checkout
// host supplies the owned attempt, never URL/local storage or a cart subtotal.
import {resolveCheckoutUiLocale} from '../i18n/checkout-locales.js';
import {validPolicyUuid as uuid} from './product-return-policy.js';
import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {checkoutAttemptReceipt} from './checkout-attempt-status.js';
import {readCheckoutAttemptStatus} from './checkout-attempt-status-client.js';
export const blankCheckoutStatus=Object.freeze({phase:'idle'});
export function checkoutStatusContextKey(c){
 if(c?.enabled!==true||!uuid(c.holdAttempt)||!uuid(c.expectedUserId)||typeof c.contextRevision!=='string'||!c.contextRevision||c.contextRevision.length>256)return null;
 try{const origin=resolveMobileApiBase(c.baseUrl,c.testApiOrigin);return JSON.stringify([c.holdAttempt,c.expectedUserId,c.contextRevision,origin]);}catch{return null;}
}
const en={heading:'Checkout confirmation',notice:'Test status only. Checking the status does not take payment or place an order.',check:'Check status',status:{
 idle:'Check the latest recorded status of this checkout.',loading:'Checking checkout status…',not_recorded:'No payment attempt is recorded yet. This does not confirm that no money was taken.',
 confirmation_pending:'Checkout confirmation is pending. An order has not yet been confirmed.',recovery_required:'The payment outcome needs review. Do not pay again for this checkout.',
 order_recorded:'An order has been recorded. Check your order history for its latest details.',
 recovery_resolved:'Recovery is recorded as complete. Check your payment account for the refund; bank processing may take additional time.',
 unavailable:'The checkout status could not be confirmed. Do not pay again for this checkout.'},caution:'Do not start another payment for this checkout based on this status. If your account was charged or the status remains unclear, contact support.'};
// Exact English source strings for offline translation review. No customer data.
export function checkoutRecoverySourceCopy(){
 const {status,...labels}=en;
 return Object.freeze({...labels,...status});
}
const hi={heading:'चेकआउट की पुष्टि',notice:'केवल टेस्ट स्थिति। स्थिति जाँचने से भुगतान या ऑर्डर नहीं होता।',check:'स्थिति जाँचें',status:{
 idle:'इस चेकआउट की नवीनतम दर्ज स्थिति जाँचें।',loading:'चेकआउट की स्थिति जाँची जा रही है…',not_recorded:'अभी कोई भुगतान प्रयास दर्ज नहीं है। इससे यह पुष्टि नहीं होती कि पैसे नहीं कटे हैं।',
 confirmation_pending:'चेकआउट की पुष्टि बाकी है। ऑर्डर की अभी पुष्टि नहीं हुई है।',recovery_required:'भुगतान के परिणाम की समीक्षा आवश्यक है। इस चेकआउट के लिए दोबारा भुगतान न करें।',
 order_recorded:'ऑर्डर दर्ज है। नवीनतम जानकारी के लिए अपने ऑर्डर देखें।',
 recovery_resolved:'रिकवरी पूरी होने का रिकॉर्ड है। रिफंड के लिए अपना भुगतान खाता जाँचें; बैंक में अतिरिक्त समय लग सकता है।',
 unavailable:'चेकआउट की स्थिति की पुष्टि नहीं हो सकी। इस चेकआउट के लिए दोबारा भुगतान न करें।'},caution:'इस स्थिति के आधार पर इस चेकआउट का दूसरा भुगतान शुरू न करें। पैसे कटे हों या स्थिति स्पष्ट न हो तो सहायता से संपर्क करें।'};
export function checkoutStatusPanelModel(state=blankCheckoutStatus,language='en'){
 const selected=resolveCheckoutUiLocale(language,'recovery'),c=selected.language==='hi'?hi:en,phase=state?.phase??'unavailable',busy=phase==='loading';
 return {language:selected.language,direction:selected.direction,fallbackNotice:selected.fallback?'This checkout status is currently available in English.':null,heading:c.heading,notice:c.notice,status:Object.hasOwn(c.status,phase)?c.status[phase]:c.status.unavailable,caution:c.caution,checkLabel:c.check,busy,canCheck:!busy};
}
export function createCheckoutStatusPanel({context,getIdentity,render,read=readCheckoutAttemptStatus}={}){
 if(!checkoutStatusContextKey(context)||typeof getIdentity!=='function'||typeof render!=='function')throw Error('Verified Test checkout status context required');
 const input={...context};let active=null,generation=0,disposed=false;
 const publish=phase=>render(Object.freeze({phase}));
 function clear(){if(disposed)return;generation++;active?.abort();active=null;publish('idle');}
 async function check(){
  if(disposed||active)return;
  const version=++generation,c=new AbortController();active=c;publish('loading');
  try{
   const result=await read(input.holdAttempt,{...input,getIdentity,signal:c.signal});
   if(!disposed&&version===generation&&!c.signal.aborted)publish(checkoutAttemptReceipt(result,input.holdAttempt).state);
  }catch{if(!disposed&&version===generation&&!c.signal.aborted)publish('unavailable');}
  finally{if(active===c)active=null;}
 }
 return Object.freeze({check,clear,dispose(){if(disposed)return;disposed=true;generation++;active?.abort();active=null;}});
}
