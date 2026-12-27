import {blankCheckoutStatus,checkoutStatusContextKey,checkoutStatusPanelModel,createCheckoutStatusPanel} from './checkout-status-panel.js';
// Unmounted until the trusted Test checkout host supplies the exact attempt.
export function mountCheckoutStatusPanel({root,document,window,getIdentity,subscribeIdentity,language='en',createPanel=createCheckoutStatusPanel}){
 if(!root||typeof getIdentity!=='function'||typeof subscribeIdentity!=='function')throw Error('Missing checkout status host');
 let context=null,key=null,controller=null,generation=0,revision=0,disposed=false;
 function draw(state){
  if(disposed)return;const version=generation,renderId=++revision;root.replaceChildren();root.hidden=!key;if(!key)return;
  const model=checkoutStatusPanelModel(state,language);root.setAttribute('lang',model.language);root.setAttribute('dir',model.direction);
  const el=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node;};
  const status=el('p',model.status);status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const button=el('button',model.checkLabel);button.setAttribute('type','button');button.disabled=!model.canCheck;
  button.addEventListener('click',()=>{if(!disposed&&!document.hidden&&version===generation&&renderId===revision&&!button.disabled)void controller?.check();});
  root.append(el('h2',model.heading));if(model.fallbackNotice)root.append(el('p',model.fallbackNotice));root.append(el('p',model.notice),status,el('p',model.caution),button);
 }
 function clear(){generation++;controller?.dispose();controller=null;key=null;context=null;draw(blankCheckoutStatus);}
 function setContext(value){
  if(disposed)return;const next=checkoutStatusContextKey(value);if(next===key&&controller)return;
  clear();if(!next||document.hidden)return;
  context={...value};key=next;const version=generation;
  try{controller=createPanel({context,getIdentity:async signal=>{const auth=await getIdentity(signal);if(version!==generation||auth?.userId!==context?.expectedUserId)throw Error('Account changed');return auth;},render:state=>{if(version===generation)draw(state);}});draw(blankCheckoutStatus);}catch{clear();}
 }
 const unsubscribe=subscribeIdentity(identity=>{if(context&&identity?.userId!==context.expectedUserId)clear();});
 const visibility=()=>{if(document.hidden)clear();};
 document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',clear);draw(blankCheckoutStatus);
 return Object.freeze({setContext,clear,dispose(){if(disposed)return;clear();disposed=true;unsubscribe();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',clear);}});
}
