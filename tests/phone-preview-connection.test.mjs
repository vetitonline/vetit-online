import test from 'node:test';
import assert from 'node:assert/strict';
import {checkPhonePreview as runCheck, checkAdvertisedAddress} from '../scripts/check-phone-preview.mjs';
const interfaces = {WiFi: [{address: '192.168.1.35', family: 'IPv4', internal: false}]};
const checkPhonePreview = options => runCheck({...options, interfaces});
function responder({broken, wrongName = false, wrongSdk = false, redirectedBundle = false} = {}) {
  const requests = [];
  const fetchImpl = async (value, options) => {
    const url = new URL(value); requests.push({url, options});
    assert.equal(url.hostname, '127.0.0.1');
    assert.equal(options.redirect, 'error'); assert.equal(options.credentials, 'omit');
    if (url.pathname === '/__device/health') return Response.json({fixtureOnly: true, databaseAccess: false, providerAccess: false, mutationsEnabled: false});
    if (url.pathname === '/status') {
      if (broken === 'metro') throw Error('not listening');
      return new Response('packager-status:running');
    }
    if (url.pathname === '/') return Response.json({extra: {expoClient: {name: wrongName ? 'Hello world' : 'Vetit Online', hostUri: `192.168.1.35:${url.port}`, sdkVersion: wrongSdk ? '56.0.0' : '57.0.0'}}, launchAsset: {url: `http://192.168.1.35:${url.port}/index.bundle?platform=${url.searchParams.get('platform')}`}});
    if (redirectedBundle) throw Error('redirect rejected');
    if (url.searchParams.get('platform') === broken) return Response.json({error: 'bundle failed'}, {status: 500});
    return new Response('/* synthetic compiled bundle */', {headers: {'Content-Type': 'application/javascript'}});
  };
  return {fetchImpl, requests};
}
test('connection check verifies both development bundles locally without following advertised hosts', async () => {
  const r = responder(); const result = await checkPhonePreview({port: 8090, fetchImpl: r.fetchImpl});
  assert.equal(result.passed, true); assert.equal(result.phoneReachabilityVerified, false);
  assert.deepEqual(result.checks.map(c => c.check), ['fixture_api', 'metro', 'ios_advertised_address', 'ios_development_bundle', 'android_advertised_address', 'android_development_bundle']);
  assert.equal(r.requests.length, 6);
});
test('failed Metro stops before attempting bundles', async () => {
  const r = responder({broken: 'metro'}); const result = await checkPhonePreview({fetchImpl: r.fetchImpl});
  assert.equal(result.passed, false); assert.equal(result.checks.length, 2); assert.equal(r.requests.length, 2);
});
test('either platform compilation failure remains distinct from a passing peer bundle', async () => {
  for (const broken of ['ios', 'android']) {
    const result = await checkPhonePreview({fetchImpl: responder({broken}).fetchImpl});
    assert.equal(result.passed, false);
    assert.equal(result.checks.find(c => c.check === `${broken}_development_bundle`).passed, false);
  }
});
test('wrong project, unsupported SDK, redirects and non-isolated APIs cannot pass', async () => {
  for (const options of [{wrongName: true}, {wrongSdk: true}, {redirectedBundle: true}]) assert.equal((await checkPhonePreview({fetchImpl: responder(options).fetchImpl})).passed, false);
  const r = responder(); const fetchImpl = (url, options) => url.includes('/__device/health') ? Promise.resolve(Response.json({fixtureOnly: false})) : r.fetchImpl(url, options);
  assert.equal((await checkPhonePreview({fetchImpl})).checks[0].passed, false);
});

test('stale Wi-Fi addresses and mismatched bundle hosts are detected independently of compilation', () => {
  assert.equal(checkAdvertisedAddress('192.168.1.35:8081', 'http://192.168.1.35:8081', interfaces).passed, true);
  for (const [host, origin] of [['192.168.1.20:8081', 'http://192.168.1.20:8081'], ['192.168.1.35:8081', 'http://other-host.invalid'], ['127.0.0.1:8081', 'http://127.0.0.1:8081'], ['8.8.8.8:8081', 'http://8.8.8.8:8081'], ['user:secret@192.168.1.35:8081', 'http://192.168.1.35:8081']]) assert.equal(checkAdvertisedAddress(host, origin, interfaces).passed, false);
});
