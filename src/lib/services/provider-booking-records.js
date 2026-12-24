import {appointmentId,normalizeAppointmentPolicy,normalizeAppointmentCommand} from './appointment-lifecycle.js';
import {parseAppointmentTimestamp,sameAppointmentInstant} from './appointment-slots.js';

const target={confirm:'confirmed',complete:'completed',cancel:'cancelled'};
const fail=()=>Object.assign(Error('Provider appointment changed. Refresh and review again.'),{status:409});
const scopeError=()=>Object.assign(Error('Verified provider scope unavailable.'),{status:403});
export function providerBookingActions(booking,now=Date.now()){
 if(!booking||!Number.isSafeInteger(booking.revision)||booking.revision<1||booking.revision>=2147483647)return[];
 if(booking.status==='requested')return['confirm','cancel'];
 if(booking.status==='confirmed')return[...(Number.isFinite(Date.parse(booking.endsAt))&&Date.parse(booking.endsAt)<=now?['complete']:[]),'cancel'];
 return[];
}

/** The provider RPC returns full raw booking rows. Project only reviewed fields
 * and reject account, membership, business and duplicate-record inconsistencies. */
export function projectProviderBookings(data,actorId,businessId){
 const actor=appointmentId(actorId),business=appointmentId(businessId);
 if(data?.actorId!==actor||!Array.isArray(data.providerBusinesses)||!data.providerBusinesses.some(b=>b.id===business))throw scopeError();
 if(!Array.isArray(data.bookings)||data.bookings.length>200)throw fail();
 const bookings=data.bookings.map(b=>{
  if(b.provider_business_id!==business)throw scopeError();
  if(!Number.isSafeInteger(b.lifecycle_revision)||b.lifecycle_revision<1||b.lifecycle_revision>2147483647||!Number.isSafeInteger(b.price_minor)||b.price_minor<0||typeof b.currency_code!=='string'||!/^[A-Z]{3}$/.test(b.currency_code)||typeof b.status!=='string'||!/^[a-z_]{1,32}$/.test(b.status))throw fail();
  if(parseAppointmentTimestamp(b.requested_end)<=parseAppointmentTimestamp(b.requested_start))throw fail();
  return {id:appointmentId(b.id),businessId:business,serviceId:appointmentId(b.service_listing_id),slotId:b.appointment_slot_id===null?null:appointmentId(b.appointment_slot_id),status:b.status,revision:b.lifecycle_revision,startsAt:b.requested_start,endsAt:b.requested_end,priceMinor:b.price_minor,currency:b.currency_code,policy:b.lifecycle_policy_snapshot===null?null:normalizeAppointmentPolicy(b.lifecycle_policy_snapshot)};
 });
 if(new Set(bookings.map(b=>b.id)).size!==bookings.length)throw fail();
 // Cancellation must be proved to have happened in provider mode, rather
 // than a concurrent customer cancellation of the same booking revision.
 const providerCancellations=(Array.isArray(data.events)?data.events:[]).filter(e=>e?.event_type==='cancelled'&&e.business_id===business&&e.actor_profile_id===actor&&e.details?.providerCancellation===true&&bookings.some(b=>b.id===e.booking_id)).map(e=>({bookingId:e.booking_id,slotId:e.details.slotId,startsAt:e.details.startsAt,endsAt:e.details.endsAt}));
 return{actorId:actor,businessId:business,bookings,providerCancellations};
}

const sameDetails=(a,b)=>!!a&&!!b&&a.id===b.id&&a.businessId===b.businessId&&a.serviceId===b.serviceId&&a.priceMinor===b.priceMinor&&a.currency===b.currency&&JSON.stringify(a.policy)===JSON.stringify(b.policy)&&sameAppointmentInstant(a.startsAt,b.startsAt)&&sameAppointmentInstant(a.endsAt,b.endsAt);
const scoped=(view,actor,business)=>view?.actorId===actor&&view.businessId===business;
export function prepareProviderBookingReview(view,action,bookingId,now=Date.now()){
 const actor=appointmentId(view?.actorId),business=appointmentId(view?.businessId),id=appointmentId(bookingId);
 const booking=view.bookings.find(b=>b.id===id);
 if(booking?.businessId!==business||!providerBookingActions(booking,now).includes(action))throw fail();
 const command=normalizeAppointmentCommand({action,bookingId:id,expectedRevision:booking.revision,...(action==='cancel'?{providerCancellation:true}:{})});
 return {kind:'providerBooking',actorId:actor,businessId:business,action,booking:{...booking,policy:booking.policy?{...booking.policy}:null},command};
}
export function sameProviderBookingReview(review,view,now=Date.now()){
 if(!scoped(view,review.actorId,review.businessId))return false;
 try{const current=prepareProviderBookingReview(view,review.action,review.booking.id,now).booking;return sameDetails(review.booking,current)&&current.status===review.booking.status&&current.slotId===review.booking.slotId&&current.revision===review.booking.revision;}catch{return false;}
}
export function verifyProviderBookingOutcome(view,review){
 if(!scoped(view,review.actorId,review.businessId))return false;
 const current=view.bookings.find(b=>b.id===review.booking.id);
 return sameDetails(review.booking,current)&&current.revision===review.booking.revision+1&&current.status===target[review.action]&&current.slotId===(review.action==='cancel'?null:review.booking.slotId)&&(review.action!=='cancel'||view.providerCancellations?.some(e=>e.bookingId===review.booking.id&&e.slotId===review.booking.slotId&&sameAppointmentInstant(e.startsAt,review.booking.startsAt)&&sameAppointmentInstant(e.endsAt,review.booking.endsAt))===true);
}
