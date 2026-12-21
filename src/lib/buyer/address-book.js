import {normalizeAddressId,normalizeAddressInput} from './validation.js';
import {isAddressRevision,normalizeAddressEdit} from './address-edit.js';
export class AddressBookError extends Error{constructor(status=503){super('Saved addresses are unavailable.');this.status=status;}}
const fail=status=>{throw new AddressBookError(status);};
export function newDeliveryAddress(input){
 const a=normalizeAddressInput({...input,id:null,countryCode:'IN',latitude:null,longitude:null});
 if(!a.postalCode||!a.stateRegion)fail(400);
 return a;
}
function project(row){
 if(!row||typeof row!=='object'||Array.isArray(row)||typeof row.is_default!=='boolean'||! /^[A-Z]{2}$/.test(row.country_code))fail(503);
 const id=normalizeAddressId(row.id).toLowerCase();
 const data=normalizeAddressInput({id,label:row.label,recipientName:row.recipient_name,phone:row.phone,addressLine1:row.address_line1,addressLine2:row.address_line2,locality:row.locality,city:row.city,stateRegion:row.state_region,postalCode:row.postal_code,countryCode:row.country_code,isDefault:row.is_default});
 if(!isAddressRevision(row.updated_at))fail(503);
 return {...data,id,updatedAt:row.updated_at};
}
export async function requestBuyerAddresses({baseUrl,accessToken,expectedUserId,signal,command,fetchImpl=fetch}={}){
 let origin;try{origin=new URL(baseUrl??globalThis.location?.origin);}catch{fail(400);}
 if(!['http:','https:'].includes(origin.protocol)||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)fail(400);
 if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))fail(401);
 if(expectedUserId!==undefined){try{normalizeAddressId(expectedUserId);}catch{fail(400);}}
 const editing=Boolean(command?.id);
 const body=command===undefined?undefined:JSON.stringify(editing?normalizeAddressEdit(command):newDeliveryAddress(command));
 let response;try{response=await fetchImpl(new URL('/api/buyer/addresses',origin),{method:body?(editing?'PATCH':'POST'):'GET',headers:{accept:'application/json',...(expectedUserId?{'x-vetit-expected-user':expectedUserId}:{}),...(accessToken?{authorization:'Bearer '+accessToken}:{}),...(body?{'content-type':'application/json'}:{})},credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',signal,...(body?{body}:{})});}catch{fail(503);}
 if(response.redirected)fail(503);
 if(!response.ok)fail(response.status);
 let data;try{data=await response.json();}catch{fail(503);}
 if(body){if(data?.state!=='saved')fail(503);try{return {addressId:normalizeAddressId(data.addressId).toLowerCase()};}catch{fail(503);}}
 if(data?.state!=='available'||!Array.isArray(data.addresses)||data.addresses.length>100)fail(503);
 try{const addresses=data.addresses.map(project);if(new Set(addresses.map(a=>a.id)).size!==addresses.length)fail(503);return addresses;}catch{fail(503);}
}
const equal=(a,b)=>Object.keys(b).every(key=>key==='id'||key==='latitude'||key==='longitude'||key==='expectedUpdatedAt'||a[key]===b[key]);
/** Both surfaces verify the same signed-in principal before and after each
 * operation. Unknown writes are not resent; a verified receipt and readback
 * are required to display success. No storage, background network, or payment. */
export function createAddressBook({userId,getIdentity,request,render,timeoutMs=10000}){
 let state={phase:'idle',addresses:[]},epoch=0,controller=null,pending=null,prepared=null,receipt=null,uncertain=false,disposed=false;
 const emit=(phase,addresses=[])=>{state={phase,addresses};if(!disposed)render(state);};
 const clear=()=>{epoch++;controller?.abort();pending=null;prepared=null;receipt=null;uncertain=false;emit('idle');};
 async function perform(mode){
  if(disposed)return;
  const generation=++epoch;const active=new AbortController();controller=active;const signal=active.signal;
  const current=()=>!disposed&&generation===epoch&&!signal.aborted;
  const before=state.addresses;let sent=false,timer;
  emit(mode==='save'?'saving':'loading');
  const verify=async()=>{const value=await getIdentity(signal);if(!current()||!value||value.userId!==userId)fail(401);return value;};
  const work=async()=>{
   const auth=await verify();
   if(mode==='save'){
    sent=true;const result=await request({command:prepared,accessToken:auth.accessToken,expectedUserId:userId,signal});
    if(!current())fail(503);
    if(prepared.id?result.addressId!==prepared.id:before.some(a=>a.id===result.addressId))fail(503);
    receipt=result.addressId;uncertain=true;
   }
   const addresses=await request({accessToken:auth.accessToken,expectedUserId:userId,signal});
   await verify();return addresses;
  };
  try{
   const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{active.abort();reject(new AddressBookError(503));},timeoutMs)});
   const addresses=await Promise.race([work(),deadline]);if(!current())return;
   if(uncertain){
    if(receipt&&prepared&&addresses.some(a=>a.id===receipt&&equal(a,prepared)&&(!prepared.id||Date.parse(a.updatedAt)>Date.parse(prepared.expectedUpdatedAt)))){prepared=null;receipt=null;uncertain=false;emit('success',addresses);}
    else emit('uncertain',addresses);
   }else emit('ready',addresses);
  }catch(error){
   if(disposed||epoch!==generation)return;
   if(sent&&(![400,401,403,404,409,415,422].includes(error?.status)||receipt))uncertain=true;
   if(error?.status===401){prepared=null;receipt=null;emit('signin');}
   else emit(uncertain?'uncertain':error?.status===409?'conflict':'error');
  }finally{clearTimeout(timer);if(epoch===generation){active.abort();pending=null;}}
 }
 function start(mode){if(disposed)return Promise.resolve();if(pending)return pending;pending=perform(mode);return pending;}
 return {
  load:()=>start('read'),
  prepare:input=>{if(disposed||pending||uncertain||!['ready','success','duplicate'].includes(state.phase))return false;try{const current=input?.id?state.addresses.find(a=>a.id===input.id&&a.countryCode==='IN'&&a.updatedAt===input.expectedUpdatedAt):null;if(input?.id&&!current)return false;prepared=current?normalizeAddressEdit({...input,isDefault:current.isDefault}):newDeliveryAddress(input);if(state.addresses.some(a=>equal(a,prepared))){prepared=null;emit('duplicate',state.addresses);return true;}emit('confirm',state.addresses);return true;}catch{return false;}},
  cancel:()=>{if(!pending&&state.phase==='confirm'){prepared=null;emit('ready',state.addresses);}},
  confirm:()=>pending??(state.phase==='confirm'&&prepared?start('save'):Promise.resolve()),
  clear,dispose:()=>{disposed=true;clear();}
 };
}
