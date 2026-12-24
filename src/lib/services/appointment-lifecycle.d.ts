export class AppointmentLifecycleError extends Error { status: number; constructor(message: string, status?: number); }
export type AppointmentPolicy = {
  allowCustomerCancellation: boolean; allowReschedule: boolean; allowLateCancellation: boolean;
  noticeMinutes: number; refundBasisPoints: number; lateRefundBasisPoints: number; offerExpiryMinutes: number;
  lateCancellationChargePermitted: boolean; lateCancellationChargeDisclosure: string;
};
export const INITIAL_APPOINTMENT_POLICY: Readonly<AppointmentPolicy>;
/** India-first default for a future provider-local timezone contract; current RPCs continue to send absolute instants. */
export const DEFAULT_PROVIDER_TIMEZONE: 'Asia/Kolkata';
export type AvailabilityBatch={action:'scheduleBatch';serviceListingId:string;localDates:string[];startLocalTime:string;endLocalTime:string;resourceKey:string;expectedDurationMinutes:number};
export function normalizeAvailabilityBatch(input:unknown):AvailabilityBatch;
export function expandAvailabilityBatch(input:unknown):{command:AvailabilityBatch;timezone:'Asia/Kolkata';count:number;slots:{startsAt:string;endsAt:string}[]};
export function previewAvailabilityBatch(input:unknown,now?:number):{command:AvailabilityBatch;timezone:'Asia/Kolkata';count:number;slots:{startsAt:string;endsAt:string}[]};
export type AvailabilityBatchReceipt={status:'scheduled';serviceListingId:string;resourceKey:string;timezone:'Asia/Kolkata';count:number;slots:Array<{slotId:string;startsAt:string;endsAt:string;status:'available'|'held'}>};
export function projectAvailabilityBatchReceipt(value:unknown,input:unknown):AvailabilityBatchReceipt;
export type AppointmentCommand = { action: string; [key: string]: unknown };
export function appointmentId(value: unknown): string;
export function appointmentActorMatches(request:Request,verifiedUserId:string):boolean;
export function normalizeProviderTimezone(value?: unknown): string;
/** Launch supports one concurrent booking per named resource; pooled capacity is not represented. */
export function normalizeAppointmentResourceKey(value?: unknown): string;
export function normalizeAppointmentPolicy(value: unknown): AppointmentPolicy;
export function normalizeAppointmentCommand(input: unknown): AppointmentCommand;
export function previewAppointmentCancellation(input: { policy: AppointmentPolicy; startsAt: string; now?: number; capturedMinor?: number; providerCancellation?: boolean }): { allowed: boolean; refundMinor: number; paymentAction: string };
export function previewAppointmentReschedule(input: { policy: AppointmentPolicy; startsAt: string; now?: number }): boolean;
export function formatAppointmentAmount(minor: number, currencyCode: string): string;
