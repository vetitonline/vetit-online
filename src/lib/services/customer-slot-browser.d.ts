import type {AppointmentSlotResponse} from './appointment-client.js';
type Slot=AppointmentSlotResponse['slots'][number];
export function bindCustomerSlotBrowser(form:HTMLFormElement,options?:{externalBusy?:()=>boolean;now?:()=>number}):{setScope(value:{serviceId:string;reviewText:string;excludeSlotId?:string;singleChange?:boolean;onConfirm:(slot:Slot,signal:AbortSignal)=>Promise<string>}|null):void;sync():void;clear():void};

import type {AppointmentDashboard,Booking} from './appointment-lifecycle-client.js';
import type {AppointmentPolicy} from './appointment-lifecycle.js';
export function submitReviewedCustomerBooking(options:{serviceId:string;actorId:string;slot:Slot;quote:{title:string;priceMinor:number;currencyCode:string;policy:AppointmentPolicy};signal:AbortSignal}):Promise<{message:string;dashboard:AppointmentDashboard}>;

export function submitReviewedCustomerReschedule(options:{actorId:string;booking:Booking;slot:Slot;signal:AbortSignal}):Promise<{message:string;dashboard:AppointmentDashboard}>;
