import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchCatalog, fetchCatalogWindow } from '../src/lib/marketplace/catalog-client.js';
import { requestServices } from '../src/lib/services/service-client.js';
import { requestAppointmentSlots } from '../src/lib/services/appointment-client.js';
import { assertTestSupabaseUrl, resolveMobileApiBase, TEST_SUPABASE_ORIGIN } from '../src/lib/supabase/test-endpoints.js';

// Run against the local Astro Test host or the isolated Native Test API.
// This is a read-only acceptance gate. A missing fixture is a failure.
assertTestSupabaseUrl(process.env.PUBLIC_SUPABASE_URL);
const suppliedOrigin = process.env.VETIT_ACCEPTANCE_TEST_ORIGIN ?? 'http://127.0.0.1:4321';
const baseUrl = resolveMobileApiBase(suppliedOrigin, suppliedOrigin);
assert.ok(new URL(baseUrl).protocol === 'http:' || baseUrl === 'https://vetit-native-test-api.vercel.app',
  'Run against the local or LAN Astro Test server or the isolated Native Test API');
const fixtureSlug = process.env.VETIT_TEST_PRODUCT_SLUG;
assert.match(fixtureSlug ?? '', /^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Set the published Test product slug');
const expectVariants = process.env.VETIT_TEST_PRODUCT_MODE === 'two-variants';
assert.ok(expectVariants || !process.env.VETIT_TEST_PRODUCT_MODE || process.env.VETIT_TEST_PRODUCT_MODE === 'fixed',
  'Use fixed or two-variants for VETIT_TEST_PRODUCT_MODE');
const serviceTitle = process.env.VETIT_TEST_SERVICE_TITLE ?? 'Test Vet Consultation';
const fetchImpl = (url, init) => {
  assert.equal(new URL(url).origin, baseUrl, 'Acceptance requests must stay on the selected Test API');
  return fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(15000) });
};
const options = { baseUrl, fetchImpl };

test('published Test product is browsable, priced and has a downloadable seller photo', async () => {
  const detail = await fetchCatalog({ product: fixtureSlug, pageSize: 1 }, options);
  assert.equal(detail.state, 'available');
  const product = detail.products.find(item => item.slug === fixtureSlug);
  assert.ok(product, 'Expected published Test product is missing');
  assert.equal(product.currencyCode, 'INR');
  assert.ok(product.priceMinor > 0, 'A current INR price is required');
  assert.equal(product.priceIsFrom, expectVariants);
  if (expectVariants) {
    assert.equal(product.variants?.length, 2, 'Expected exactly two active priced variants');
    assert.equal(new Set(product.variants.map(variant => variant.id)).size, 2);
    assert.equal(new Set(product.variants.map(variant => variant.label)).size, 2);
    assert.equal(new Set(product.variants.map(variant => variant.priceMinor)).size, 2);
    assert.equal(product.priceMinor, Math.min(...product.variants.map(variant => variant.priceMinor)));
    assert.ok(product.variants.every(variant => variant.active && variant.currencyCode === 'INR'));
  }
  assert.ok(product.species.length, 'Product must be linked to an animal');
  assert.ok(product.categorySlug, 'Product must be linked to a catalogue category');

  // Search the display title, independent of how the seller chose the slug.
  const query = { query: product.title, pageSize: 24 };
  for (const result of await Promise.all([
    fetchCatalog({ ...query, sort: 'name' }, options),
    fetchCatalog({ ...query, animal: product.species[0], category: product.categorySlug, sort: 'price-asc' }, options),
    fetchCatalog({ ...query, animal: product.species[0], category: product.categorySlug, sort: 'price-desc',
      minPriceRupees: Math.floor(product.priceMinor / 100), maxPriceRupees: Math.ceil(product.priceMinor / 100) }, options),
    fetchCatalogWindow(query, options),
  ])) {
    assert.ok(result.products.some(item => item.id === product.id), 'Search or category browsing lost the fixture');
  }

  assert.ok(product.imageUrl, 'Expected seller photo is missing');
  let photo;
  try { photo = new URL(product.imageUrl); }
  catch { assert.fail('Seller photo URL is invalid'); }
  assert.ok(photo.origin === TEST_SUPABASE_ORIGIN && photo.pathname.startsWith('/storage/v1/object/sign/listing-images/'),
    'Seller photo must be signed by Vetit Test Storage');
  let response;
  try {
    response = await fetch(photo, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  } catch {
    assert.fail('Signed seller photo could not be downloaded');
  }
  assert.ok(response.ok, `Signed seller photo returned HTTP ${response.status}`);
  assert.match(response.headers.get('content-type') ?? '', /^image\/(?:jpeg|png|webp|avif)(?:;|$)/);
  assert.ok((await response.arrayBuffer()).byteLength > 0, 'Seller photo response was empty');
});

test('published Test service is discoverable by city and postcode and has an available slot', async () => {
  const response = await requestServices({ ...options, filters: { city: 'Pune', postalCode: '411001' } });
  assert.equal(response.state, 'available');
  const service = response.services.find(item => item.title === serviceTitle);
  assert.ok(service, 'Expected published Test service is missing');
  const availability = await requestAppointmentSlots({ ...options, serviceListingId: service.id });
  assert.ok(availability.slots.length > 0, 'Expected at least one available Test appointment');
});
