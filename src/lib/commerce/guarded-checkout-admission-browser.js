import {createGuardedCheckoutContext} from './guarded-checkout-context.js';
import {mountGuardedCheckoutFlow} from './guarded-checkout-browser.js';
import {guardedCheckoutAdmissionModel} from './guarded-checkout-context.js';
// Unmounted Test shell. Only trusted page controllers supply live input.
export function mountGuardedCheckoutAdmission({root,window,document,config,getIdentity,subscribeIdentity,language='en',createAdmission=createGuardedCheckoutContext,mountFlow=mountGuardedCheckoutFlow}){
 const gate=document.createElement('section'),flowRoot=document.createElement('section');
 const fallback=document.createElement('p'),status=document.createElement('p'),button=document.createElement('button');
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');button.type='button';gate.append(fallback,status,button);root.replaceChildren(gate,flowRoot);
 const flow=mountFlow({root:flowRoot,window,document,getIdentity,subscribeIdentity,language});
 let input=null,disposed=false;
 const admission=createAdmission({config,getIdentity,render:state=>{
  if(disposed)return;const model=guardedCheckoutAdmissionModel(state.phase,language);gate.setAttribute('lang',model.language);gate.setAttribute('dir',model.direction);fallback.hidden=!model.fallbackNotice;fallback.textContent=model.fallbackNotice??'';fallback.setAttribute('lang','en');status.textContent=model.status;button.textContent=model.button;button.disabled=model.busy||!input;
  flow.setContext(state.context);
 }});
 function clear(){if(disposed)return;input=null;admission.clear();flow.clear();root.hidden=true;}
 function setInput(value){if(disposed)return;if(!value||document.hidden){clear();return;}input=value;root.hidden=false;admission.setInput(value);}
 const click=()=>{if(input&&!document.hidden&&!disposed&&!button.disabled)void admission.verify();};
 const unsubscribe=subscribeIdentity(value=>{if(input&&value?.userId!==input.expectedUserId)clear();});
 const visibility=()=>{if(document.hidden)clear();};const storage=e=>{if(e.key===null||e.key==='vetit-cart-v1')clear();};
 button.addEventListener('click',click);document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',clear);window.addEventListener('storage',storage);clear();
 return Object.freeze({setInput,clear,dispose(){if(disposed)return;clear();disposed=true;admission.dispose();flow.dispose();unsubscribe();button.removeEventListener('click',click);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',clear);window.removeEventListener('storage',storage);}});
}
