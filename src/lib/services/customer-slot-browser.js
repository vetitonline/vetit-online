import {getAppointmentDashboard,getAppointmentPolicy,sendAppointmentCommand} from './appointment-lifecycle-client.js';
import {appointmentId,normalizeAppointmentPolicy,previewAppointmentReschedule} from './appointment-lifecycle.js';
import {requestAppointmentSlots} from './appointment-client.js';
import {indiaSlotDate,parseAppointmentSlotQuery,parseAppointmentTimestamp,sameAppointmentInstant} from './appointment-slots.js';
const format=v=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(v));
const sameSlot=(a,b)=>a.id===b.id&&sameAppointmentInstant(a.startsAt,b.startsAt)&&sameAppointmentInstant(a.endsAt,b.endsAt);
/** Public availability navigator. No writes from selection or pagination.
 * Only explicit review invokes the caller's account-bound booking transaction. */
export function bindCustomerSlotBrowser(form,{read=requestAppointmentSlots,externalBusy=()=>false,now=Date.now}={}){
 const q=s=>form.querySelector(s),date=q('[name=localDate]'),rows=q('[data-slot-list]'),label=q('[data-slot-page]'),status=q('[data-slot-status]'),prev=q('[data-slot-prev]'),next=q('[data-slot-next]'),all=q('[data-slot-all]'),load=q('[data-slot-load]'),review=q('[data-slot-review]'),details=q('[data-slot-summary]'),confirm=q('[data-slot-confirm]'),cancel=q('[data-slot-cancel]');
 let scope=null,selection={},stack=[],page=null,chosen=null,controller=null,epoch=0,busy=false,blocked=false,message='';
 function sync(){
  const off=!scope||busy||Boolean(chosen)||blocked||externalBusy();
  date.disabled=load.disabled=all.disabled=off;prev.disabled=off||!stack.length;next.disabled=off||!page?.nextCursor;
  label.textContent=page?.localDate?page.localDate+' · IST · Page '+(stack.length+1):page?'Available times in the next 14 days':'';
  status.textContent=message;rows.replaceChildren();
  for(const slot of page?.slots??[]){
   const b=document.createElement('button');b.type='button';b.textContent='Review '+format(slot.startsAt)+' – '+format(slot.endsAt)+' IST';b.disabled=off;
   b.addEventListener('click',()=>{if(off||busy||chosen||blocked||externalBusy())return;chosen=slot;message='';sync();confirm.focus();});rows.append(b);
  }
  if(page&&!page.slots.length){const p=document.createElement('p');p.textContent=page.localDate?'No available times on this date.':'No times found in the next 14 days.';rows.append(p);}
  if(page?.truncated&&!page.localDate){const p=document.createElement('p');p.textContent='Choose a date to view all pages of available times.';rows.append(p);}
  review.hidden=!chosen;details.textContent=chosen?scope.reviewText+' · '+format(chosen.startsAt)+' – '+format(chosen.endsAt)+' IST':'';
  confirm.disabled=cancel.disabled=!chosen||busy||externalBusy()||blocked;
 }
 function clear(){epoch++;controller?.abort();controller=null;scope=null;selection={};stack=[];page=null;chosen=null;busy=false;blocked=false;message='';sync();}
 async function readPage(query={},pages=[],initial=false){
  if(!scope||busy||chosen||blocked||!initial&&externalBusy())return;
  controller?.abort();const signalController=new AbortController(),serial=++epoch,current=scope;controller=signalController;busy=true;page=null;message='Loading appointment times…';sync();
  try{
   const value=await read({serviceListingId:current.serviceId,...query,signal:signalController.signal});
   if(epoch!==serial||scope!==current)return;
   // Preserve the server cursor even when the current appointment is excluded.
   page={...value,slots:value.slots.filter(slot=>slot.id!==current.excludeSlotId)};selection=query;stack=pages;message='';
  }catch{if(epoch===serial)message='Appointment times could not be loaded. Try another date.';}
  finally{if(epoch===serial){busy=false;controller=null;sync();}}
 }
 form.addEventListener('submit',event=>{event.preventDefault();if(!scope||busy||chosen||blocked||externalBusy())return;try{parseAppointmentSlotQuery(new URLSearchParams({serviceListingId:scope.serviceId,localDate:date.value}),now());void readPage({localDate:date.value},[]);}catch{message='Choose a valid date in the next 30 days.';sync();}});
 next.addEventListener('click',()=>{if(!next.disabled)void readPage({localDate:selection.localDate,...page.nextCursor},[...stack,page.nextCursor]);});
 prev.addEventListener('click',()=>{if(!prev.disabled){const pages=stack.slice(0,-1);void readPage({localDate:selection.localDate,...pages.at(-1)},pages);}});
 all.addEventListener('click',()=>{if(!all.disabled)void readPage({},[]);});
 cancel.addEventListener('click',()=>{if(!cancel.disabled){chosen=null;sync();}});
 confirm.addEventListener('click',async()=>{
  if(confirm.disabled||!scope||!chosen||busy||blocked||externalBusy())return;
  const current=scope,slot=chosen,serial=++epoch,abort=new AbortController();controller=abort;busy=true;message='Checking the selected time…';sync();
  let dispatched=false;
  try{
   const fresh=await read({serviceListingId:current.serviceId,slotId:slot.id,signal:abort.signal});
   if(epoch!==serial||scope!==current)return;
   if(fresh.slots.length!==1||!sameSlot(fresh.slots[0],slot)||Date.parse(slot.startsAt)<=now()){chosen=null;page=null;message='This time is no longer available. Choose a date again.';return;}
   dispatched=true;
   const result=await current.onConfirm(slot,abort.signal);
   if(epoch!==serial||scope!==current)return;
   chosen=null;page=null;blocked=Boolean(current.singleChange);message=result;
  }catch{if(epoch===serial){chosen=null;page=null;blocked=dispatched;message=dispatched?'Request not confirmed. Refresh your appointments and check your records before trying again.':'Unable to verify the selected time. Choose a date again.';}}
  finally{if(epoch===serial){busy=false;controller=null;sync();}}
 });
 return{setScope(value){clear();scope=value;date.value=indiaSlotDate(now());date.min=date.value;date.max=indiaSlotDate(now()+30*86400000);if(scope)void readPage({},[],true);else sync();},sync,clear};
}

/** Cookie-authenticated website booking with the same exact account, reviewed
 * quote and receipt checks as the native path. Never replay a lost response. */
export async function submitReviewedCustomerBooking({serviceId,actorId,slot,quote,signal,read=getAppointmentDashboard,readPolicy=getAppointmentPolicy,send=sendAppointmentCommand,now=Date.now}){
 const actor=appointmentId(actorId),service=appointmentId(serviceId),slotId=appointmentId(slot.id),options={expectedUserId:actor,signal};
 const quoteKey=value=>JSON.stringify([value.title,value.priceMinor,value.currencyCode,normalizeAppointmentPolicy(value.policy)]);
 const policyKey=value=>JSON.stringify(normalizeAppointmentPolicy(value));
 const requested=()=>{if(signal?.aborted||Date.parse(slot.startsAt)<=now())throw Error('Appointment time changed.');};
 const current=await readPolicy(service,{signal});requested();
 if(quoteKey(current)!==quoteKey(quote))throw Error('Price or terms changed.');
 const dashboard=async()=>{const d=await read(options);if(d.actorId!==actor||d.truncated||!Array.isArray(d.bookings)||d.bookings.some(b=>b.customer_profile_id!==actor))throw Error('Incomplete appointment records.');return d;};
 const before=await dashboard();requested();
 const active=b=>b.customer_profile_id===actor&&b.appointment_slot_id===slotId&&['requested','confirmed'].includes(b.status);
 if(before.bookings.some(active))return {message:'An active request already exists for this time. Check your bookings.',dashboard:before};
 let receipt=null,result;
 try{result=await send({action:'book',marketCode:'IN',slotId,expectedPriceMinor:quote.priceMinor,expectedCurrencyCode:quote.currencyCode,expectedPolicy:quote.policy},options);}
 catch(error){if([400,401,403,404,409,415,422].includes(error?.status))throw error;}
 if(result){try{receipt=appointmentId(result.bookingId);}catch{/* A malformed receipt still requires read-only reconciliation. */}}
 if(signal?.aborted)throw Error('Request not confirmed.');
 const after=await dashboard();
 const matches=after.bookings.filter(b=>active(b)&&b.service_listing_id===service&&(!receipt||b.id===receipt)&&sameAppointmentInstant(b.requested_start,slot.startsAt)&&sameAppointmentInstant(b.requested_end,slot.endsAt)&&b.price_minor===quote.priceMinor&&b.currency_code===quote.currencyCode&&policyKey(b.lifecycle_policy_snapshot)===policyKey(quote.policy));
 if(matches.length!==1)throw Error('Request not confirmed.');
 return{message:receipt?'Appointment request verified. Provider confirmation is still required.':'The requested slot is now in your bookings. The original response was not confirmed.',dashboard:after};
}

/** Account- and revision-bound website replacement. The public slot browser
 * has already confirmed that the exact replacement is still available; the
 * existing transaction checks the slot and saved policy under its lock. */
export async function submitReviewedCustomerReschedule({actorId,booking,slot,signal,read=getAppointmentDashboard,send=sendAppointmentCommand,now=Date.now}){
 const actor=appointmentId(actorId),bookingId=appointmentId(booking.id),service=appointmentId(booking.service_listing_id),oldSlot=appointmentId(booking.appointment_slot_id),replacement=appointmentId(slot.id);
 const policy=normalizeAppointmentPolicy(booking.lifecycle_policy_snapshot);
 const revision=booking.lifecycle_revision,price=booking.price_minor,currency=booking.currency_code;
 const unchangedPolicy=row=>JSON.stringify(normalizeAppointmentPolicy(row.lifecycle_policy_snapshot))===JSON.stringify(policy);
 const active=row=>['requested','confirmed'].includes(row.status);
 if(booking.customer_profile_id!==actor||replacement===oldSlot||!active(booking)||!Number.isInteger(revision)||revision<1||revision>=2147483647||!Number.isSafeInteger(price)||price<0||! /^[A-Z]{3}$/.test(currency)||parseAppointmentTimestamp(slot.endsAt)<=parseAppointmentTimestamp(slot.startsAt))throw Error('Invalid replacement review.');
 const eligible=()=>{if(signal?.aborted||parseAppointmentTimestamp(slot.startsAt)<=now()||!previewAppointmentReschedule({policy,startsAt:booking.requested_start,now:now()}))throw Object.assign(Error('Appointment changed.'),{status:409});};
 const options={expectedUserId:actor,signal};
 const dashboard=async()=>{const d=await read(options);if(d.actorId!==actor||!Array.isArray(d.bookings)||d.bookings.some(b=>b.customer_profile_id!==actor)||new Set(d.bookings.map(b=>b.id)).size!==d.bookings.length)throw Error('Incomplete appointment records.');return d;};
 const sameTerms=row=>row.service_listing_id===service&&row.price_minor===price&&row.currency_code===currency&&unchangedPolicy(row);
 eligible();const before=await dashboard(),current=before.bookings.find(b=>b.id===bookingId);
 if(!current||!active(current)||current.status!==booking.status||current.lifecycle_revision!==revision||current.appointment_slot_id!==oldSlot||!sameTerms(current)||!sameAppointmentInstant(current.requested_start,booking.requested_start)||!sameAppointmentInstant(current.requested_end,booking.requested_end))throw Object.assign(Error('Appointment changed.'),{status:409});
 eligible();let result,receipt=null;
 try{result=await send({action:'reschedule',bookingId,slotId:replacement,expectedRevision:revision},options);}
 catch(error){if([400,401,403,404,409,415,422].includes(error?.status))throw error;}
 if(result){try{receipt=appointmentId(result.bookingId);}catch{/* Verify the database even after an unconfirmed response. */}}
 if(signal?.aborted)throw Error('Change not confirmed.');
 const after=await dashboard(),moved=after.bookings.find(b=>b.id===bookingId);
 if(!moved||!active(moved)||receipt&&receipt!==bookingId||!Number.isSafeInteger(moved.lifecycle_revision)||moved.lifecycle_revision<=revision||moved.appointment_slot_id!==replacement||!sameTerms(moved)||!sameAppointmentInstant(moved.requested_start,slot.startsAt)||!sameAppointmentInstant(moved.requested_end,slot.endsAt))throw Error('Change not confirmed.');
 return{message:receipt?'Appointment rescheduled and verified. Your agreed price and saved terms are unchanged.':'The replacement time is now in your booking. The original response was not confirmed.',dashboard:after};
}
