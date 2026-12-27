import {createGuardedCheckoutFlow,guardedCheckoutFlowKey,guardedCheckoutFlowModel} from './guarded-checkout-flow.js';
import {mountPayablePolicyPanel} from './payable-policy-browser.js';
import {mountCheckoutStatusPanel} from './checkout-status-browser.js';
// Explicit Test host only. Not attached to the existing subtotal-only page.
export function mountGuardedCheckoutFlow({root,window,document,getIdentity,subscribeIdentity,language='en',createFlow=createGuardedCheckoutFlow,mountConsent=mountPayablePolicyPanel,mountStatus=mountCheckoutStatusPanel}){
 if(!root||typeof getIdentity!=='function'||typeof subscribeIdentity!=='function')throw Error('Missing checkout host');
 const make=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
 const prepRoot=make('section'),consentRoot=make('section'),statusRoot=make('section');root.replaceChildren(prepRoot,consentRoot,statusRoot);
 const controls={window,document,getIdentity,subscribeIdentity,language};
 const consent=mountConsent({root:consentRoot,...controls}),status=mountStatus({root:statusRoot,...controls});
 let flow=null,context=null,key=null,disposed=false,generation=0,revision=0;
 function draw(state){
  if(disposed)return;const version=generation,renderId=++revision;prepRoot.replaceChildren();
  if(!key){root.hidden=true;return;}root.hidden=false;
  const model=guardedCheckoutFlowModel(state,language);prepRoot.setAttribute('lang',model.language);prepRoot.setAttribute('dir',model.direction);
  const p=make('p',model.status);p.setAttribute('role','status');p.setAttribute('aria-live','polite');
  const b=make('button',model.prepareLabel);b.setAttribute('type','button');b.disabled=!model.canPrepare;
  b.addEventListener('click',()=>{if(!disposed&&!document.hidden&&version===generation&&renderId===revision&&!b.disabled)void flow?.prepare();});
  prepRoot.append(make('h2',model.heading));if(model.fallbackNotice){const note=make('p',model.fallbackNotice);note.setAttribute('lang','en');prepRoot.append(note);}prepRoot.append(p,b);consent.setContext(state?.consentContext??null);status.setContext(state?.statusContext??null);
 }
 function clear(){generation++;flow?.dispose();flow=null;key=null;context=null;consent.clear();status.clear();draw(null);}
 function setContext(value){
  if(disposed)return;const next=guardedCheckoutFlowKey(value);if(next===key&&flow)return;clear();
  if(!next||document.hidden)return;key=next;context={...value,selection:{...value.selection}};const version=generation;
  try{flow=createFlow({context,getIdentity:async signal=>{const v=await getIdentity(signal);if(version!==generation||v?.userId!==context?.expectedUserId)throw Error('Account changed');return v;},render:state=>{if(version===generation)draw(state);}});}catch{clear();}
 }
 const unsubscribe=subscribeIdentity(v=>{if(context&&v?.userId!==context.expectedUserId)clear();});
 const visibility=()=>{if(document.hidden)clear();};const storage=e=>{if(e.key===null||e.key==='vetit-cart-v1')clear();};
 document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',clear);window.addEventListener('storage',storage);draw(null);
 return Object.freeze({setContext,clear,dispose(){if(disposed)return;clear();disposed=true;unsubscribe();consent.dispose();status.dispose();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',clear);window.removeEventListener('storage',storage);}});
}
