import type {NativeAppointmentsState} from './appointments.js';
import type {NativeModerationSession} from './moderation-session.js';
import type {AppointmentCommand} from '../../src/lib/services/appointment-lifecycle.js';
import type {sendAppointmentCommand} from '../../src/lib/services/appointment-lifecycle-client.js';
export type ProviderScheduleState={phase:'idle'|'confirm'|'saving'|'invalid'|'success'|'uncertain'|'rejected';command:AppointmentCommand|null};
export function createProviderSchedule(options:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;getView:()=>NativeAppointmentsState;refresh:()=>Promise<void>;render:(state:ProviderScheduleState)=>void;send?:typeof sendAppointmentCommand;now?:()=>number;timeoutMs?:number}):{prepare(input:unknown):boolean;confirm():Promise<void>;cancel():void;reconcile():Promise<void>;clear():void;snapshot():ProviderScheduleState;dispose():void};
