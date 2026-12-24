import {getAppointmentDashboard,sendAppointmentCommand} from './appointment-lifecycle-client.js';
import {appointmentId,formatAppointmentAmount} from './appointment-lifecycle.js';
import {projectCustomerAppointments,prepareCustomerExitReview,sameCustomerExitReview,verifyCustomerExitOutcome} from './customer-appointment-records.js';

export async function submitReviewedCustomerExit({actorId,review,signal,read=getAppointmentDashboard,send=sendAppointmentCommand,now=Date.now}){
 const actor=appointmentId(actorId),action=review?.action;
 if(!['cancel','leaveWaitlist'].includes(action))throw Error('Invalid customer appointment decision.');
 const rowId=appointmentId(action==='cancel'?review.booking.id:review.entry.id),opts={expectedUserId:actor,signal};
 const current=async()=>{
  if(signal?.aborted)throw Error('Appointment decision interrupted.');
  const dashboard=await read(opts);
  if(signal?.aborted||dashboard.actorId!==actor)throw Object.assign(Error('Appointment account changed.'),{status:401});
  return{dashboard,data:projectCustomerAppointments(dashboard,actor)};
 };
 const before=await current(),fresh=prepareCustomerExitReview(before.data,action,rowId,now());
 if(!sameCustomerExitReview(review,fresh))throw Object.assign(Error('Appointment or waiting-list entry changed.'),{status:409});
 if(signal?.aborted)throw Error('Appointment decision interrupted.');
 const command=action==='cancel'?{action,bookingId:rowId,expectedRevision:fresh.booking.revision,providerCancellation:false}:{action,entryId:rowId};
 let reply,receipt=null;
 try{reply=await send(command,opts);}catch(error){if([400,401,403,404,409,415,422].includes(error?.status))throw error;}
 if(reply){
  if(action==='cancel'){try{receipt={bookingId:appointmentId(reply.bookingId),status:reply.status};}catch{/* Read-only reconciliation after invalid receipt. */}}
  else if(typeof reply.status==='string')receipt={status:reply.status};
 }
 if(signal?.aborted)throw Error('Appointment decision not confirmed.');
 const after=await current();
 if(!verifyCustomerExitOutcome(after.data,review,receipt))throw Error('Appointment decision not confirmed.');
 const message=action==='cancel'?'Appointment cancellation verified. Any refund or payment action requires separate review.':'Waiting-list departure verified. Any held offer is closed; no new appointment was booked.';
 return{dashboard:after.dashboard,message:message+(receipt?'':' The original response was not confirmed; your records verified the outcome.')};
}
const indiaTime=v=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(v));
const interval=row=>indiaTime(row.startsAt)+' – '+indiaTime(row.endsAt)+' IST';
export function describeCustomerExit(review){
 if(review.action==='cancel'){
  const b=review.booking,p=b.policy;
  return{heading:'Review cancellation',details:'Booking '+b.id+' · '+interval(b)+' · Agreed price '+formatAppointmentAmount(b.priceMinor,b.currency)+'. Saved notice '+p.noticeMinutes+' minutes; timely refund '+p.refundBasisPoints/100+'%; late cancellation '+(p.allowLateCancellation?'allowed':'not allowed')+'; late refund '+p.lateRefundBasisPoints/100+'%. Late charge terms: '+(p.lateCancellationChargePermitted?p.lateCancellationChargeDisclosure:'No late charge authorized')+'.',consequence:'This cancels the appointment and releases its reservation. Refunds and payment voids require review; this confirmation does not collect charges or issue refunds.',confirmLabel:'Confirm cancellation'};
 }
 const w=review.entry;
 return{heading:'Review leaving waiting list',details:'Entry '+w.id+' · Requested window '+interval(w)+(review.offer?' · Held offer '+interval(review.offer):''),consequence:'This closes the waiting-list entry and releases any held offer. It does not cancel an existing booking or create an appointment.',confirmLabel:'Confirm leaving waiting list'};
}
