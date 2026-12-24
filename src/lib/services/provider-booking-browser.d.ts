import type {AppointmentDashboard} from './appointment-lifecycle-client.js';
import type {ProviderBookingReview} from './provider-booking-records.js';
export function describeProviderBooking(review:ProviderBookingReview):{heading:string;details:string;consequence:string;confirmLabel:string};
export function submitReviewedProviderBooking(options:{review:ProviderBookingReview;signal:AbortSignal}):Promise<{dashboard:AppointmentDashboard;message:string}>;
