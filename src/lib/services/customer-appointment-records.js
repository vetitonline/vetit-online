import {projectAppointmentFinance} from './appointment-finance.js';
import {appointmentId,normalizeAppointmentPolicy,previewAppointmentCancellation} from './appointment-lifecycle.js';
import {parseAppointmentTimestamp,sameAppointmentInstant} from './appointment-slots.js';

const list=(value)=>{if(!Array.isArray(value)||value.length>200)throw Error('Invalid appointment records');return value;};
const id=appointmentId;
const interval=(start,end)=>{if(parseAppointmentTimestamp(end)<=parseAppointmentTimestamp(start))throw Error('Invalid appointment interval');return{startsAt:start,endsAt:end};};
const amount=row=>{if(!Number.isSafeInteger(row.price_minor)||row.price_minor<0||! /^[A-Z]{3}$/.test(row.currency_code))throw Error('Invalid appointment price');return{priceMinor:row.price_minor,currency:row.currency_code};};
const status=value=>{if(typeof value!=='string'||! /^[a-z_]{1,32}$/.test(value))throw Error('Invalid appointment status');return value;};
const actor=(row,owner)=>{if(!row||row.customer_profile_id!==owner)throw Error('Invalid customer scope');return id(row.id);};
function unique(rows){if(new Set(rows.map(row=>row.id)).size!==rows.length)throw Error('Duplicate appointment records');return rows;}
export function projectCustomerAppointments(data,owner){
 if(typeof data?.truncated!=='boolean'||data.actorId!==undefined&&data.actorId!==owner)throw Error('Invalid appointment records');
 const bookings=unique(list(data.bookings).map(row=>{
  const bookingId=actor(row,owner);
  if(!Number.isSafeInteger(row.lifecycle_revision)||row.lifecycle_revision<1||row.lifecycle_revision>2147483647)throw Error('Invalid appointment revision');
  // Historical bookings may not have lifecycle terms; they are visible but cannot be changed here.
  let policy=null;
  try{if(row.lifecycle_policy_snapshot)policy=normalizeAppointmentPolicy(row.lifecycle_policy_snapshot);}catch{/* read-only historical booking */}
  return {id:bookingId,serviceId:id(row.service_listing_id),slotId:row.appointment_slot_id===null?null:id(row.appointment_slot_id),status:status(row.status),revision:row.lifecycle_revision,policy,finance:projectAppointmentFinance(data,row),...interval(row.requested_start,row.requested_end),...amount(row)};
 }));
 const waitlist=unique(list(data.waitlist).map(row=>({id:actor(row,owner),status:status(row.status),serviceId:id(row.service_listing_id),...interval(row.starts_at,row.ends_at)})));
 const offers=unique(list(data.offers).map(row=>{
  const offerId=actor(row,owner);parseAppointmentTimestamp(row.expires_at);
  return {id:offerId,entryId:id(row.entry_id),slotId:id(row.slot_id),bookingId:row.booking_id===null?null:id(row.booking_id),status:status(row.status),expiresAt:row.expires_at,policy:normalizeAppointmentPolicy(row.policy_snapshot),...interval(row.starts_at,row.ends_at),...amount(row)};
 }));
 return {bookings,waitlist,offers,truncated:data.truncated||[bookings,waitlist,offers].some(rows=>rows.length===200)};
}
const equivalent=(a,b)=>sameAppointmentInstant(a.startsAt,b.startsAt)&&sameAppointmentInstant(a.endsAt,b.endsAt);
const samePolicy=(a,b)=>!!a&&!!b&&JSON.stringify(a)===JSON.stringify(b);
const sameOffer=(a,b)=>!!a&&!!b&&a.id===b.id&&a.entryId===b.entryId&&a.slotId===b.slotId&&a.priceMinor===b.priceMinor&&a.currency===b.currency&&samePolicy(a.policy,b.policy)&&equivalent(a,b)&&sameAppointmentInstant(a.expiresAt,b.expiresAt);
const sameEntry=(a,b)=>!!a&&!!b&&a.id===b.id&&a.serviceId===b.serviceId&&equivalent(a,b);
const changed=()=>Object.assign(Error('Waiting-list offer changed. Refresh and review it again.'),{status:409});

/** Freeze the exact linked customer offer and entry at review time. */
export function prepareOfferReview(data,offerId,now=Date.now()){
 if(!data||data.truncated)throw changed();
 const offer=data.offers.find(o=>o.id===appointmentId(offerId)),entry=offer&&data.waitlist.find(w=>w.id===offer.entryId);
 if(!offer||offer.status!=='offered'||offer.bookingId!==null||!entry||entry.status!=='offered'||parseAppointmentTimestamp(offer.expiresAt)<=now||parseAppointmentTimestamp(offer.startsAt)<=now||parseAppointmentTimestamp(offer.startsAt)<parseAppointmentTimestamp(entry.startsAt)||parseAppointmentTimestamp(offer.endsAt)>parseAppointmentTimestamp(entry.endsAt)||data.bookings.some(b=>b.slotId===offer.slotId&&['requested','confirmed'].includes(b.status)))throw changed();
 return{offer,entry};
}
export function sameOfferReview(a,b){return !!a&&!!b&&sameOffer(a.offer,b.offer)&&sameEntry(a.entry,b.entry)&&a.offer.status===b.offer.status&&a.entry.status===b.entry.status&&a.offer.bookingId===b.offer.bookingId;}

/** An accepted offer is verified only against its linked, active booking and
 * original reviewed terms, not the command response alone. */
export function verifyOfferOutcome(data,review,action,receipt=null){
 if(!data||data.truncated||!review)return false;
 const {offer,entry}=review,next=data.offers.find(o=>o.id===offer.id),updated=data.waitlist.find(w=>w.id===entry.id);
 if(!sameOffer(offer,next)||!sameEntry(entry,updated))return false;
 if(action==='declineOffer')return next.status==='declined'&&next.bookingId===null&&updated.status==='left'&&(!receipt||receipt.status==='declined');
 if(action!=='acceptOffer'||next.status!=='accepted'||updated.status!=='accepted'||!next.bookingId||receipt&&receipt.bookingId!==next.bookingId)return false;
 const booking=data.bookings.find(b=>b.id===next.bookingId);
 return !!booking&&['requested','confirmed'].includes(booking.status)&&booking.serviceId===entry.serviceId&&booking.slotId===offer.slotId&&booking.priceMinor===offer.priceMinor&&booking.currency===offer.currency&&samePolicy(booking.policy,offer.policy)&&equivalent(booking,offer);
}

const sameBookingTerms=(a,b)=>!!a&&!!b&&a.id===b.id&&a.serviceId===b.serviceId&&a.priceMinor===b.priceMinor&&a.currency===b.currency&&samePolicy(a.policy,b.policy)&&equivalent(a,b);
const exitChanged=()=>Object.assign(Error('Appointment or waiting-list entry changed. Refresh and review it again.'),{status:409});

/** Review a cancellation against its saved policy or the exact active waiting
 * entry and any held offer. No client-side refund or payment action. */
export function prepareCustomerExitReview(data,action,rowId,now=Date.now()){
 if(!data||data.truncated)throw exitChanged();
 const id=appointmentId(rowId);
 if(action==='cancel'){
  const booking=data.bookings.find(b=>b.id===id);
  if(!booking||!['requested','confirmed'].includes(booking.status)||!booking.policy||booking.revision>=2147483647||!previewAppointmentCancellation({policy:booking.policy,startsAt:booking.startsAt,now}).allowed)throw exitChanged();
  return{action,booking};
 }
 if(action==='leaveWaitlist'){
  const entry=data.waitlist.find(w=>w.id===id),offers=data.offers.filter(o=>o.entryId===id&&o.status==='offered');
  if(!entry||!['waiting','offered'].includes(entry.status)||offers.length!==(entry.status==='offered'?1:0)||offers.some(o=>o.bookingId!==null))throw exitChanged();
  return{action,entry,offer:offers[0]??null};
 }
 throw exitChanged();
}
export function sameCustomerExitReview(a,b){
 if(!a||!b||a.action!==b.action)return false;
 if(a.action==='cancel')return sameBookingTerms(a.booking,b.booking)&&a.booking.slotId===b.booking.slotId&&a.booking.status===b.booking.status&&a.booking.revision===b.booking.revision;
 return sameEntry(a.entry,b.entry)&&a.entry.status===b.entry.status&&(!a.offer&&!b.offer||sameOffer(a.offer,b.offer)&&a.offer.status===b.offer.status&&a.offer.bookingId===b.offer.bookingId);
}
export function verifyCustomerExitOutcome(data,review,receipt=null){
 if(!data||data.truncated||!review)return false;
 if(review.action==='cancel'){
  const {booking}=review,next=data.bookings.find(b=>b.id===booking.id);
  return sameBookingTerms(booking,next)&&next.status==='cancelled'&&next.revision===booking.revision+1&&next.slotId===null&&(!receipt||receipt.bookingId===booking.id&&receipt.status==='cancelled');
 }
 if(review.action!=='leaveWaitlist')return false;
 const next=data.waitlist.find(w=>w.id===review.entry.id),related=data.offers.filter(o=>o.entryId===review.entry.id);
 if(!sameEntry(review.entry,next)||next.status!=='left'||related.some(o=>['offered','accepted'].includes(o.status))||receipt&&receipt.status!=='left')return false;
 if(!review.offer)return true;
 const closed=related.find(o=>o.id===review.offer.id);
 return sameOffer(review.offer,closed)&&['declined','expired'].includes(closed.status)&&closed.bookingId===null;
}
