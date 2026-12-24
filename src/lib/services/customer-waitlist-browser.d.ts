import type {AppointmentDashboard} from './appointment-lifecycle-client.js';
import type {AppointmentPolicy} from './appointment-lifecycle.js';
type Dates={firstDate:string;lastDate:string};
type Quote={title:string;priceMinor:number;currencyCode:string;policy:AppointmentPolicy};
export function bindCustomerWaitlist(form:HTMLFormElement,options?:{externalBusy?:()=>boolean;onReview?:(open:boolean)=>void;now?:()=>number;timeoutMs?:number}):{setScope(value:{title:string;onConfirm:(dates:Dates,signal:AbortSignal)=>Promise<string>}|null):void;clear():void;sync():void};
export function submitReviewedCustomerWaitlist(options:Dates&{actorId:string;serviceId:string;quote:Quote;signal:AbortSignal}):Promise<{message:string;dashboard:AppointmentDashboard}>;
