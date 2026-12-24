import type {NativeModerationSession} from './moderation-session.js';
import type {AppointmentPolicy,AppointmentCommand} from '../../src/lib/services/appointment-lifecycle.js';
type Quote={title:string;priceMinor:number;currencyCode:string;policy:AppointmentPolicy};
type Slot={id:string;startsAt:string;endsAt:string};
type Review={serviceId:string;quote:Quote;slot:Slot|null;command:AppointmentCommand};
export type NativeBookingState={phase:'idle'|'signin'|'loading'|'saving'|'ready'|'review'|'success'|'existing'|'changed'|'error'|'uncertain';view:{quote:Quote;slots:Slot[];truncated:boolean;localDate:string|null;nextCursor:{afterStart:string;afterId:string}|null}|null;review:Review|null;pageNumber:number;result:{kind:'book'|'joinWaitlist';id:string}|null};
export function createNativeServiceBooking(options:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;serviceListingId:string;render:(state:NativeBookingState)=>void}):{load():Promise<void>;loadDay(date:string):Promise<void>;nextPage():Promise<void>;previousPage():Promise<void>;browseDefault():Promise<void>;prepareBook(id:string):boolean;prepareWaitlist(startsAt:string,endsAt:string):boolean;cancel():void;confirm():Promise<void>;clear():void;dispose():void};
export function indiaWaitlistWindow(first:string,last:string):{startsAt:string;endsAt:string};

