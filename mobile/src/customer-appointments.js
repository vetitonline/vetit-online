import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {appointmentId,normalizeAppointmentPolicy,normalizeAppointmentCommand,previewAppointmentCancellation,previewAppointmentReschedule} from '../../src/lib/services/appointment-lifecycle.js';
import {parseAppointmentTimestamp,parseAppointmentSlotQuery,indiaSlotDate,APPOINTMENT_DAY_PAGE_LIMIT,sameAppointmentInstant} from '../../src/lib/services/appointment-slots.js';
import {getAppointmentDashboard,sendAppointmentCommand} from '../../src/lib/services/appointment-lifecycle-client.js';
import {requestAppointmentSlots} from '../../src/lib/services/appointment-client.js';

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
  try{return [...(previewAppointmentCancellation({policy:row.policy,startsAt:row.startsAt,now}).allowed?['cancel']:[]),...(row.slotId&&previewAppointmentReschedule({policy:row.policy,startsAt:row.startsAt,now})?['reschedule']:[])];}catch{return [];}
 }
 if(kind==='waitlist'&&['waiting','offered'].includes(row.status))return ['leaveWaitlist'];
 if(kind==='offers'&&row.status==='offered'&&Date.parse(row.expiresAt)>now&&Date.parse(row.startsAt)>now)return ['acceptOffer','declineOffer'];
 return [];
}
const kinds={cancel:'bookings',reschedule:'bookings',leaveWaitlist:'waitlist',acceptOffer:'offers',declineOffer:'offers'};
const sameInstant=sameAppointmentInstant;
function replacementSlots(response,booking,now,query={},pageNumber=1){
 if(response?.serviceListingId!==booking.serviceId||!Array.isArray(response.slots)||response.slots.length>100||typeof response.truncated!=='boolean'||!['available','empty'].includes(response.state)|| (response.state==='available')!==Boolean(response.slots.length))throw Error('Invalid replacement availability');
 const slots=unique(response.slots.map(slot=>({id:id(slot.id),...interval(slot.startsAt,slot.endsAt)})));
 if(query.slotId&&(response.slotId!==query.slotId||response.truncated||slots.length>1||slots.some(slot=>slot.id!==query.slotId)))throw Error('Invalid exact replacement slot');
 if(query.localDate){
  if(response.localDate!==query.localDate||slots.length>APPOINTMENT_DAY_PAGE_LIMIT||response.truncated!==Boolean(response.nextCursor)||slots.some(slot=>indiaSlotDate(Date.parse(slot.startsAt))!==query.localDate))throw Error('Invalid replacement calendar page');
  if(response.truncated&&(slots.length!==APPOINTMENT_DAY_PAGE_LIMIT||response.nextCursor.afterId!==slots.at(-1).id||response.nextCursor.afterStart!==slots.at(-1).startsAt))throw Error('Invalid replacement cursor');
 }
 return {booking,slots:slots.filter(slot=>slot.id!==booking.slotId&&Date.parse(slot.startsAt)>now),truncated:response.truncated,localDate:query.localDate??null,nextCursor:response.nextCursor??null,pageNumber};
}
const matchingSlot=(list,selected)=>list.slots.some(slot=>slot.id===selected.id&&sameInstant(slot.startsAt,selected.startsAt)&&sameInstant(slot.endsAt,selected.endsAt));

function getRow(data,action,rowId){return data?.[kinds[action]]?.find(row=>row.id===rowId);}
function commandFor(action,row,replacement){
 return normalizeAppointmentCommand(action==='cancel'?{action,bookingId:row.id,expectedRevision:row.revision,providerCancellation:false}:action==='reschedule'?{action,bookingId:row.id,slotId:replacement.id,expectedRevision:row.revision}:action==='leaveWaitlist'?{action,entryId:row.id}:{action,offerId:row.id});
}
function receiptMatches(action,row,receipt){
 if(action==='cancel')return receipt?.bookingId===row.id&&receipt.status==='cancelled';
 if(action==='reschedule')return receipt?.bookingId===row.id;
 if(action==='leaveWaitlist')return receipt?.status==='left';
 if(action==='declineOffer')return receipt?.status==='declined';
 try{return !!id(receipt?.bookingId);}catch{return false;}
}
function verifiedResult(data,operation,receipt){
 const {action,row}=operation,next=getRow(data,action,row.id);
 if(action==='cancel')return next?.status==='cancelled'&&next.revision>row.revision&&next.serviceId===row.serviceId;
 if(action==='reschedule'){const slot=operation.replacement;return !!next&&['requested','confirmed'].includes(next.status)&&next.revision>row.revision&&next.serviceId===row.serviceId&&next.slotId===slot.id&&sameInstant(next.startsAt,slot.startsAt)&&sameInstant(next.endsAt,slot.endsAt)&&next.priceMinor===row.priceMinor&&next.currency===row.currency&&JSON.stringify(next.policy)===JSON.stringify(row.policy);}
 if(action==='leaveWaitlist')return next?.status==='left';
 if(action==='declineOffer')return next?.status==='declined';
 if(next?.status!=='accepted'||!next.bookingId||receipt&&receipt.bookingId!==next.bookingId)return false;
 const booking=data.bookings.find(b=>b.id===next.bookingId);
 return !!booking&&booking.slotId===row.slotId&&booking.priceMinor===row.priceMinor&&booking.currency===row.currency&&booking.startsAt===row.startsAt&&booking.endsAt===row.endsAt;
}
/** Dedicated customer-only workspace. No provider mode, no automatic write retries. */
export function createCustomerAppointments({session,apiBaseUrl,testApiOrigin,render,read=getAppointmentDashboard,send=sendAppointmentCommand,readSlots=requestAppointmentSlots,timeoutMs=10000,now=Date.now}){
 const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>15000)throw Error('Invalid timeout');
 let owner=session.snapshot()?.userId??null,epoch=0,disposed=false,controller,pending=null,data=null,prepared=null,unconfirmed=null,receipt=null,alternatives=null,slotSelection={},slotPages=[];
 const emit=(phase,review=null,verified=false)=>{if(!disposed)render({phase,data,review,verified,alternatives});};
 function clear(){epoch++;controller?.abort();controller=undefined;pending=null;data=null;prepared=null;unconfirmed=null;receipt=null;alternatives=null;slotSelection={};slotPages=[];emit('signin');}
 const unsub=session.subscribe(identity=>{const next=identity?.userId??null;if(next!==owner){owner=next;clear();}});
 function run(operation=null,slotBooking=null,slotQuery={},pages=[]){
  if(disposed)return Promise.resolve();
  if(pending)return pending;
  if(!owner){clear();return Promise.resolve();}
  const initial=owner,generation=++epoch,current=new AbortController();controller=current;
  const currentIdentity=()=>!disposed&&epoch===generation&&owner===initial&&!current.signal.aborted;
  let timer,dispatched=false;
  // Hide records during authentication/network work; preserve only the reviewed operation locally.
  data=null;prepared=null;alternatives=null;emit(operation?'saving':'loading');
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
   if(slotBooking){
    const booking=getRow(fresh,'reschedule',slotBooking.id);
    if(JSON.stringify(booking)!==JSON.stringify(slotBooking)||!customerAppointmentActions('bookings',booking,now()).includes('reschedule'))throw Object.assign(Error('Appointment changed'),{status:409});
    const available=await readSlots({baseUrl,serviceListingId:booking.serviceId,...slotQuery,signal:current.signal});requireCurrent();
    await options();requireCurrent();
    alternatives=replacementSlots(available,booking,now(),slotQuery,pages.length+1);slotSelection=slotQuery;slotPages=pages;
    if(!customerAppointmentActions('bookings',booking,now()).includes('reschedule'))throw Object.assign(Error('Appointment changed'),{status:409});
   }
   if(operation){
    const row=getRow(fresh,operation.action,operation.row.id);
    if(JSON.stringify(row)!==JSON.stringify(operation.row)||!customerAppointmentActions(kinds[operation.action],row,now()).includes(operation.action))throw Object.assign(Error('Appointment changed'),{status:409});
    if(operation.action==='reschedule'){
     const exact={slotId:operation.replacement.id};
     const available=await readSlots({baseUrl,serviceListingId:row.serviceId,...exact,signal:current.signal});requireCurrent();
     if(!matchingSlot(replacementSlots(available,row,now(),exact),operation.replacement))throw Object.assign(Error('Replacement slot changed'),{status:409});
    }
    const opts=await options();requireCurrent();
    // Time-dependent eligibility is checked again immediately before dispatch.
    if(!customerAppointmentActions(kinds[operation.action],row,now()).includes(operation.action)||(operation.replacement&&Date.parse(operation.replacement.startsAt)<=now()))throw Object.assign(Error('Appointment changed'),{status:409});
    dispatched=true;
    const result=await send(commandFor(operation.action,row,operation.replacement),opts);requireCurrent();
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
    }else emit(slotBooking?'slots':'ready');
   }).catch(error=>{
    if(disposed||epoch!==generation)return;
    data=null;alternatives=null;
    if(operation&&dispatched&&![400,401,403,404,409,415,422].includes(error?.status))unconfirmed=operation;
    // Once a receipt was obtained, even a later authorization/reload failure is unconfirmed.
    if(operation&&receipt)unconfirmed=operation;
    if(!unconfirmed)receipt=null;
    emit(error?.status===401?'signin':unconfirmed?'uncertain':error?.status===409?'changed':'error');
   }).finally(()=>{clearTimeout(timer);if(epoch===generation){pending=null;controller=undefined;}});
  pending=task;return task;
 }
 function prepare(action,rowId){
  if(disposed||pending||prepared||unconfirmed||alternatives||!owner||!data||action==='reschedule')return false;
  const row=getRow(data,action,rowId);
  if(!customerAppointmentActions(kinds[action],row,now()).includes(action))return false;
  prepared={action,row};emit('review',prepared);return true;
 }
 function loadSlots(bookingId){
  if(disposed||pending||prepared||unconfirmed||!owner||!data)return Promise.resolve();
  const booking=getRow(data,'reschedule',bookingId);
  if(!customerAppointmentActions('bookings',booking,now()).includes('reschedule'))return Promise.resolve();
  return run(null,booking);
 }
 function browseSlots(query,pages){
  if(disposed||pending||prepared||unconfirmed||!owner||!alternatives)return Promise.resolve();
  return run(null,alternatives.booking,query,pages);
 }
 function loadSlotDay(localDate){
  if(!alternatives)return Promise.resolve();
  try{parseAppointmentSlotQuery(new URLSearchParams({serviceListingId:alternatives.booking.serviceId,localDate}),now());}catch{return Promise.resolve();}
  return browseSlots({localDate},[]);
 }
 function nextSlotPage(){const cursor=alternatives?.nextCursor;if(!slotSelection.localDate||!cursor)return Promise.resolve();return browseSlots({localDate:slotSelection.localDate,...cursor},[...slotPages,cursor]);}
 function previousSlotPage(){if(!slotSelection.localDate||!slotPages.length)return Promise.resolve();const pages=slotPages.slice(0,-1);return browseSlots({localDate:slotSelection.localDate,...pages.at(-1)},pages);}
 function prepareReplacement(slotId){
  if(disposed||pending||prepared||unconfirmed||!owner||!alternatives)return false;
  const {booking,slots}=alternatives;
  const row=getRow(data,'reschedule',booking.id),replacement=slots.find(slot=>slot.id===slotId);
  if(!replacement||Date.parse(replacement.startsAt)<=now()||JSON.stringify(row)!==JSON.stringify(booking)||!customerAppointmentActions('bookings',row,now()).includes('reschedule'))return false;
  prepared={action:'reschedule',row,replacement};alternatives=null;emit('review',prepared);return true;
 }
 function confirm(){if(pending)return pending;if(!prepared)return Promise.resolve();return run(prepared);}
 function cancel(){if(!pending&&(prepared||alternatives)){prepared=null;alternatives=null;emit('ready');}}
 return {load:()=>run(),prepare,loadSlots,loadSlotDay,nextSlotPage,previousSlotPage,loadDefaultSlots:()=>browseSlots({},[]),prepareReplacement,confirm,cancel,clear,dispose(){disposed=true;clear();unsub();}};
}
