import {getAppointmentDashboard,sendAppointmentCommand} from './appointment-lifecycle-client.js';
import {appointmentId,formatAppointmentAmount} from './appointment-lifecycle.js';
import {describeProviderBooking} from './provider-booking-browser.js';
import {describeCustomerExit} from './customer-exit-browser.js';
import {projectCustomerAppointments,prepareOfferReview,sameOfferReview,verifyOfferOutcome} from './customer-appointment-records.js';

/** Browser customer decision uses the same linked offer/entry/booking verifier
 * as native. Never resubmit after a lost or malformed acknowledgement. */
export async function submitReviewedOfferDecision({actorId,review,action,signal,read=getAppointmentDashboard,send=sendAppointmentCommand,now=Date.now}){
 const actor=appointmentId(actorId);
 if(!['acceptOffer','declineOffer'].includes(action)||!review?.offer)throw Error('Invalid offer decision.');
 const opts={expectedUserId:actor,signal},offerId=appointmentId(review.offer.id);
 const current=async()=>{
  if(signal?.aborted)throw Error('Offer decision interrupted.');
  const dashboard=await read(opts);
  if(signal?.aborted||dashboard.actorId!==actor)throw Object.assign(Error('Appointment account changed.'),{status:401});
  return {dashboard,projected:projectCustomerAppointments(dashboard,actor)};
 };
 const before=await current();
 if(!sameOfferReview(review,prepareOfferReview(before.projected,offerId,now())))throw Object.assign(Error('Waiting-list offer changed. Refresh and review it again.'),{status:409});
 if(signal?.aborted)throw Error('Offer decision interrupted.');
 let reply,receipt=null;
 try{reply=await send({action,offerId},opts);}catch(error){if([400,401,403,404,409,415,422].includes(error?.status))throw error;}
 if(reply){
  if(action==='acceptOffer'){try{receipt={bookingId:appointmentId(reply.bookingId)};}catch{/* Exact linked readback can recover malformed acknowledgement. */}}
  else if(typeof reply.status==='string')receipt={status:reply.status};
 }
 if(signal?.aborted)throw Error('Offer decision not confirmed.');
 const after=await current();
 if(!verifyOfferOutcome(after.projected,review,action,receipt))throw Error('Offer decision not confirmed.');
 const message=action==='acceptOffer'?'Offer accepted and linked appointment verified. Check your booking for provider confirmation.':'Offer declined and waiting-list entry closed. No appointment was booked by this decision.';
 return{dashboard:after.dashboard,message:message+(receipt?'':' The original response was not confirmed; your records verified the outcome.')};
}
const indiaTime=value=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(value));
export function summarizeOffer(offer){
 const p=offer.policy;
 return indiaTime(offer.startsAt)+' – '+indiaTime(offer.endsAt)+' IST · '+formatAppointmentAmount(offer.priceMinor,offer.currency)+'. Offer expires '+indiaTime(offer.expiresAt)+' IST. Cancellation '+(p.allowCustomerCancellation?'allowed':'not allowed')+'; notice '+p.noticeMinutes+' minutes; late cancellation '+(p.allowLateCancellation?'allowed':'not allowed')+'; timely refund '+p.refundBasisPoints/100+'%; late refund '+p.lateRefundBasisPoints/100+'%; rescheduling '+(p.allowReschedule?'allowed':'not allowed')+'. Late charge terms: '+(p.lateCancellationChargePermitted?p.lateCancellationChargeDisclosure:'No late charge authorized')+'.';
}

/** Accessible explicit review and a single confirmed dispatch. */
export function bindCustomerOfferDecision(panel,{externalBusy=()=>false,onReview=()=>{},timeoutMs=12000}={}){
 const q=s=>panel.querySelector(s),heading=q('[data-offer-heading]'),details=q('[data-offer-details]'),consequence=q('[data-offer-consequence]'),confirm=q('[data-offer-confirm]'),cancel=q('[data-offer-cancel]'),status=q('[data-offer-status]'),reviewPanel=q('[data-offer-review]');
 if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>15000)throw Error('Invalid offer timeout.');
 let prepared=null,busy=false,blocked=false,controller=null,epoch=0,message='';
 function sync(){
  panel.hidden=!prepared&&!message;reviewPanel.hidden=!prepared;
  const description=prepared?(prepared.review.kind==='providerBooking'?describeProviderBooking(prepared.review):['cancel','leaveWaitlist'].includes(prepared.action)?describeCustomerExit(prepared.review):{heading:prepared.action==='acceptOffer'?'Review acceptance':'Review decline',details:summarizeOffer(prepared.review.offer),consequence:prepared.action==='acceptOffer'?'Accepting creates an appointment request under these terms; no payment is collected here.':'Declining releases the offered time and closes this waiting-list entry.',confirmLabel:prepared.action==='acceptOffer'?'Confirm acceptance':'Confirm decline'}):null;
  heading.textContent=description?.heading??'';details.textContent=description?.details??'';consequence.textContent=description?.consequence??'';confirm.textContent=description?.confirmLabel??'Confirm decision';
  confirm.disabled=cancel.disabled=!prepared||busy||blocked||externalBusy();status.textContent=message;
 }
 function clear(){epoch++;controller?.abort();controller=null;prepared=null;busy=false;blocked=false;message='';onReview(false);sync();}
 function canOpen(){return !prepared&&!busy&&!blocked&&!externalBusy();}
 function open(value){
  if(!canOpen()||!value||!value.review)return false;
  const valid=value.review.kind==='providerBooking'?['confirm','complete','cancel'].includes(value.action)&&value.review.action===value.action&&!!value.review.booking:['acceptOffer','declineOffer'].includes(value.action)?!!value.review.offer:value.action==='cancel'?value.review.action==='cancel'&&!!value.review.booking:value.action==='leaveWaitlist'&&value.review.action==='leaveWaitlist'&&!!value.review.entry;
  if(!valid)return false;
  prepared=value;message='';onReview(true);sync();confirm.focus();return true;
 }
 cancel.addEventListener('click',()=>{if(cancel.disabled)return;prepared=null;message='';onReview(false);sync();});
 confirm.addEventListener('click',async()=>{
  if(confirm.disabled||!prepared||busy||blocked||externalBusy())return;
  const current=prepared,serial=++epoch,abort=new AbortController();controller=abort;busy=true;message='Submitting and checking your appointment records…';sync();
  let timer;
  try{
   const result=await Promise.race([current.onConfirm(current.review,current.action,abort.signal),new Promise((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(Error('Offer decision timed out.'));},timeoutMs);})]);
   if(epoch!==serial)return;
   blocked=true;message=result+(['acceptOffer','declineOffer'].includes(current.action)?' Refresh to review another offer.':' Refresh to manage another appointment.');
  }catch(error){if(epoch!==serial)return;blocked=true;message=[400,401,403,404,409,415,422].includes(error?.status)?'Appointment or offer changed or could not be completed. Refresh and review again.':'Decision not confirmed. Refresh your appointment records before trying again.';}
  finally{clearTimeout(timer);if(epoch===serial){busy=false;prepared=null;controller=null;onReview(false);sync();}}
 });
 return{open,canOpen,isBlocked:()=>blocked,clear,sync};
}
