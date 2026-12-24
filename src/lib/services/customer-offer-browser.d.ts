import type {AppointmentDashboard} from './appointment-lifecycle-client.js';
import type {CustomerOffer,OfferReview,OfferAction,ExitReview,ExitAction} from './customer-appointment-records.js';
import type {ProviderBookingReview,ProviderBookingAction} from './provider-booking-records.js';
export function summarizeOffer(offer:CustomerOffer):string;
export function submitReviewedOfferDecision(options:{actorId:string;review:OfferReview;action:OfferAction;signal:AbortSignal}):Promise<{dashboard:AppointmentDashboard;message:string}>;
export function bindCustomerOfferDecision(panel:HTMLElement,options?:{externalBusy?:()=>boolean;onReview?:(open:boolean)=>void;timeoutMs?:number}):{open(value:{review:OfferReview;action:OfferAction;onConfirm:(review:OfferReview,action:OfferAction,signal:AbortSignal)=>Promise<string>}|{review:ExitReview;action:ExitAction;onConfirm:(review:ExitReview,action:ExitAction,signal:AbortSignal)=>Promise<string>}|{review:ProviderBookingReview;action:ProviderBookingAction;onConfirm:(review:ProviderBookingReview,action:ProviderBookingAction,signal:AbortSignal)=>Promise<string>}):boolean;canOpen():boolean;isBlocked():boolean;clear():void;sync():void};
