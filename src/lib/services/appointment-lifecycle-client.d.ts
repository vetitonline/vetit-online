import type { AppointmentCommand, AppointmentPolicy, AvailabilityBatch, AvailabilityBatchReceipt } from './appointment-lifecycle.js';
export { AppointmentLifecycleError } from './appointment-lifecycle.js';
export type Booking = { id: string; service_listing_id: string; appointment_slot_id: string | null; status: string; requested_start: string; requested_end: string; price_minor: number; currency_code: string; lifecycle_revision: number; lifecycle_policy_snapshot: AppointmentPolicy | null };
export type AppointmentDashboard = {
  actorId?:string;
  bookings: Booking[]; events: Array<{ id: string; booking_id: string; event_type: string; created_at: string; details: Record<string, unknown> }>;
  waitlist: Array<{ id: string; service_listing_id: string; status: string; starts_at: string; ends_at: string }>;
  offers: Array<{ id: string; slot_id: string; expires_at: string; status: string; starts_at: string; ends_at: string; price_minor: number; currency_code: string; policy_snapshot: AppointmentPolicy }>;
  notifications: Array<{ id: string; event_type: string; created_at: string; read_at: string | null; payload: Record<string, unknown> }>;
  providerBusinesses: Array<{ id: string; display_name: string }>;
  services: Array<{ id: string; title: string }>;
  slots: Array<{ id: string; service_listing_id: string; starts_at: string; ends_at: string; status: string; lifecycle_resource_key: string }>;
  policies: Array<{ service_listing_id: string; policy: AppointmentPolicy }>;
  payments: Array<{ booking_id: string; status: string; amount_minor: number; currency_code: string }>;
  refunds: Array<{ booking_id: string; status: string; refund_minor: number; proposed_retained_minor: number; charge_status: string; action: string }>;
  finance?: unknown[];
  truncated: boolean;
};
type Options = { baseUrl?: string; businessId?: string; accessToken?: string; expectedUserId?: string; signal?: AbortSignal; fetchImpl?: typeof fetch };
export function getAppointmentDashboard(options?: Options): Promise<AppointmentDashboard>;
export function getAppointmentPolicy(serviceListingId: string, options?: Options): Promise<{ policy: AppointmentPolicy; title: string; priceMinor: number; currencyCode: string }>;
export function sendAppointmentCommand(input: AvailabilityBatch, options: Options & {expectedUserId:string}): Promise<AvailabilityBatchReceipt>;
export function sendAppointmentCommand(input: AppointmentCommand, options?: Options): Promise<{ bookingId?: string; entryId?: string; slotId?: string; status?: string }>;
export function getAppointmentNotifications(options:Options & {expectedUserId:string}):Promise<import("./appointment-notifications.js").AppointmentNotificationInbox>;

export function getProviderAvailability(businessId:string,options?:Options):Promise<import('./provider-availability.js').ProviderAvailability>;

export function probeProviderAvailabilityBatch(businessId:string,input:AvailabilityBatch,options:Options & {expectedUserId:string}):Promise<import('./provider-availability.js').ProviderBatchProbe>;
export function getProviderCalendar(businessId:string,input:import('./provider-availability.js').ProviderCalendarQuery,options?:Options):Promise<import('./provider-availability.js').ProviderCalendarPage>;
