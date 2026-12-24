import type {AppointmentDashboard} from './appointment-lifecycle-client.js';
import type {CustomerOffer,OfferReview,OfferAction} from './customer-appointment-records.js';
export function summarizeOffer(offer:CustomerOffer):string;
export function submitReviewedOfferDecision(options:{actorId:string;review:OfferReview;action:OfferAction;signal:AbortSignal}):Promise<{dashboard:AppointmentDashboard;message:string}>;
export function bindCustomerOfferDecision(panel:HTMLElement,options?:{externalBusy?:()=>boolean;onReview?:(open:boolean)=>void;timeoutMs?:number}):{open(value:{review:OfferReview;action:OfferAction;onConfirm:(review:OfferReview,action:OfferAction,signal:AbortSignal)=>Promise<string>}):boolean;canOpen():boolean;isBlocked():boolean;clear():void;sync():void};
