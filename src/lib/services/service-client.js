import { normalizeServiceSearch } from './service-search.js';

export class ServiceClientError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ServiceClientError';
    this.status = status;
  }
}

function endpoint(baseUrl) {
  if(typeof baseUrl!=='string')throw new ServiceClientError('Service API base URL is invalid.');
  const base = baseUrl.trim();
  if (!base) return '/api/services';
  let url;
  try { url = new URL(base); } catch { throw new ServiceClientError('Service API base URL is invalid.'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.pathname!=='/' || url.search || url.hash) {
    throw new ServiceClientError('Service API base URL must be an HTTP(S) origin without credentials.');
  }
  return new URL('/api/services', url).toString();
}

// Only an explicit, valid public service capability may offer a booking action.
const serviceIdPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function canRequestServiceAppointments(service) {
  return service?.appointmentRequired === true && typeof service.id === 'string' && serviceIdPattern.test(service.id);
}
export function serviceAppointmentNotice(service) {
  return service?.appointmentRequired === false ? 'Appointment not required' : 'Appointment options not confirmed';
}

const nullableText=value=>value===null||typeof value==='string';
function isResponse(value, input) {
  return value && typeof value === 'object' && value.apiVersion === 1
    && ['available', 'unconfigured', 'error', 'invalid_request', 'unavailable'].includes(value.state)
    && Array.isArray(value.services) && value.services.length<=input.limit && Array.isArray(value.categories) && typeof value.truncated==='boolean'
    && value.services.every((service) => service !== null && typeof service === 'object' && !Array.isArray(service)
      && ['id','businessId','title','description','categoryName','providerName'].every(key=>typeof service[key]==='string')
      && ['categorySlug','mode','city','locality','providerSlug'].every(key=>nullableText(service[key]))
      && (service.distanceKm === null || input.latitude!==null && Number.isFinite(service.distanceKm) && service.distanceKm>=0 && service.distanceKm<=(input.radiusKm??25))
      && (service.pricePaise===null||Number.isSafeInteger(service.pricePaise)&&service.pricePaise>=0)
      && typeof service.currencyCode==='string' && /^[A-Z]{3}$/.test(service.currencyCode)
      && (service.appointmentRequired==null || typeof service.appointmentRequired==='boolean')
      && (service.durationMinutes===null||Number.isSafeInteger(service.durationMinutes)&&service.durationMinutes>0))
    && value.categories.every(category => category !== null && typeof category === 'object' && !Array.isArray(category)
      && typeof category.slug === 'string' && typeof category.name === 'string' && nullableText(category.parentSlug)
      && typeof category.requiresProfessionalVerification==='boolean' && typeof category.requiresLegalReview==='boolean');
}

/** Request published services through the shared public HTTP API; coordinates use POST, never URL query strings. */
export async function requestServices({ baseUrl = '', filters = {}, location = null, signal, fetchImpl = fetch } = {}) {
  const input = normalizeServiceSearch({ ...filters, ...(location ?? {}) });
  const url = endpoint(baseUrl);
  const hasCoordinates = input.latitude !== null;
  let requestUrl = url;
  // Public reads carry no account credentials; a coordinate POST must not
  // follow a redirect or be cached by the client.
  const init = { method: 'GET', headers: { accept: 'application/json' }, credentials:'omit', redirect:'error', cache:'no-store', signal };
  if (hasCoordinates) {
    init.method = 'POST';
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(input);
  } else {
    const params = new URLSearchParams();
    for (const key of ['category', 'city', 'locality', 'postalCode', 'countryCode', 'limit']) {
      if (input[key]) params.set(key, String(input[key]));
    }
    if (params.size) requestUrl += `${requestUrl.includes('?') ? '&' : '?'}${params}`;
  }
  let response;
  try { response = await fetchImpl(requestUrl, init); }
  catch { throw new ServiceClientError('Service search could not connect to Vetit Online.'); }
  if(response.redirected)throw new ServiceClientError('Service search is temporarily unavailable.',response.status);
  let body;
  try { body = await response.json(); } catch { throw new ServiceClientError('Service search returned an invalid response.', response.status); }
  if (!isResponse(body,input)) throw new ServiceClientError('Service search returned an unsupported response.', response.status);
  if (!response.ok) throw new ServiceClientError(body.state === 'unconfigured' ? 'Service search is not configured.' : 'Service search is temporarily unavailable.', response.status);
  // Forward only the public fields declared by the shared API contract.
  const select=(row,keys)=>Object.fromEntries(keys.map(key=>[key,row[key]]));
  return {apiVersion:1,state:body.state,truncated:body.truncated,services:body.services.map(row=>({...select(row,['id','businessId','title','description','categorySlug','categoryName','mode','city','locality','pricePaise','currencyCode','durationMinutes','providerName','providerSlug','distanceKm']),appointmentRequired:row.appointmentRequired??null})),categories:body.categories.map(row=>select(row,['slug','name','parentSlug','requiresProfessionalVerification','requiresLegalReview']))};
}
