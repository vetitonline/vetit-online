import {getAppointmentDashboard,sendAppointmentCommand} from './appointment-lifecycle-client.js';
import {formatAppointmentAmount} from './appointment-lifecycle.js';
import {projectProviderBookings,prepareProviderBookingReview,sameProviderBookingReview,verifyProviderBookingOutcome} from './provider-booking-records.js';
const time=value=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(value));
const labels={confirm:'Confirm appointment',complete:'Mark appointment completed',cancel:'Cancel as provider'};
export function describeProviderBooking(review){
 const b=review.booking;
 return{heading:'Review provider appointment action',details:labels[review.action]+' · Booking '+b.id+' · '+time(b.startsAt)+' – '+time(b.endsAt)+' IST · '+formatAppointmentAmount(b.priceMinor,b.currency)+'.',consequence:review.action==='cancel'?'Provider cancellation closes the booked time and may require refund review. No charge or refund is executed here.':'This updates the customer’s appointment status. No charge or refund is executed here.',confirmLabel:labels[review.action]};
}
export async function submitReviewedProviderBooking({review,signal,read=getAppointmentDashboard,send=sendAppointmentCommand,now=Date.now}){
 const opts={expectedUserId:review.actorId,businessId:review.businessId,signal};
 const current=async()=>{
  if(signal?.aborted)throw Error('Appointment change interrupted.');
  const dashboard=await read(opts);
  if(signal?.aborted)throw Error('Appointment change interrupted.');
  return {dashboard,view:projectProviderBookings(dashboard,review.actorId,review.businessId)};
 };
 const before=await current();
 if(!sameProviderBookingReview(review,before.view,now()))throw Object.assign(Error('Appointment changed. Review again.'),{status:409});
 if(signal?.aborted)throw Error('Appointment change interrupted.');
 let receipt;
 const command=prepareProviderBookingReview(before.view,review.action,review.booking.id,now()).command;
 try{receipt=await send(command,opts);}catch(error){if([400,401,403,404,409,415,422].includes(error?.status))throw error;}
 const after=await current();
 if(!verifyProviderBookingOutcome(after.view,review))throw Error('Appointment change not confirmed.');
 const acknowledged=receipt?.bookingId===review.booking.id&&receipt.status===after.view.bookings.find(b=>b.id===review.booking.id).status;
 if(receipt&&(receipt.bookingId!==undefined||receipt.status!==undefined)&&!acknowledged)throw Error('Appointment response conflicts with refreshed records.');
 return{dashboard:after.dashboard,message:({confirm:'Appointment confirmation',complete:'Appointment completion',cancel:'Provider cancellation'}[review.action])+' verified in refreshed records.'+(acknowledged?'':' The original response was not confirmed; the exact booking records verified the change.')};
}
