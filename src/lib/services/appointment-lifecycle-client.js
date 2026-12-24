import { AppointmentLifecycleError, appointmentId, normalizeAppointmentCommand, normalizeAvailabilityBatch, normalizeAppointmentPolicy, projectAvailabilityBatchReceipt } from './appointment-lifecycle.js';
import {projectProviderAvailability,projectProviderBatchProbe,normalizeProviderCalendarQuery,projectProviderCalendar} from './provider-availability.js';
import {normalizeAppointmentNotifications} from './appointment-notifications.js';
export { AppointmentLifecycleError } from './appointment-lifecycle.js';
function endpoint(baseUrl) {
  const origin = baseUrl || globalThis.location?.origin;
  let url;
  try { url = new URL(origin); } catch { throw new AppointmentLifecycleError('Appointment API origin is invalid.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new AppointmentLifecycleError('Appointment API requires an HTTP(S) origin without credentials.');
  }
  return new URL('/api/appointments', url);
}
async function request(url, options, fetchImpl) {
  let response;
  try { response = await fetchImpl(url.toString(), options); } catch { throw new AppointmentLifecycleError('Appointment service could not be reached.', 0); }
  if (response.redirected) throw new AppointmentLifecycleError('Appointment service returned a redirected response.',503);
  if (!response.ok) {
    const message = response.status === 401 ? 'Sign in to manage appointments.'
      : response.status === 403 ? 'This appointment action is not permitted.'
      : response.status === 409 ? 'The appointment changed or the slot was taken. Refresh and try again.'
      : response.status === 422 ? 'This action is outside the appointment policy or schedule.'
      : 'Appointment management is currently unavailable.';
    throw new AppointmentLifecycleError(message, response.status);
  }
  let body;
  try { body = await response.json(); } catch { throw new AppointmentLifecycleError('Appointment service returned an invalid response.',503); }
  if (!body || body.apiVersion !== 1 || !['available', 'accepted'].includes(body.state) || !body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
    throw new AppointmentLifecycleError('Appointment service returned an unsupported response.',503);
  }
  return body.data;
}
function headers(accessToken,expectedUserId) {
  if (accessToken !== undefined && (typeof accessToken !== 'string' || !accessToken || accessToken.length > 8192 || /\s/.test(accessToken))) throw new AppointmentLifecycleError('Access token is invalid.');
  return { accept: 'application/json', ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}), ...(expectedUserId===undefined?{}:{'x-vetit-expected-user':appointmentId(expectedUserId)}) };
}
export function getAppointmentDashboard({ baseUrl, businessId, accessToken, expectedUserId, signal, fetchImpl = fetch } = {}) {
  const url = endpoint(baseUrl);
  if (businessId) url.searchParams.set('businessId', appointmentId(businessId));
  return request(url, { method: 'GET', headers: headers(accessToken,expectedUserId), credentials: accessToken ? 'omit' : 'same-origin', redirect: 'error', signal, cache: 'no-store' }, fetchImpl).then(data => {
    const lists = ['bookings','events','waitlist','offers','notifications','providerBusinesses','services','slots','policies','payments','refunds'];
    if (!lists.every(key => Array.isArray(data[key]) && data[key].every(value => value !== null && typeof value === 'object' && !Array.isArray(value))) || typeof data.truncated !== 'boolean') {
      throw new AppointmentLifecycleError('Appointment dashboard returned an unsupported response.');
    }
    if(data.actorId!==undefined&&appointmentId(data.actorId)!==(expectedUserId===undefined?data.actorId:appointmentId(expectedUserId)))throw new AppointmentLifecycleError('Appointment account changed.',401);
    return data;
  });
}
export function getAppointmentPolicy(serviceListingId, { baseUrl, signal, fetchImpl = fetch } = {}) {
  const url = endpoint(baseUrl);
  url.searchParams.set('serviceListingId', appointmentId(serviceListingId));
  return request(url, { method: 'GET', headers: { accept: 'application/json' }, credentials: 'omit', redirect: 'error', signal, cache: 'no-store' }, fetchImpl).then(data => {
    if (typeof data.title !== 'string' || !Number.isSafeInteger(data.priceMinor) || data.priceMinor < 0 || typeof data.currencyCode !== 'string' || !/^[A-Z]{3}$/.test(data.currencyCode)) {
      throw new AppointmentLifecycleError('Appointment policy returned an unsupported response.');
    }
    return { title: data.title, priceMinor: data.priceMinor, currencyCode: data.currencyCode, policy: normalizeAppointmentPolicy(data.policy) };
  });
}
export function sendAppointmentCommand(input, { baseUrl, accessToken, expectedUserId, signal, fetchImpl = fetch } = {}) {
  const command = normalizeAppointmentCommand(input);
  if(command.action==='scheduleBatch')appointmentId(expectedUserId);
  return request(endpoint(baseUrl), { method: 'POST', headers: { ...headers(accessToken,expectedUserId), 'content-type': 'application/json' }, credentials: accessToken ? 'omit' : 'same-origin', redirect: 'error', cache:'no-store', body: JSON.stringify(command), signal }, fetchImpl).then(data=>command.action==='scheduleBatch'?projectAvailabilityBatchReceipt(data,command):data);
}

/** Dedicated minimized inbox projection. Never accepts another account's token context silently. */
export function getAppointmentNotifications({baseUrl,accessToken,expectedUserId,signal,fetchImpl=fetch}={}){
 const expected=appointmentId(expectedUserId);
 const url=endpoint(baseUrl);url.searchParams.set('view','notifications');
 return request(url,{method:'GET',headers:headers(accessToken,expected),credentials:accessToken?'omit':'same-origin',redirect:'error',signal,cache:'no-store'},fetchImpl).then(data=>normalizeAppointmentNotifications(data));
}

export function getProviderAvailability(businessId,{baseUrl,accessToken,expectedUserId,signal,fetchImpl=fetch}={}){
 const id=appointmentId(businessId),url=endpoint(baseUrl);url.searchParams.set('view','availability');url.searchParams.set('businessId',id);
 return request(url,{method:'GET',headers:headers(accessToken,expectedUserId),credentials:accessToken?'omit':'same-origin',redirect:'error',signal,cache:'no-store'},fetchImpl).then(data=>projectProviderAvailability(data,id,expectedUserId));
}

// A read-only POST keeps the private resource/window details out of URL logs.
// It cannot reach the command RPC when the exact query is present.
export function probeProviderAvailabilityBatch(businessId,input,{baseUrl,accessToken,expectedUserId,signal,fetchImpl=fetch}={}){
 const id=appointmentId(businessId),actor=appointmentId(expectedUserId),command=normalizeAvailabilityBatch(input),url=endpoint(baseUrl);
 url.searchParams.set('view','availabilityBatch');url.searchParams.set('businessId',id);
 return request(url,{method:'POST',headers:{...headers(accessToken,actor),'content-type':'application/json'},credentials:accessToken?'omit':'same-origin',redirect:'error',signal,cache:'no-store',body:JSON.stringify(command)},fetchImpl).then(data=>projectProviderBatchProbe(data,id,actor,command));
}
export function getProviderCalendar(businessId,input,{baseUrl,accessToken,expectedUserId,signal,fetchImpl=fetch}={}){
 const id=appointmentId(businessId),query=normalizeProviderCalendarQuery(input),url=endpoint(baseUrl);
 url.searchParams.set('view','availabilityCalendar');url.searchParams.set('businessId',id);url.searchParams.set('localDate',query.localDate);
 for(const key of ['afterStart','afterId','slotId'])if(query[key]!==null)url.searchParams.set(key,query[key]);
 return request(url,{method:'GET',headers:headers(accessToken,expectedUserId),credentials:accessToken?'omit':'same-origin',redirect:'error',signal,cache:'no-store'},fetchImpl).then(data=>projectProviderCalendar(data,id,expectedUserId,query));
}
