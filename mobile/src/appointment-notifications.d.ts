import type {NativeModerationSession} from './moderation-session.js';
import type {AppointmentNotificationInbox} from '../../src/lib/services/appointment-notifications.js';
export type NativeNotificationState=AppointmentNotificationInbox & {phase:'idle'|'loading'|'signin'|'error'|'ready'|'updating'|'uncertain'};
export function createNativeAppointmentNotifications(options:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;render:(state:NativeNotificationState)=>void}):{load():Promise<void>;markRead(id:string):Promise<void>;clear():void;dispose():void};
export function notificationCopy(language?:string):Record<string,string>;
export function notificationLabel(event:string,language?:string):string;
