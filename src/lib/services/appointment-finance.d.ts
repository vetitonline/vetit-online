export type AppointmentFinanceSummary = {bookingId?:string;revision?:number;currency?:string;paymentState:'unavailable'|'not_recorded'|'pending'|'authorized'|'captured'|'failed'|'refunded'|'cancelled'|'review_required';amountMinor:number|null;refund:{action:'none'|'refund'|'void'|'review';status:'not_required'|'review_required'|'processing'|'completed'|'failed';requestedMinor:number|null;retainedMinor:number|null}|null;reviewRequired:boolean;providerRefund?:{status:"processed";amountMinor:number}};
export type AppointmentFinanceCursor={p_before_at:string|null;p_before_id:string|null};
export type AppointmentFinanceQueue={rows:Array<AppointmentFinanceSummary & {bookingId:string;revision:number;currency:string;requestedAt:string}>;more:boolean;inbox?:{awaiting:number;reviewRequired:number;exhausted:number;unlinked:number}};
export function projectAppointmentFinance(data:unknown,booking:{id:string;lifecycle_revision:number;currency_code:string;price_minor:number}):AppointmentFinanceSummary;
export function appointmentFinanceLines(value:AppointmentFinanceSummary|null|undefined,language?:string):string[];
export function appointmentFinanceEnabled(origin:unknown,flag:unknown):boolean;
export function isAppointmentFinanceAdmin(auth:unknown):boolean;
export function appointmentFinanceCursor(params:URLSearchParams):AppointmentFinanceCursor;
export function normalizeAppointmentFinanceQueue(value:unknown,cursor?:AppointmentFinanceCursor):AppointmentFinanceQueue;
