import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {appointmentId,normalizeAppointmentPolicy,normalizeAppointmentCommand,previewAppointmentCancellation} from '../../src/lib/services/appointment-lifecycle.js';
import {parseAppointmentTimestamp} from '../../src/lib/services/appointment-slots.js';
import {getAppointmentDashboard,sendAppointmentCommand} from '../../src/lib/services/appointment-lifecycle-client.js';

const list=(value)=>{if(!Array.isArray(value)||value.length>200)throw Error('Invalid appointment records');return value;};
const id=appointmentId;
const interval=(start,end)=>{if(parseAppointmentTimestamp(end)<=parseAppointmentTimestamp(start))throw Error('Invalid appointment interval');return{startsAt:start,endsAt:end};};
const amount=row=>{if(!Number.isSafeInteger(row.price_minor)||row.price_minor<0||! /^[A-Z]{3}$/.test(row.currency_code))throw Error('Invalid appointment price');return{priceMinor:row.price_minor,currency:row.currency_code};};
const status=value=>{if(typeof value!=='string'||! /^[a-z_]{1,32}$/.test(value))throw Error('Invalid appointment status');return value;};
const actor=(row,owner)=>{if(!row||row.customer_profile_id!==owner)throw Error('Invalid customer scope');return id(row.id);};
function unique(rows){if(new Set(rows.map(row=>row.id)).size!==rows.length)throw Error('Duplicate appointment records');return rows;}
export function projectCustomerAppointments(data,owner){
 if(typeof data?.truncated!=='boolean')throw Error('Invalid appointment records');
 const bookings=unique(list(data.bookings).map(row=>{
  const bookingId=actor(row,owner);
  if(!Number.isSafeInteger(row.lifecycle_revision)||row.lifecycle_revision<1||row.lifecycle_revision>2147483647)throw Error('Invalid appointment revision');
  // Historical bookings may not have lifecycle terms; they are visible but cannot be changed here.
  let policy=null;
  try{if(row.lifecycle_policy_snapshot)policy=normalizeAppointmentPolicy(row.lifecycle_policy_snapshot);}catch{/* read-only historical booking */}
  return {id:bookingId,serviceId:id(row.service_listing_id),slotId:row.appointment_slot_id===null?null:id(row.appointment_slot_id),status:status(row.status),revision:row.lifecycle_revision,policy,...interval(row.requested_start,row.requested_end),...amount(row)};
 }));
 const waitlist=unique(list(data.waitlist).map(row=>({id:actor(row,owner),status:status(row.status),serviceId:id(row.service_listing_id),...interval(row.starts_at,row.ends_at)})));
 const offers=unique(list(data.offers).map(row=>{
  const offerId=actor(row,owner);parseAppointmentTimestamp(row.expires_at);
  return {id:offerId,entryId:id(row.entry_id),slotId:id(row.slot_id),bookingId:row.booking_id===null?null:id(row.booking_id),status:status(row.status),expiresAt:row.expires_at,policy:normalizeAppointmentPolicy(row.policy_snapshot),...interval(row.starts_at,row.ends_at),...amount(row)};
 }));
 return {bookings,waitlist,offers,truncated:data.truncated||[bookings,waitlist,offers].some(rows=>rows.length===200)};
}
export function customerAppointmentActions(kind,row,now=Date.now()){
 if(!row)return [];
 if(kind==='bookings'&&['requested','confirmed'].includes(row.status)&&row.policy){
  try{return previewAppointmentCancellation({policy:row.policy,startsAt:row.startsAt,now}).allowed?['cancel']:[];}catch{return [];}
 }
 if(kind==='waitlist'&&['waiting','offered'].includes(row.status))return ['leaveWaitlist'];
 if(kind==='offers'&&row.status==='offered'&&Date.parse(row.expiresAt)>now&&Date.parse(row.startsAt)>now)return ['acceptOffer','declineOffer'];
 return [];
}
const kinds={cancel:'bookings',leaveWaitlist:'waitlist',acceptOffer:'offers',declineOffer:'offers'};
const blank=phase=>({phase,data:null,review:null,verified:false});
function getRow(data,action,rowId){return data?.[kinds[action]]?.find(row=>row.id===rowId);}
function commandFor(action,row){
 return normalizeAppointmentCommand(action==='cancel'?{action,bookingId:row.id,expectedRevision:row.revision,providerCancellation:false}:action==='leaveWaitlist'?{action,entryId:row.id}:{action,offerId:row.id});
}
function receiptMatches(action,row,receipt){
 if(action==='cancel')return receipt?.bookingId===row.id&&receipt.status==='cancelled';
 if(action==='leaveWaitlist')return receipt?.status==='left';
 if(action==='declineOffer')return receipt?.status==='declined';
 try{return !!id(receipt?.bookingId);}catch{return false;}
}
function verifiedResult(data,operation,receipt){
 const {action,row}=operation,next=getRow(data,action,row.id);
 if(action==='cancel')return next?.status==='cancelled'&&next.revision>row.revision&&next.serviceId===row.serviceId;
 if(action==='leaveWaitlist')return next?.status==='left';
 if(action==='declineOffer')return next?.status==='declined';
 if(next?.status!=='accepted'||!next.bookingId||receipt&&receipt.bookingId!==next.bookingId)return false;
 const booking=data.bookings.find(b=>b.id===next.bookingId);
 return !!booking&&booking.slotId===row.slotId&&booking.priceMinor===row.priceMinor&&booking.currency===row.currency&&booking.startsAt===row.startsAt&&booking.endsAt===row.endsAt;
}
/** Dedicated customer-only workspace. No provider mode, no automatic write retries. */
export function createCustomerAppointments({session,apiBaseUrl,testApiOrigin,render,read=getAppointmentDashboard,send=sendAppointmentCommand,timeoutMs=10000,now=Date.now}){
 const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>15000)throw Error('Invalid timeout');
 let owner=session.snapshot()?.userId??null,epoch=0,disposed=false,controller,pending=null,data=null,prepared=null,unconfirmed=null,receipt=null;
 const emit=(phase,review=null,verified=false)=>{if(!disposed)render({phase,data,review,verified});};
 function clear(){epoch++;controller?.abort();controller=undefined;pending=null;data=null;prepared=null;unconfirmed=null;receipt=null;emit('signin');}
 const unsub=session.subscribe(identity=>{const next=identity?.userId??null;if(next!==owner){owner=next;clear();}});
 function run(operation=null){
  if(disposed)return Promise.resolve();
  if(pending)return pending;
  if(!owner){clear();return Promise.resolve();}
  const initial=owner,generation=++epoch,current=new AbortController();controller=current;
  const currentIdentity=()=>!disposed&&epoch===generation&&owner===initial&&!current.signal.aborted;
  let timer,dispatched=false;
  // Hide records during authentication/network work; preserve only the reviewed operation locally.
  data=null;prepared=null;emit(operation?'saving':'loading');
  const requireCurrent=()=>{if(!currentIdentity())throw Error('Session changed');};
  async function options(){
   const auth=await session.getSession();requireCurrent();
   if(auth.userId!==initial)throw Object.assign(Error('Session changed'),{status:401});
   return {baseUrl,accessToken:auth.accessToken,expectedUserId:initial,signal:current.signal};
  }
  async function fetchData(){
   const opts=await options();requireCurrent();
   const result=await read(opts);requireCurrent();await options();requireCurrent();
   return projectCustomerAppointments(result,initial);
  }
  const work=async()=>{
   let fresh=await fetchData();
   if(operation){
    const row=getRow(fresh,operation.action,operation.row.id);
    if(JSON.stringify(row)!==JSON.stringify(operation.row)||!customerAppointmentActions(kinds[operation.action],row,now()).includes(operation.action))throw Object.assign(Error('Appointment changed'),{status:409});
    const opts=await options();requireCurrent();
    // Time-dependent eligibility is checked again immediately before dispatch.
    if(!customerAppointmentActions(kinds[operation.action],row,now()).includes(operation.action))throw Object.assign(Error('Appointment changed'),{status:409});
    dispatched=true;
    const result=await send(commandFor(operation.action,row),opts);requireCurrent();
    if(!receiptMatches(operation.action,row,result))throw Error('Unconfirmed appointment receipt');
    receipt=result;
    fresh=await fetchData();
   }
   return fresh;
  };
  const task=Promise.race([work(),new Promise((_,reject)=>{timer=setTimeout(()=>{current.abort();reject(Error('Timeout'));},timeoutMs);})])
   .then(fresh=>{
    if(!currentIdentity())return;
    data=fresh;
    if(operation||unconfirmed){
     const check=operation??unconfirmed;
     if(verifiedResult(fresh,check,receipt)){unconfirmed=null;receipt=null;emit('ready',null,true);}
     else{unconfirmed=check;emit('uncertain');}
    }else emit('ready');
   }).catch(error=>{
    if(disposed||epoch!==generation)return;
    data=null;
    if(operation&&dispatched&&![400,401,403,404,409,415,422].includes(error?.status))unconfirmed=operation;
    // Once a receipt was obtained, even a later authorization/reload failure is unconfirmed.
    if(operation&&receipt)unconfirmed=operation;
    if(!unconfirmed)receipt=null;
    emit(error?.status===401?'signin':unconfirmed?'uncertain':error?.status===409?'changed':'error');
   }).finally(()=>{clearTimeout(timer);if(epoch===generation){pending=null;controller=undefined;}});
  pending=task;return task;
 }
 function prepare(action,rowId){
  if(disposed||pending||prepared||unconfirmed||!owner||!data)return false;
  const row=getRow(data,action,rowId);
  if(!customerAppointmentActions(kinds[action],row,now()).includes(action))return false;
  prepared={action,row};emit('review',prepared);return true;
 }
 function confirm(){if(pending)return pending;if(!prepared)return Promise.resolve();return run(prepared);}
 function cancel(){if(!pending&&prepared){prepared=null;emit('ready');}}
 return {load:()=>run(),prepare,confirm,cancel,clear,dispose(){disposed=true;clear();unsub();}};
}
