import { APPOINTMENT_SLOT_DEFAULT_WINDOW_DAYS, APPOINTMENT_SLOT_PAGE_LIMIT, APPOINTMENT_DAY_PAGE_LIMIT, parseAppointmentTimestamp, parseAppointmentSlotQuery, indiaSlotDate } from './appointment-slots.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class AppointmentClientError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'AppointmentClientError';
    this.status = status;
  }
}

function endpoint(baseUrl) {
  if(typeof baseUrl!=='string')throw new AppointmentClientError('Appointment API base URL is invalid.');
  const base=baseUrl.trim()||globalThis.location?.origin;
  let url;
  try { url = new URL(base); } catch { throw new AppointmentClientError('Appointment API base URL is invalid.'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.pathname!=='/' || url.search || url.hash) {
    throw new AppointmentClientError('Appointment API base URL must be an HTTP(S) origin without credentials.');
  }
  return new URL('/api/services/slots', url);
}

function isResponse(value, requestedId) {
  if(!(value && typeof value === 'object' && value.apiVersion === 1
    && ['available', 'empty'].includes(value.state)
    && value.serviceListingId === requestedId && Array.isArray(value.slots)
    && value.slots.length<=APPOINTMENT_SLOT_PAGE_LIMIT
    && typeof value.truncated === 'boolean'
    && (value.state==='available'?value.slots.length>0:value.slots.length===0&&!value.truncated)))return false;
  const ids=new Set();
  let previous=-Infinity;
  for(const slot of value.slots){
    if(!slot||typeof slot!=='object'||Array.isArray(slot)||typeof slot.id!=='string'||!UUID.test(slot.id)
      ||slot.service_listing_id!==requestedId||ids.has(slot.id.toLowerCase()))return false;
    try{
      const start=parseAppointmentTimestamp(slot.starts_at),end=parseAppointmentTimestamp(slot.ends_at);
      if(end<=start||start<previous)return false;
      previous=start;
    }catch{return false;}
    ids.add(slot.id.toLowerCase());
  }
  return true;
}

// Date.parse truncates microseconds; the keyset needs a total order even for
// two resources with the same millisecond or timestamp.
function exactTime(value){
 const ms=parseAppointmentTimestamp(value),fraction=/\.(\d{1,6})(?:Z|[+-]\d{2}:\d{2})$/i.exec(value)?.[1]??'';
 return BigInt(ms)*1000n+BigInt(fraction.padEnd(6,'0').slice(3)||'0');
}
function after(start,id,previousStart,previousId){
 const a=exactTime(start),b=exactTime(previousStart);
 return a>b||a===b&&id.toLowerCase()>previousId.toLowerCase();
}
function validDayPage(body,query){
 if(body.localDate!==query.localDate||body.slots.length>APPOINTMENT_DAY_PAGE_LIMIT||body.truncated&&body.slots.length!==APPOINTMENT_DAY_PAGE_LIMIT)return false;
 try{
  let previousStart=query.afterStart,previousId=query.afterId;
  for(const slot of body.slots){
   if(indiaSlotDate(Date.parse(slot.starts_at))!==query.localDate||previousStart&&!after(slot.starts_at,slot.id,previousStart,previousId))return false;
   previousStart=slot.starts_at;previousId=slot.id;
  }
  if(!body.truncated)return body.nextCursor===null;
  const cursor=body.nextCursor;
  return cursor&&typeof cursor.afterStart==='string'&&cursor.afterStart===previousStart&&cursor.afterId===previousId;
 }catch{return false;}
}
/** Read public future appointment slots; this client never creates a booking. */
export async function requestAppointmentSlots({ baseUrl = '', serviceListingId, localDate, afterStart, afterId, slotId, signal, fetchImpl = fetch } = {}) {
  if (typeof serviceListingId !== 'string' || !UUID.test(serviceListingId)) {
    throw new AppointmentClientError('Service listing ID is invalid.', 400);
  }
  const url = endpoint(baseUrl);
  const requestedId=serviceListingId.toLowerCase();
  url.searchParams.set('serviceListingId', requestedId);
  for(const [key,value] of Object.entries({localDate,afterStart,afterId,slotId})){
    if(value!==undefined&&value!==null){if(typeof value!=='string')throw new AppointmentClientError('Invalid appointment calendar query.',400);url.searchParams.set(key,value);}
  }
  let query;
  try{query=parseAppointmentSlotQuery(url.searchParams);}catch{throw new AppointmentClientError('Invalid appointment calendar query.',400);}

  let response;
  try { response = await fetchImpl(url.toString(), { method: 'GET', headers: { accept: 'application/json' }, credentials:'omit', redirect:'error', cache:'no-store', signal }); }
  catch { throw new AppointmentClientError('Appointment availability could not connect to Vetit Online.'); }
  // Error responses do not carry the listing/slots fields required on success.
  if (response.redirected || !response.ok) {
    throw new AppointmentClientError('Appointment availability is temporarily unavailable.', response.status);
  }
  let body;
  try { body = await response.json(); }
  catch { throw new AppointmentClientError('Appointment availability returned an invalid response.', response.status); }
  if (!isResponse(body, requestedId)) throw new AppointmentClientError('Appointment availability returned an unsupported response.', response.status);
  if(query.mode==='slot'&&(body.slotId!==query.slotId||body.truncated||body.slots.length>1||body.slots.some(s=>s.id.toLowerCase()!==query.slotId)))throw new AppointmentClientError('Appointment availability returned an unsupported response.',response.status);
  if(query.mode==='day'&&!validDayPage(body,query))throw new AppointmentClientError('Appointment availability returned an unsupported response.',response.status);
  return {
    state: body.state,
    serviceListingId: body.serviceListingId,
    slots: body.slots.map((slot) => ({ id: slot.id.toLowerCase(), startsAt: slot.starts_at, endsAt: slot.ends_at })),
    truncated: body.truncated,
    ...(query.mode==='day'?{localDate:body.localDate,nextCursor:body.nextCursor}:{}),
    ...(query.mode==='slot'?{slotId:body.slotId}:{}),
  };
}

/** Describe only the default window requested by this client, never all future availability. */
export function formatAppointmentAvailability(availability, formatTime = (value) => new Date(value).toLocaleString()) {
  const window = `next ${APPOINTMENT_SLOT_DEFAULT_WINDOW_DAYS} days`;
  const first = availability.slots[0];
  return first
    ? `Next available (${window}): ${formatTime(first.startsAt)}${availability.truncated ? ' · Results are limited.' : ''}`
    : `No appointment times found in the ${window}.`;
}
