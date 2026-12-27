// Compose the existing prepared-charge, explicit consent and recovery views.
// A trusted host supplies a verified owned stock hold and saved destination
// revision, never URL parameters/local storage or an estimated subtotal.
import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {validPolicyUuid as uuid} from './product-return-policy.js';
import {payablePrepareCommand} from './payable-prepare.js';
import {createPayablePreparation} from './payable-prepare-client.js';
import {resolveCheckoutUiLocale} from '../i18n/checkout-locales.js';
export function guardedCheckoutFlowKey(c){
 if(c?.enabled!==true||!uuid(c.expectedUserId)||typeof c.cartRevision!=='string'||!c.cartRevision||c.cartRevision.length>256||!Number.isSafeInteger(c.holdExpiresAtMs)||c.holdExpiresAtMs<=0)return null;
 try{const origin=resolveMobileApiBase(c.baseUrl,c.testApiOrigin),cmd=payablePrepareCommand({action:'prepare',holdAttempt:c.holdAttempt,selection:c.selection});
 return JSON.stringify([origin,c.expectedUserId,cmd.holdAttempt,cmd.selection.id,cmd.selection.revision,c.cartRevision,c.holdExpiresAtMs]);}catch{return null;}
}
export function createGuardedCheckoutFlow({context,getIdentity,render,createPreparation=createPayablePreparation}={}){
 const key=guardedCheckoutFlowKey(context);if(!key||typeof getIdentity!=='function'||typeof render!=='function')throw Error('Verified Test checkout context required');
 const input={...context,selection:{...context.selection}};const origin=resolveMobileApiBase(input.baseUrl,input.testApiOrigin);
 const statusContext=Object.freeze({enabled:true,holdAttempt:input.holdAttempt,expectedUserId:input.expectedUserId,contextRevision:'status-'+input.holdAttempt,baseUrl:origin,testApiOrigin:origin});
 let active=true,controller,revision=0,view=Object.freeze({phase:'idle',consentContext:null,statusContext});
 function publish(state){
  if(!active)return;const v=state?.context;
  const valid=state?.phase==='prepared'&&v?.enabled===true&&v.expectedUserId===input.expectedUserId&&v.holdAttempt===input.holdAttempt&&v.baseUrl===origin&&v.testApiOrigin===origin&&/^[a-f0-9]{64}$/.test(v.contextRevision)&&Number.isSafeInteger(v.expiresAtMs)&&v.expiresAtMs>Date.now()&&v.expiresAtMs<=input.holdExpiresAtMs;
  view=Object.freeze({phase:valid?'prepared':state?.phase==='prepared'?'unavailable':state.phase,consentContext:valid?Object.freeze({...v}):null,statusContext});
  render(view);
 }
 controller=createPreparation({...input,render:publish,getIdentity:async signal=>{const version=revision;const identity=await getIdentity(signal);if(!active||revision!==version||identity?.userId!==input.expectedUserId)throw Object.assign(Error('Account changed'),{status:401});return identity;}});
 render(view);
 return Object.freeze({prepare:async()=>{if(!active||view.phase==='preparing')return;if(Date.now()>=input.holdExpiresAtMs){controller.clear();publish({phase:'expired'});return;}await controller.run();},clear(){if(!active)return;revision++;controller.clear();},dispose(){if(!active)return;active=false;revision++;controller.dispose();}});
}
const en={heading:'Prepare checkout for review',prepare:'Check final charges',idle:'Check the current charges and return terms for your selected delivery address.',preparing:'Checking final charges and released terms…',prepared:'Final charges are ready to review. Read and explicitly accept the terms below.',expired:'This stock hold or review has expired. You can still check its recorded status.',signin:'Sign in again to review checkout.',unavailable:'Final charges or released terms could not be confirmed.',new_checkout_required:'This checkout needs a fresh verified hold before review.',disabled:'Checkout preparation is disabled.'};
const hi={heading:'समीक्षा के लिए चेकआउट तैयार करें',prepare:'अंतिम शुल्क जाँचें',idle:'चुने हुए डिलीवरी पते के वर्तमान शुल्क और वापसी की शर्तें जाँचें।',preparing:'अंतिम शुल्क और जारी शर्तें जाँची जा रही हैं…',prepared:'अंतिम शुल्क समीक्षा के लिए तैयार हैं। नीचे की शर्तें पढ़ें और स्पष्ट रूप से स्वीकार करें।',expired:'स्टॉक होल्ड या समीक्षा की अवधि समाप्त हो गई है। आप दर्ज स्थिति जाँच सकते हैं।',signin:'चेकआउट की समीक्षा के लिए फिर साइन इन करें।',unavailable:'अंतिम शुल्क या जारी शर्तों की पुष्टि नहीं हो सकी।',new_checkout_required:'समीक्षा से पहले नया सत्यापित स्टॉक होल्ड चाहिए।',disabled:'चेकआउट की तैयारी बंद है।'};
export function checkoutPreparationSourceCopy(){return Object.freeze({...en});}
export function guardedCheckoutFlowModel(state,language='en'){
 const locale=resolveCheckoutUiLocale(language,'preparation'),c=locale.language==='hi'?hi:en,phase=state?.phase??'idle';
 return {heading:c.heading,prepareLabel:c.prepare,status:c[phase]??c.unavailable,language:locale.language,direction:locale.direction,fallbackNotice:locale.fallback?'Checkout preparation is currently available in English.':null,canPrepare:!['preparing','expired','disabled','new_checkout_required'].includes(phase),busy:phase==='preparing'};
}
