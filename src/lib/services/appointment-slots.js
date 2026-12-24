const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:\d{2})$/i;
export const APPOINTMENT_SLOTS_API_VERSION = 1;
export const APPOINTMENT_SLOT_DEFAULT_WINDOW_DAYS = 14;
export const APPOINTMENT_SLOT_WINDOW_MAX_DAYS = 31;
export const APPOINTMENT_SLOT_PAGE_LIMIT = 100;
export const APPOINTMENT_DAY_PAGE_LIMIT = 50;
const DAY=86400000;
export const indiaSlotDate=(now=Date.now())=>new Date(now+330*60000).toISOString().slice(0,10);

export class AppointmentSlotQueryError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AppointmentSlotQueryError';
  }
}

export function parseAppointmentTimestamp(value, label = 'Appointment time') {
  if (typeof value !== 'string' || !ISO_TIMESTAMP.test(value)) {
    throw new AppointmentSlotQueryError(`${label} must be an ISO timestamp with a timezone.`);
  }
  const timestamp = Date.parse(value);
  // Date.parse normalizes impossible dates such as February 30. Reject them
  // before querying availability rather than silently moving the user's window.
  const [year,month,day,hour,minute]=value.slice(0,16).split(/[-T:]/i).map(Number);
  const leap=year%4===0&&(year%100!==0||year%400===0);
  const days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
  if(month<1||month>12||day<1||day>days[month-1]||hour>23||minute>59)throw new AppointmentSlotQueryError(`${label} is invalid.`);
  if (!Number.isFinite(timestamp)) throw new AppointmentSlotQueryError(`${label} is invalid.`);
  return timestamp;
}

/** Validate the bounded, read-only appointment slot query shared by all HTTP clients. */
export function parseAppointmentSlotQuery(params, now = Date.now()) {
  const keys=['serviceListingId','from','to','localDate','afterStart','afterId','slotId'];
  for(const key of params.keys())if(!keys.includes(key)||params.getAll(key).length>1)throw new AppointmentSlotQueryError('Invalid or duplicate appointment query fields.');
  const serviceListingId = (params.get('serviceListingId') || '').trim();
  if (!UUID.test(serviceListingId)) throw new AppointmentSlotQueryError('Service listing ID is invalid.');

  const day=params.get('localDate'),afterStart=params.get('afterStart'),afterId=params.get('afterId'),slotId=params.get('slotId');
  const scoped=day!==null||slotId!==null||afterStart!==null||afterId!==null;
  if(scoped){
    if(params.has('from')||params.has('to')||(afterStart===null)!==(afterId===null)||slotId!==null&&(day!==null||afterId!==null))throw new AppointmentSlotQueryError('Invalid calendar scope.');
    const base={serviceListingId:serviceListingId.toLowerCase()};
    if(slotId!==null){
      if(!UUID.test(slotId))throw new AppointmentSlotQueryError('Invalid appointment slot ID.');
      return {...base,mode:'slot',slotId:slotId.toLowerCase(),from:new Date(now).toISOString(),to:new Date(now+31*DAY).toISOString()};
    }
    if(!day||!/^\d{4}-\d{2}-\d{2}$/.test(day))throw new AppointmentSlotQueryError('Choose a valid India calendar date.');
    const start=parseAppointmentTimestamp(day+'T00:00:00+05:30'),end=start+DAY;
    if(indiaSlotDate(start)!==day||day<indiaSlotDate(now)||day>indiaSlotDate(now+30*DAY))throw new AppointmentSlotQueryError('Choose a date in the next thirty days.');
    if(afterStart!==null&&(!UUID.test(afterId)||parseAppointmentTimestamp(afterStart)<start||parseAppointmentTimestamp(afterStart)>=end))throw new AppointmentSlotQueryError('Invalid appointment page cursor.');
    return {...base,mode:'day',localDate:day,afterStart,afterId:afterId?.toLowerCase()??null,from:new Date(Math.max(start,now)).toISOString(),to:new Date(end).toISOString()};
  }

  const fromValue = params.get('from');
  const toValue = params.get('to');
  const from = fromValue === null ? now : parseAppointmentTimestamp(fromValue, 'Start time');
  const to = toValue === null ? now + APPOINTMENT_SLOT_DEFAULT_WINDOW_DAYS * 24 * 60 * 60 * 1000 : parseAppointmentTimestamp(toValue, 'End time');
  if (from < now - 60_000) throw new AppointmentSlotQueryError('Start time cannot be in the past.');
  if (to <= from || to - from > APPOINTMENT_SLOT_WINDOW_MAX_DAYS * 24 * 60 * 60 * 1000) {
    throw new AppointmentSlotQueryError('The appointment window must be positive and no longer than 31 days.');
  }

  return { serviceListingId: serviceListingId.toLowerCase(), from: new Date(from).toISOString(), to: new Date(to).toISOString() };
}

/** Compare actual instants including the sub-millisecond part returned by PostgreSQL. */
export function sameAppointmentInstant(a,b){
  try{
    const remainder=value=>(/\.(\d{1,6})(?:Z|[+-]\d{2}:\d{2})$/i.exec(value)?.[1]??'').padEnd(6,'0').slice(3);
    return parseAppointmentTimestamp(a)===parseAppointmentTimestamp(b)&&remainder(a)===remainder(b);
  }catch{return false;}
}

/** India launch waiting-list dates are whole local days, inclusive of the last
 * selected day. Server receives an explicit half-open timestamp window. */
export function indiaWaitlistWindow(first,last){
 if(typeof first!=='string'||typeof last!=='string'||! /^\d{4}-\d{2}-\d{2}$/.test(first)||! /^\d{4}-\d{2}-\d{2}$/.test(last))throw Error('Invalid date');
 const start=parseAppointmentTimestamp(first+'T00:00:00+05:30'),end=parseAppointmentTimestamp(last+'T00:00:00+05:30')+DAY;
 if(end<=start||end-start>31*DAY)throw Error('Invalid date window');
 return {startsAt:new Date(start).toISOString(),endsAt:new Date(end).toISOString()};
}
