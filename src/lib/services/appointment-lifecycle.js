import {parseAppointmentTimestamp} from './appointment-slots.js';
/** Shared command validation and policy previews. PostgreSQL remains authoritative. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RESOURCE_KEY = /^[a-zA-Z0-9_-]{1,80}$/;
export const DEFAULT_PROVIDER_TIMEZONE = 'Asia/Kolkata';
export const INITIAL_APPOINTMENT_POLICY = Object.freeze({
  allowCustomerCancellation: true, allowReschedule: true, allowLateCancellation: false,
  noticeMinutes: 1440, refundBasisPoints: 10000, lateRefundBasisPoints: 0, offerExpiryMinutes: 15,
  lateCancellationChargePermitted: false, lateCancellationChargeDisclosure: '',
});
export class AppointmentLifecycleError extends Error {
  constructor(message, status = 422) { super(message); this.name = 'AppointmentLifecycleError'; this.status = status; }
}
export function appointmentId(value) {
  if (typeof value !== 'string' || !UUID.test(value)) throw new AppointmentLifecycleError('Appointment identifier is invalid.');
  return value.toLowerCase();
}
/** Expected identity is a consistency guard, not an authorization source. */
export function appointmentActorMatches(request,verifiedUserId){
 const expected=request.headers.get('x-vetit-expected-user');
 return expected===null||expected===verifiedUserId;
}
/** Validate a future provider-local display/scheduling timezone without adding it to current RPC commands. */
export function normalizeProviderTimezone(value = DEFAULT_PROVIDER_TIMEZONE) {
  if (typeof value !== 'string' || value.length > 64 || /[\u0000-\u001f\u007f\s]/.test(value)) {
    throw new AppointmentLifecycleError('Provider timezone is invalid.');
  }
  try { new Intl.DateTimeFormat('en', { timeZone: value }); }
  catch { throw new AppointmentLifecycleError('Provider timezone is invalid.'); }
  return value;
}
/** The launch model is one booking per named resource; pooled capacity is deliberately unsupported. */
export function normalizeAppointmentResourceKey(value = 'default') {
  if (typeof value !== 'string' || !RESOURCE_KEY.test(value)) throw new AppointmentLifecycleError('Schedule resource is invalid.');
  return value;
}
function integer(value, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new AppointmentLifecycleError('Appointment policy value is invalid.');
  return value;
}
function boolean(value) {
  if (typeof value !== 'boolean') throw new AppointmentLifecycleError('Appointment policy flag is invalid.');
  return value;
}
function timestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new AppointmentLifecycleError('Appointment time must include a timezone.');
  }
  return new Date(value).toISOString();
}
function window(from, to, days) {
  const startsAt = timestamp(from), endsAt = timestamp(to);
  if (Date.parse(endsAt) <= Date.parse(startsAt) || Date.parse(endsAt) - Date.parse(startsAt) > days * 86400000) {
    throw new AppointmentLifecycleError('Appointment time window is invalid.');
  }
  return { startsAt, endsAt };
}
export function normalizeAppointmentPolicy(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppointmentLifecycleError('Appointment policy is required.');
  const policy = {
    allowCustomerCancellation: boolean(value.allowCustomerCancellation),
    allowReschedule: boolean(value.allowReschedule),
    allowLateCancellation: boolean(value.allowLateCancellation),
    noticeMinutes: integer(value.noticeMinutes, 0, 43200),
    refundBasisPoints: integer(value.refundBasisPoints, 0, 10000),
    lateRefundBasisPoints: integer(value.lateRefundBasisPoints, 0, 10000),
    offerExpiryMinutes: integer(value.offerExpiryMinutes, 1, 1440),
    lateCancellationChargePermitted: boolean(value.lateCancellationChargePermitted ?? false),
    lateCancellationChargeDisclosure: value.lateCancellationChargeDisclosure ?? '',
  };
  if (typeof policy.lateCancellationChargeDisclosure !== 'string' || policy.lateCancellationChargeDisclosure.length > 500
    || /[\u0000-\u001f\u007f]/.test(policy.lateCancellationChargeDisclosure)) throw new AppointmentLifecycleError('Late cancellation disclosure is invalid.');
  if (policy.allowLateCancellation && policy.lateRefundBasisPoints < 10000
    && (!policy.lateCancellationChargePermitted || policy.lateCancellationChargeDisclosure.trim().length < 10)) {
    throw new AppointmentLifecycleError('A late cancellation charge must be permitted and disclosed before it can be configured.');
  }
  return policy;
}
/** India-local availability batch: explicit dates, one resource and whole
 * service durations. Independent of the device timezone. SQL rechecks every
 * interval under the provider business lock. */
export function normalizeAvailabilityBatch(input) {
  if(!input||typeof input!=='object'||Array.isArray(input)||input.action!=='scheduleBatch'||
    Object.keys(input).some(k=>!['action','serviceListingId','localDates','startLocalTime','endLocalTime','resourceKey','expectedDurationMinutes'].includes(k)))throw new AppointmentLifecycleError('Invalid availability batch.');
  const serviceListingId=appointmentId(input.serviceListingId),resourceKey=normalizeAppointmentResourceKey(input.resourceKey??'default');
  const duration=integer(input.expectedDurationMinutes,5,1440);
  const clock=v=>{if(typeof v!=='string'||!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v))throw new AppointmentLifecycleError('Use India local time in HH:MM format.');const [h,m]=v.split(':').map(Number);return h*60+m;};
  const start=clock(input.startLocalTime),end=clock(input.endLocalTime);
  if(end<=start||(end-start)%duration!==0)throw new AppointmentLifecycleError('Choose a same-day window containing whole service durations.');
  if(!Array.isArray(input.localDates)||input.localDates.length<1||input.localDates.length>14)throw new AppointmentLifecycleError('Select one to fourteen local dates.');
  const dates=input.localDates.map(v=>{
    if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v+'T00:00:00Z'))||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)throw new AppointmentLifecycleError('Use valid India local calendar dates.');
    return v;
  }).sort();
  if(new Set(dates).size!==dates.length||Date.parse(dates.at(-1))-Date.parse(dates[0])>13*86400000||dates.length*(end-start)/duration>100)throw new AppointmentLifecycleError('A batch must fit fourteen calendar days and at most one hundred slots.');
  return{action:'scheduleBatch',serviceListingId,localDates:dates,startLocalTime:input.startLocalTime,endLocalTime:input.endLocalTime,resourceKey,expectedDurationMinutes:duration};
}
export function expandAvailabilityBatch(input) {
  const command=normalizeAvailabilityBatch(input),slots=[],step=command.expectedDurationMinutes*60000;
  for(const day of command.localDates){
    const start=Date.parse(day+'T'+command.startLocalTime+':00+05:30'),end=Date.parse(day+'T'+command.endLocalTime+':00+05:30');
    for(let cursor=start;cursor<end;cursor+=step)slots.push({startsAt:new Date(cursor).toISOString(),endsAt:new Date(cursor+step).toISOString()});
  }
  return{command,timezone:'Asia/Kolkata',count:slots.length,slots};
}
export function previewAvailabilityBatch(input,now=Date.now()) {
  const plan=expandAvailabilityBatch(input);
  if(!Number.isFinite(now)||plan.slots.some(s=>Date.parse(s.startsAt)<=now||Date.parse(s.endsAt)>now+30*86400000))throw new AppointmentLifecycleError('Schedule within the next thirty days.');
  return plan;
}
export function projectAvailabilityBatchReceipt(value,input) {
  const plan=expandAvailabilityBatch(input),command=plan.command;
  const fail=()=>{throw new AppointmentLifecycleError('Availability batch could not be confirmed.',503);};
  if(!value||value.status!=='scheduled'||value.serviceListingId!==command.serviceListingId||value.resourceKey!==command.resourceKey||value.timezone!==plan.timezone||value.count!==plan.count||!Array.isArray(value.slots)||value.slots.length!==plan.count)fail();
  const slots=value.slots.map((s,i)=>{
    const expected=plan.slots[i];
    if(!s||typeof s.slotId!=='string'||!UUID.test(s.slotId)||!['available','held'].includes(s.status)||Date.parse(s.startsAt)!==Date.parse(expected.startsAt)||Date.parse(s.endsAt)!==Date.parse(expected.endsAt))fail();
    return{slotId:s.slotId.toLowerCase(),startsAt:expected.startsAt,endsAt:expected.endsAt,status:s.status};
  });
  if(new Set(slots.map(s=>s.slotId)).size!==slots.length)fail();
  return{status:'scheduled',serviceListingId:command.serviceListingId,resourceKey:command.resourceKey,timezone:plan.timezone,count:slots.length,slots};
}
export function normalizeAppointmentCommand(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppointmentLifecycleError('Appointment command is invalid.');
  const id = (key) => appointmentId(input[key]);
  const revision = input.expectedRevision === undefined ? {} : { expectedRevision: integer(input.expectedRevision,1,2147483647) };
  switch (input.action) {
    case 'book': {
      const marketCode = input.marketCode ?? 'IN';
      if (typeof marketCode !== 'string' || !/^[A-Z]{2}$/.test(marketCode)) throw new AppointmentLifecycleError('Market is invalid.');
      let quote = {};
      if (input.expectedPriceMinor !== undefined || input.expectedCurrencyCode !== undefined) {
        if (typeof input.expectedCurrencyCode !== 'string' || !/^[A-Z]{3}$/.test(input.expectedCurrencyCode)) throw new AppointmentLifecycleError('Quoted currency is invalid.');
        quote = { expectedPriceMinor: integer(input.expectedPriceMinor, 0, Number.MAX_SAFE_INTEGER), expectedCurrencyCode: input.expectedCurrencyCode };
      }
      return { action: input.action, slotId: id('slotId'), marketCode, ...quote,
        ...(input.expectedPolicy === undefined ? {} : { expectedPolicy: normalizeAppointmentPolicy(input.expectedPolicy) }) };
    }
    case 'cancel':
      return { action: input.action, bookingId: id('bookingId'), ...revision, ...(input.providerCancellation === undefined ? {} : { providerCancellation: boolean(input.providerCancellation) }) };
    case 'confirm': case 'complete':
      return { action: input.action, bookingId: id('bookingId'), ...revision };
    case 'reschedule': return { action: input.action, bookingId: id('bookingId'), slotId: id('slotId'), ...revision };
    case 'joinWaitlist': {
      const marketCode = input.marketCode ?? 'IN';
      if (typeof marketCode !== 'string' || !/^[A-Z]{2}$/.test(marketCode)) throw new AppointmentLifecycleError('Market is invalid.');
      return { action: input.action, serviceListingId: id('serviceListingId'), marketCode, ...window(input.startsAt, input.endsAt, 31) };
    }
    case 'leaveWaitlist': return { action: input.action, entryId: id('entryId') };
    case 'acceptOffer': case 'declineOffer': return { action: input.action, offerId: id('offerId') };
    case 'setPolicy': return { action: input.action, serviceListingId: id('serviceListingId'), policy: normalizeAppointmentPolicy(input.policy) };
    case 'scheduleBatch': return normalizeAvailabilityBatch(input);
    case 'scheduleSlot': {
      const resourceKey = normalizeAppointmentResourceKey(input.resourceKey ?? 'default');
      return { action: input.action, serviceListingId: id('serviceListingId'), ...window(input.startsAt, input.endsAt, 1), resourceKey };
    }
    case 'blockSlot': case 'reopenSlot': return { action: input.action, slotId: id('slotId') };
    case 'readNotification': return { action: input.action, notificationId: id('notificationId') };
    default: throw new AppointmentLifecycleError('Appointment action is unsupported.');
  }
}
/** Display-only estimate. Never used to authorize a mutation or execute a refund. */
export function previewAppointmentCancellation({ policy, startsAt, now = Date.now(), capturedMinor = 0, providerCancellation = false }) {
  const rules = normalizeAppointmentPolicy(policy);
  const start = parseAppointmentTimestamp(startsAt);
  if (!Number.isFinite(now) || !Number.isSafeInteger(capturedMinor) || capturedMinor < 0) throw new AppointmentLifecycleError('Cancellation preview is invalid.');
  const timely = now <= start - rules.noticeMinutes * 60000;
  const allowed = providerCancellation || (now < start && rules.allowCustomerCancellation && (timely || rules.allowLateCancellation));
  const basisPoints = providerCancellation ? 10000 : timely ? rules.refundBasisPoints : rules.lateRefundBasisPoints;
  return { allowed, refundMinor: allowed ? Number(BigInt(capturedMinor) * BigInt(basisPoints) / 10000n) : 0, paymentAction: capturedMinor > 0 ? 'review_required' : 'none' };
}
export function previewAppointmentReschedule({ policy, startsAt, now = Date.now() }) {
  const rules = normalizeAppointmentPolicy(policy), start = parseAppointmentTimestamp(startsAt);
  if (!Number.isFinite(now)) throw new AppointmentLifecycleError('Rescheduling preview is invalid.');
  return rules.allowReschedule && now < start && now <= start - rules.noticeMinutes * 60000;
}
export function formatAppointmentAmount(minor, currencyCode) {
  if (!Number.isSafeInteger(minor) || minor < 0 || typeof currencyCode !== 'string' || !/^[A-Z]{3}$/.test(currencyCode)) throw new AppointmentLifecycleError('Appointment amount is invalid.');
  const formatter = new Intl.NumberFormat('en-IN',{ style:'currency', currency:currencyCode });
  return formatter.format(minor / 10 ** (formatter.resolvedOptions().maximumFractionDigits ?? 2));
}
