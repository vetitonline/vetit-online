export const APPOINTMENT_SLOTS_API_VERSION: number;
export const APPOINTMENT_SLOT_DEFAULT_WINDOW_DAYS: number;
export const APPOINTMENT_SLOT_WINDOW_MAX_DAYS: number;
export const APPOINTMENT_SLOT_PAGE_LIMIT: number;
export const APPOINTMENT_DAY_PAGE_LIMIT:number;
export function indiaSlotDate(now?:number):string;
export class AppointmentSlotQueryError extends Error {}
export type AppointmentSlotQuery = {serviceListingId:string;from:string;to:string}&({mode?:undefined}|{mode:"day";localDate:string;afterStart:string|null;afterId:string|null}|{mode:"slot";slotId:string});
export function parseAppointmentSlotQuery(params: URLSearchParams, now?: number): AppointmentSlotQuery;
export function parseAppointmentTimestamp(value: unknown, label?: string): number;


export function sameAppointmentInstant(a:unknown,b:unknown):boolean;

export function indiaWaitlistWindow(first:string,last:string):{startsAt:string;endsAt:string};
