const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const POSTAL = /^[a-z0-9][a-z0-9 -]{0,19}$/i;

export class ServiceSearchError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ServiceSearchError';
  }
}

function optionalText(value, label, max = 100) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string') throw new ServiceSearchError(`${label} is invalid.`);
  if (/[\u0000-\u001f\u007f]/.test(value)) throw new ServiceSearchError(`${label} is invalid.`);
  const text = value.trim().replace(/\s+/g, ' ');
  if (text.length > max || /[\u0000-\u001f\u007f]/.test(text)) throw new ServiceSearchError(`${label} is invalid.`);
  return text;
}

function getValue(input, key) {
  return input instanceof URLSearchParams ? input.get(key) : input?.[key];
}

function numberValue(value, label) {
  if (typeof value !== 'number' && typeof value !== 'string') throw new ServiceSearchError(`${label} is invalid.`);
  if (typeof value === 'string' && !/^-?\d+(?:\.\d+)?$/.test(value.trim())) throw new ServiceSearchError(`${label} is invalid.`);
  const number = Number(value);
  if (!Number.isFinite(number)) throw new ServiceSearchError(`${label} is invalid.`);
  return number;
}

/** Shared, bounded search contract for the Astro routes and native API clients. */
export function normalizeServiceSearch(input = {}) {
  const category = optionalText(getValue(input, 'category'), 'Service category', 120);
  const city = optionalText(getValue(input, 'city'), 'City');
  const locality = optionalText(getValue(input, 'locality'), 'Area or locality');
  const postalCode = optionalText(getValue(input, 'postalCode') ?? getValue(input, 'postal_code'), 'Postal code', 20);
  const countryCode = optionalText(getValue(input, 'countryCode') ?? getValue(input, 'country_code') ?? 'IN', 'Country code', 2).toUpperCase();
  const latitudeValue = getValue(input, 'latitude');
  const longitudeValue = getValue(input, 'longitude');
  const latitude = latitudeValue == null || latitudeValue === '' ? null : numberValue(latitudeValue, 'Latitude');
  const longitude = longitudeValue == null || longitudeValue === '' ? null : numberValue(longitudeValue, 'Longitude');
  const radiusValue = getValue(input, 'radiusKm');
  const radiusKm = radiusValue == null || radiusValue === '' ? null : numberValue(radiusValue, 'Search radius');
  const limitValue = getValue(input, 'limit');
  const limit = limitValue == null || limitValue === '' ? 60 : numberValue(limitValue, 'Result limit');

  if (category && !SLUG.test(category)) throw new ServiceSearchError('Service category is invalid.');
  if (countryCode.length !== 2 || !/^[A-Z]{2}$/.test(countryCode)) throw new ServiceSearchError('Country code is invalid.');
  if (postalCode && !POSTAL.test(postalCode)) throw new ServiceSearchError('Postal code is invalid.');
  if ((latitude === null) !== (longitude === null)
    || (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90))
    || (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180))) {
    throw new ServiceSearchError('Location coordinates are invalid.');
  }
  if (radiusKm !== null && (!Number.isFinite(radiusKm) || radiusKm < 1 || radiusKm > 100 || latitude === null)) {
    throw new ServiceSearchError('Distance search needs a current location and a radius from 1 to 100 km.');
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new ServiceSearchError('Result limit is invalid.');

  return { category, city, locality, postalCode, countryCode, latitude, longitude, radiusKm, limit };
}

/** Reduce device location precision before any request; reject invalid input. */
export function approximateServiceLocation(latitude,longitude,radiusKm){
  if(typeof latitude!=='number'||typeof longitude!=='number'||typeof radiusKm!=='number')throw new ServiceSearchError('Location coordinates are invalid.');
  normalizeServiceSearch({latitude,longitude,radiusKm});
  return {latitude:Math.round(latitude*1000)/1000,longitude:Math.round(longitude*1000)/1000,radiusKm};
}

/** Resolve all active descendants, including grandchildren, from the public taxonomy.
 * A visited set guards malformed or cyclic input; never guess at absent categories. */
export function serviceCategoryBranch(rows, selectedSlug) {
  const selected = rows.find(row => row.slug === selectedSlug);
  if (!selected) return [];
  const children = new Map();
  for (const row of rows) {
    if (!children.has(row.parent_id)) children.set(row.parent_id, []);
    children.get(row.parent_id).push(row.id);
  }
  const seen = new Set(), pending = [selected.id];
  for (let i = 0; i < pending.length; i++) {
    const id = pending[i];
    if (seen.has(id)) continue;
    seen.add(id);
    for (const child of children.get(id) ?? []) if (!seen.has(child)) pending.push(child);
  }
  // Preserve the existing taxonomy order instead of traversal order.
  return [...new Set(rows.filter(row => seen.has(row.id)).map(row => row.id))];
}

/** Use server-owned names and parent links to distinguish duplicate leaf labels. */
export function serviceCategoryOptions(categories) {
  const bySlug = new Map(categories.map(item => [item.slug, item]));
  return categories.map(item => {
    const names = [], seen = new Set();
    let node = item;
    while (node && !seen.has(node.slug)) {
      seen.add(node.slug); names.push(node.name);
      node = node.parentSlug ? bySlug.get(node.parentSlug) : undefined;
    }
    // An invalid cycle must not fabricate a path.
    return { ...item, label: node ? item.name : names.reverse().join(' › ') };
  });
}

export function hasServiceLocationFilter(search) {
  return Boolean(search.city || search.locality || search.postalCode || search.latitude !== null);
}

const EARTH_RADIUS_KM = 6371.0088;
/** Conservative bounding rectangle for a spherical radius search.
 * Cross-dateline and polar windows omit the longitude restriction so no
 * legitimate candidate is lost. Exact distance is still checked afterward. */
export function serviceSearchBounds(search) {
  if (search.latitude === null || search.longitude === null) return null;
  const radius = search.radiusKm ?? 25, rad = Math.PI / 180;
  const lat = search.latitude * rad, angular = radius / EARTH_RADIUS_KM;
  const epsilon = 0.000001;
  const minLatitude = Math.max(-90, (lat - angular) / rad - epsilon);
  const maxLatitude = Math.min(90, (lat + angular) / rad + epsilon);
  let minLongitude = null, maxLongitude = null;
  if (minLatitude > -90 && maxLatitude < 90) {
    const delta = Math.asin(Math.min(1, Math.sin(angular) / Math.cos(lat))) / rad + epsilon;
    const west = search.longitude - delta, east = search.longitude + delta;
    if (west >= -180 && east <= 180) { minLongitude = west; maxLongitude = east; }
  }
  return { minLatitude, maxLatitude, minLongitude, maxLongitude };
}

export function serviceCoverageNotice(truncated, resultCount) {
  if (!truncated) return null;
  return resultCount === 0
    ? 'No matches in the limited results checked. More matching providers may exist; try a specific service type or location.'
    : 'Only a limited set of matching services is shown. Narrow your service type or location to refine the results.';
}

/** Call only after an available response with zero results. An unfiltered
 * empty response does not imply that the user's location or filters are wrong. */
export function serviceEmptyNotice({truncated=false,filtered=false,nearby=false}={}) {
  const limited = serviceCoverageNotice(truncated,0);
  if (limited) return { title:'Limited search results', message:limited };
  if (nearby) return { title:'No matching services', message:'No published verified services match this distance. Try a wider radius or search by city or postcode.' };
  if (filtered) return { title:'No matching services', message:'No published services match these filters. Clear the filters or try another location.' };
  return { title:'No services available yet', message:'Verified providers will appear when their service listings are published.' };
}

export function haversineDistanceKm(latitudeA, longitudeA, latitudeB, longitudeB) {
  const toRadians = value => value * Math.PI / 180;
  const dLat = toRadians(latitudeB - latitudeA);
  const dLon = toRadians(longitudeB - longitudeA);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRadians(latitudeA)) * Math.cos(toRadians(latitudeB)) * Math.sin(dLon / 2) ** 2;
  const bounded = Math.max(0, Math.min(1, a));
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(bounded), Math.sqrt(1 - bounded));
}

export function normalizePostalCode(value) {
  return String(value ?? '').toLocaleLowerCase().replace(/[\s-]/g, '');
}

export function matchServiceLocation(location, search) {
  const hasLocationFilter = hasServiceLocationFilter(search);
  if (!hasLocationFilter) return { matches: true, distanceKm: null };
  if (!location || location.is_public !== true || location.is_active !== true || location.country_code !== search.countryCode) return { matches: false, distanceKm: null };
  if (search.city && !String(location.city ?? '').toLocaleLowerCase().includes(search.city.toLocaleLowerCase())) return { matches: false, distanceKm: null };
  if (search.locality && !String(location.locality ?? '').toLocaleLowerCase().includes(search.locality.toLocaleLowerCase())) return { matches: false, distanceKm: null };
  if (search.postalCode && !normalizePostalCode(location.postal_code).startsWith(normalizePostalCode(search.postalCode))) return { matches: false, distanceKm: null };

  if (search.latitude === null) return { matches: true, distanceKm: null };
  if (!Number.isFinite(location.latitude) || Math.abs(location.latitude) > 90 || !Number.isFinite(location.longitude) || Math.abs(location.longitude) > 180) return { matches: false, distanceKm: null };
  const distance = haversineDistanceKm(search.latitude, search.longitude, location.latitude, location.longitude);
  const radius = search.radiusKm ?? 25;
  return { matches: distance <= radius, distanceKm: distance <= radius ? Math.min(radius, Math.round(distance * 10) / 10) : null };
}
