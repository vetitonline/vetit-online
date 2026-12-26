import type {AppointmentPolicy} from './appointment-lifecycle.js';
type Window={id:string;status:string;startsAt:string;endsAt:string};
type Money={priceMinor:number;currency:string};
export type CustomerBooking=Window & Money & {serviceId:string;slotId:string|null;revision:number;policy:AppointmentPolicy|null;finance?:import("./appointment-finance.js").AppointmentFinanceSummary};
export type CustomerWaitlist=Window & {serviceId:string};
export type CustomerOffer=Window & Money & {entryId:string;slotId:string;bookingId:string|null;expiresAt:string;policy:AppointmentPolicy};
export type CustomerAppointmentData={bookings:CustomerBooking[];waitlist:CustomerWaitlist[];offers:CustomerOffer[];truncated:boolean};
export type OfferReview={offer:CustomerOffer;entry:CustomerWaitlist};
export type OfferAction='acceptOffer'|'declineOffer';
export function projectCustomerAppointments(data:unknown,owner:string):CustomerAppointmentData;
export function prepareOfferReview(data:CustomerAppointmentData,offerId:string,now?:number):OfferReview;
export function sameOfferReview(a:OfferReview,b:OfferReview):boolean;
export function verifyOfferOutcome(data:CustomerAppointmentData,review:OfferReview,action:OfferAction,receipt?:{bookingId?:string;status?:string}|null):boolean;

export type ExitAction='cancel'|'leaveWaitlist';
export type ExitReview={action:'cancel';booking:CustomerBooking}|{action:'leaveWaitlist';entry:CustomerWaitlist;offer:CustomerOffer|null};
export function prepareCustomerExitReview(data:CustomerAppointmentData,action:ExitAction,rowId:string,now?:number):ExitReview;
export function sameCustomerExitReview(a:ExitReview,b:ExitReview):boolean;
export function verifyCustomerExitOutcome(data:CustomerAppointmentData,review:ExitReview,receipt?:{bookingId?:string;status?:string}|null):boolean;
