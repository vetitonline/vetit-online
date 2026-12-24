import type {ProviderCalendarState} from './provider-availability.js';
import type {getProviderCalendar,sendAppointmentCommand} from './appointment-lifecycle-client.js';
export function bindProviderCalendar(form:HTMLFormElement,options?:{read?:typeof getProviderCalendar;send?:typeof sendAppointmentCommand;externalBusy?:()=>boolean;onBusy?:(busy:boolean)=>void;onVerified?:()=>void;now?:()=>number;timeoutMs?:number}):{setScope:(businessId:string|null)=>void;refresh:()=>void;clear:()=>void;sync:()=>void;snapshot:()=>ProviderCalendarState;dispose:()=>void};
