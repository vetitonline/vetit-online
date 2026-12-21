import {normalizeAddressId} from '../buyer/validation.js';
import {isAddressRevision} from '../buyer/address-edit.js';
import {AddressBookError} from '../buyer/address-book.js';

// This review exposes no address to the quote API and doesn't imply carrier
// coverage, a shipping fee, a stock reservation or an order.
export function deliveryChoices(addresses){
 if(!Array.isArray(addresses)||addresses.length>100)throw new AddressBookError(503);
 const seen=new Set(),choices=[];
 for(const a of addresses){
  let id;try{id=normalizeAddressId(a?.id).toLowerCase();}catch{throw new AddressBookError(503);}
  if(seen.has(id)||!isAddressRevision(a.updatedAt))throw new AddressBookError(503);
  seen.add(id);
  if(a.countryCode!=='IN'||!a.stateRegion?.trim()||!/^\d{6}$/.test(a.postalCode??''))continue;
  const summary=[a.addressLine1,a.addressLine2,a.locality,a.city,a.stateRegion,a.postalCode].filter(Boolean);
  if(!a.recipientName?.trim()||!a.addressLine1?.trim()||!a.city?.trim()||summary.some(x=>typeof x!=='string'||x.length>200))throw new AddressBookError(503);
  choices.push({id,revision:a.updatedAt,label:a.label||a.recipientName,recipient:a.recipientName,summary:summary.join(', '),isDefault:a.isDefault===true});
 }
 return choices;
}
const blank=phase=>({phase,choices:[],selectedId:null});
/** Ephemeral, identity-verified read-only selection. Re-read before accepting
 * any address; edits, deletion, account/cart changes invalidate the selection. */
export function createDeliveryReview({getIdentity,read,render,timeoutMs=10000}){
 if(!Number.isFinite(timeoutMs)||timeoutMs<1||timeoutMs>10000)throw Error('Invalid delivery review timeout.');
 let state=blank('idle'),principal=null,epoch=0,active=null,pending=null,disposed=false;
 const emit=value=>{state=value;if(!disposed)render(value);};
 const clear=()=>{epoch++;active?.abort();pending=null;principal=null;emit(blank('idle'));};
 function run(choice=null){
  if(disposed)return Promise.resolve();if(pending)return pending;
  const previousPrincipal=principal,generation=++epoch,controller=new AbortController(),signal=controller.signal;active=controller;
  const current=()=>!disposed&&epoch===generation&&!signal.aborted;
  emit(blank('loading'));
  let timer;
  const work=async()=>{
   const before=await getIdentity(signal);
   if(!current()||!before?.userId||(choice&&before.userId!==previousPrincipal))throw new AddressBookError(401);
   const addresses=await read({accessToken:before.accessToken,expectedUserId:before.userId,signal});
   const after=await getIdentity(signal);
   if(!current()||after?.userId!==before.userId)throw new AddressBookError(401);
   const choices=deliveryChoices(addresses);
   return {owner:before.userId,choices};
  };
  const task=Promise.race([work(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new AddressBookError(503));},timeoutMs);})])
   .then(({owner,choices})=>{
    if(!current())return;principal=owner;
    const match=choice&&choices.find(row=>row.id===choice.id&&row.revision===choice.revision);
    // Revision and displayed address both need to match the selected snapshot.
    const same=match&&match.summary===choice.summary&&match.recipient===choice.recipient&&match.label===choice.label&&match.isDefault===choice.isDefault;
    emit({phase:choice&&!same?'changed':choices.length?'ready':'empty',choices,selectedId:same?match.id:null});
   })
   .catch(error=>{if(!disposed&&epoch===generation){principal=null;emit(blank(error?.status===401?'signin':'error'));}})
   .finally(()=>{clearTimeout(timer);controller.abort();if(epoch===generation)pending=null;});
  pending=task;return task;
 }
 return {load:()=>run(),choose:id=>{
  if(disposed||pending||!principal||!['ready','changed'].includes(state.phase))return Promise.resolve();
  const choice=state.choices.find(row=>row.id===id);
  return choice?run(choice):Promise.resolve();
 },clear,dispose:()=>{disposed=true;clear();}};
}
