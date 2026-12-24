import {getAppointmentDashboard,getAppointmentPolicy,sendAppointmentCommand} from './appointment-lifecycle-client.js';
import {appointmentId,normalizeAppointmentPolicy,normalizeAppointmentCommand} from './appointment-lifecycle.js';
import {indiaSlotDate,indiaWaitlistWindow,parseAppointmentTimestamp,sameAppointmentInstant} from './appointment-slots.js';

const active=row=>['waiting','offered'].includes(row.status);
const quoteKey=q=>JSON.stringify([q.title,q.priceMinor,q.currencyCode,normalizeAppointmentPolicy(q.policy)]);
const rejected=message=>Object.assign(Error(message),{status:409});
const invalid=()=>Object.assign(Error('Choose a valid future waiting-list window.'),{status:422});

/** Review the service and an India-local, inclusive date range; submit once,
 * then verify the owner-scoped entry. An offer is not a booking. */
export async function submitReviewedCustomerWaitlist({actorId,serviceId,firstDate,lastDate,quote,signal,read=getAppointmentDashboard,readPolicy=getAppointmentPolicy,send=sendAppointmentCommand,now=Date.now}){
 const actor=appointmentId(actorId),service=appointmentId(serviceId);
 let window;try{window=indiaWaitlistWindow(firstDate,lastDate);}catch{throw invalid();}
 if(typeof quote?.title!=='string'||!quote.title.trim()||!Number.isSafeInteger(quote.priceMinor)||quote.priceMinor<0||! /^[A-Z]{3}$/.test(quote.currencyCode))throw invalid();
 const reviewed=quoteKey(quote),command=normalizeAppointmentCommand({action:'joinWaitlist',serviceListingId:service,marketCode:'IN',...window});
 const opts={expectedUserId:actor,signal};
 const check=()=>{if(signal?.aborted)throw Error('Waiting-list request interrupted.');if(parseAppointmentTimestamp(window.startsAt)<=now())throw rejected('Waiting-list dates changed. Review a future window.');};
 const dashboard=async()=>{
  const data=await read(opts);if(signal?.aborted)throw Error('Waiting-list request interrupted.');
  if(data.actorId!==actor||data.truncated!==false||!Array.isArray(data.waitlist)||data.waitlist.length>=200)throw Error('Incomplete waiting-list records.');
  const seen=new Set();
  for(const row of data.waitlist){
   if(row?.customer_profile_id!==actor||!['waiting','offered','accepted','left','expired'].includes(row.status)||seen.has(appointmentId(row.id))||parseAppointmentTimestamp(row.ends_at)<=parseAppointmentTimestamp(row.starts_at))throw Error('Invalid waiting-list records.');
   appointmentId(row.service_listing_id);seen.add(appointmentId(row.id));
  }
  return data;
 };
 check();const current=await readPolicy(service,{signal});check();
 if(quoteKey(current)!==reviewed)throw rejected('Service price or terms changed. Refresh and review again.');
 const before=await dashboard();check();
 if(before.waitlist.some(row=>row.service_listing_id===service&&active(row)))return{message:'You already have an active waiting-list entry for this service. Check your appointments.',dashboard:before};
 let result,receipt=null;
 try{result=await send(command,opts);}catch(error){if([400,401,403,404,409,415,422].includes(error?.status))throw error;}
 if(result){try{receipt=appointmentId(result.entryId);}catch{/* Recover only by reading records after an invalid acknowledgement. */}}
 if(signal?.aborted)throw Error('Waiting-list request not confirmed.');
 const after=await dashboard(),previous=new Set(before.waitlist.map(row=>row.id));
 const matches=after.waitlist.filter(row=>!previous.has(row.id)&&active(row)&&row.service_listing_id===service&&row.market_code==='IN'&&(!receipt||row.id===receipt)&&sameAppointmentInstant(row.starts_at,window.startsAt)&&sameAppointmentInstant(row.ends_at,window.endsAt));
 if(matches.length!==1||after.waitlist.filter(row=>row.service_listing_id===service&&active(row)).length!==1)throw Error('Waiting-list request not confirmed.');
 return{message:receipt?'Waiting-list entry verified. No appointment is booked yet.':'Waiting-list entry found in your records; the original response was not confirmed. No appointment is booked yet.',dashboard:after};
}

/** Browser review state: no dispatch until confirmation, clear on scope
 * change, lock after success or uncertain acknowledgement until refresh. */
export function bindCustomerWaitlist(form,{externalBusy=()=>false,onReview=()=>{},now=Date.now,timeoutMs=12000}={}){
 const q=s=>form.querySelector(s),first=q('[name=firstDate]'),last=q('[name=lastDate]'),prepare=q('[data-waitlist-prepare]'),confirm=q('[data-waitlist-confirm]'),cancel=q('[data-waitlist-cancel]'),review=q('[data-waitlist-review]'),summary=q('[data-waitlist-summary]'),status=q('[data-waitlist-status]');
 if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>15000)throw Error('Invalid waiting-list timeout.');
 let scope=null,chosen=null,busy=false,blocked=false,controller=null,epoch=0,message='';
 function sync(){
  const off=!scope||busy||blocked||!!chosen||externalBusy();
  first.disabled=last.disabled=prepare.disabled=off;review.hidden=!chosen;
  confirm.disabled=cancel.disabled=!chosen||busy||blocked||externalBusy();
  summary.textContent=chosen?scope.title+' · '+chosen.firstDate+' through '+chosen.lastDate+' (inclusive, IST)':'';
  status.textContent=message;
 }
 function clear(){epoch++;controller?.abort();controller=null;scope=null;chosen=null;busy=false;blocked=false;message='';onReview(false);sync();}
 form.addEventListener('submit',event=>{
  event.preventDefault();if(prepare.disabled||!scope||busy||blocked||chosen||externalBusy())return;
  try{const window=indiaWaitlistWindow(first.value,last.value);if(parseAppointmentTimestamp(window.startsAt)<=now())throw invalid();chosen={firstDate:first.value,lastDate:last.value};message='';onReview(true);sync();confirm.focus();}
  catch{message='Choose future dates starting tomorrow, up to 31 days inclusive (IST).';sync();}
 });
 cancel.addEventListener('click',()=>{if(cancel.disabled)return;chosen=null;message='';onReview(false);sync();prepare.focus();});
 confirm.addEventListener('click',async()=>{
  if(confirm.disabled||!scope||!chosen||busy||blocked||externalBusy())return;
  const current=scope,dates=chosen,serial=++epoch,abort=new AbortController();controller=abort;busy=true;message='Checking and submitting waiting-list request…';sync();
  let timer;
  try{
   const result=await Promise.race([current.onConfirm(dates,abort.signal),new Promise((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(Error('Waiting-list request timed out.'));},timeoutMs);})]);
   if(epoch!==serial||scope!==current)return;
   blocked=true;message=result;
  }catch(error){if(epoch!==serial||scope!==current)return;blocked=true;message=[400,401,403,404,409,415,422].includes(error?.status)?'Request could not be completed. Refresh and review the current service and dates.':'Request not confirmed. Refresh and check your appointments before trying again.';}
  finally{clearTimeout(timer);if(epoch===serial&&scope===current){busy=false;chosen=null;controller=null;onReview(false);sync();}}
 });
 return{setScope(value){clear();scope=value;const tomorrow=indiaSlotDate(now()+86400000);first.min=last.min=tomorrow;first.value=last.value=tomorrow;sync();},clear,sync};
}
