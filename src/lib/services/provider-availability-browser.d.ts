import type {BatchState} from './provider-availability.js';
import type {getProviderAvailability,sendAppointmentCommand} from './appointment-lifecycle-client.js';
export function bindProviderAvailabilityForm(form:HTMLFormElement,options?:{read?:typeof getProviderAvailability;send?:typeof sendAppointmentCommand;onBusy?:(busy:boolean)=>void;onVerified?:()=>void;externalBusy?:()=>boolean;now?:()=>number;timeoutMs?:number}):{setScope:(businessId:string|null)=>void;clear:()=>void;sync:()=>void;snapshot:()=>BatchState;dispose:()=>void};
