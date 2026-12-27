import {createPayablePolicyConsent} from './payable-policy-client.js';
import {blankPayablePolicyPanel,payablePolicyContextKey,payablePolicyPanelModel} from './payable-policy-panel.js';
// Unmounted until an authorised Test checkout host supplies a verified payable context.
// A cart subtotal, URL parameter or localStorage value is not a payable context.
export function mountPayablePolicyPanel({root,window,document,getIdentity,subscribeIdentity,language='en',createConsent=createPayablePolicyConsent}){
 if(!root||typeof getIdentity!=='function'||typeof subscribeIdentity!=='function')throw Error('Missing payable review host');
 let current=null,key=null,controller=null,disposed=false,generation=0,renderRevision=0;
 const node=(tag,text)=>{const element=document.createElement(tag);if(text!==undefined)element.textContent=text;return element;};
 function render(state){
  if(disposed)return;const renderId=++renderRevision;root.replaceChildren();root.hidden=!key;if(!key)return;
  const model=payablePolicyPanelModel(state,language),version=generation;
  root.setAttribute('lang',model.language);root.setAttribute('dir',model.direction);
  const status=node('p',model.status);status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  root.append(node('h2',model.heading));if(model.fallbackNotice)root.append(node('p',model.fallbackNotice));root.append(node('p',model.notice),status);
  for(const l of model.lines){const section=node('section');const terms=node('p',l.disclosureText);terms.setAttribute('lang','en-IN');terms.setAttribute('dir','ltr');terms.setAttribute('style','white-space:pre-wrap;overflow-wrap:anywhere');section.append(node('h3',l.title),node('p',l.sku),node('p',l.amount),node('p',l.version),node('p',l.locale),terms);root.append(section);}
  if(model.totals.length){const totals=node('dl');for(const t of model.totals)totals.append(node('dt',t.label),node('dd',t.value));root.append(totals);}
  function button(label,action,disabled=false){const b=node('button',label);b.setAttribute('type','button');b.disabled=disabled;b.addEventListener('click',()=>{if(!disposed&&!document.hidden&&version===generation&&renderId===renderRevision&&!b.disabled&&controller)void controller[action]();});return b;}
  root.append(button(model.reviewLabel,'review',!model.canReview));if(model.canAccept)root.append(button(model.acceptLabel,'accept'));
 }
 function clear(){generation++;controller?.dispose();controller=null;current=null;key=null;render(blankPayablePolicyPanel);}
 function setContext(context){
  if(disposed)return;const next=payablePolicyContextKey(context);if(next===key&&controller)return;
  clear();if(!next||document.hidden)return;
  current={...context};key=next;const version=generation;
  try{controller=createConsent({...current,...(current.expiresAtMs!==undefined?{expectedManifestDigest:current.contextRevision,expectedExpiresAtMs:current.expiresAtMs}:{}),getIdentity:async signal=>{const auth=await getIdentity(signal);if(version!==generation||auth?.userId!==current?.expectedUserId)throw Object.assign(Error('Account or checkout changed'),{status:401});return auth;},render:state=>{if(version===generation)render(state);}});render(blankPayablePolicyPanel);}catch{clear();}
 }
 const onIdentity=identity=>{if(current&&identity?.userId!==current.expectedUserId)clear();};
 const unsubscribe=subscribeIdentity(onIdentity);
 const visibility=()=>{if(document.hidden)clear();};
 const storage=event=>{if(event.key==='vetit-cart-v1'||event.key===null)clear();};
 document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',clear);window.addEventListener('storage',storage);
 render(blankPayablePolicyPanel);
 return Object.freeze({setContext,clear,dispose(){if(disposed)return;clear();disposed=true;unsubscribe();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',clear);window.removeEventListener('storage',storage);}});
}
