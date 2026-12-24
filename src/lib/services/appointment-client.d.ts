export type AppointmentSlotResponse = {
  state: 'available' | 'empty';
  serviceListingId: string;
  slots: Array<{ id: string; startsAt: string; endsAt: string }>;
  truncated: boolean;
  localDate?:string; nextCursor?:{afterStart:string;afterId:string}|null; slotId?:string;
};
export class AppointmentClientError extends Error { status: number; }
export function requestAppointmentSlots(args: {
  baseUrl?: string; serviceListingId: string; localDate?:string; afterStart?:string; afterId?:string; slotId?:string; signal?: AbortSignal; fetchImpl?: typeof fetch;
}): Promise<AppointmentSlotResponse>;
export function formatAppointmentAvailability(
  availability: AppointmentSlotResponse, formatTime?: (value: string) => string,
): string;

