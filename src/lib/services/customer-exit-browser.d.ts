import type {AppointmentDashboard} from './appointment-lifecycle-client.js';
import type {ExitReview} from './customer-appointment-records.js';
export function submitReviewedCustomerExit(options:{actorId:string;review:ExitReview;signal:AbortSignal}):Promise<{dashboard:AppointmentDashboard;message:string}>;
export function describeCustomerExit(review:ExitReview):{heading:string;details:string;consequence:string;confirmLabel:string};
