import {pathToFileURL} from 'node:url';
import {networkInterfaces} from 'node:os';
import {phonePreviewPlan} from './start-phone-preview.mjs';

export function checkAdvertisedAddress(hostUri, bundleOrigin, interfaces) {
  try {
    if (typeof hostUri !== 'string' || !/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(hostUri)) throw Error();
    const url = new URL(`http://${hostUri}`);
    phonePreviewPlan(url.hostname, {port: Number(url.port)});
    const assigned = Object.values(interfaces).flatMap(rows => rows ?? []).some(row => !row.internal && row.address === url.hostname);
    if (!assigned || bundleOrigin !== url.origin) throw Error();
    return {passed: true, expoUrl: `exp://${url.host}`, metroStatusUrl: `${url.origin}/status`, fixtureHealthUrl: `http://${url.hostname}:4324/__device/health`};
  } catch {
    return {passed: false, message: 'Metro advertises an invalid/stale/non-local private address, or its bundle URL uses a different host. Restart with the current laptop Wi-Fi IPv4 address.'};
  }
}

/** Only checks loopback services. It never follows redirects or contacts bundle hosts. */
export async function checkPhonePreview({port = 8081, fetchImpl = fetch, interfaces = networkInterfaces()} = {}) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 4324) throw Error('Invalid Metro port.');
  const metro = `http://127.0.0.1:${port}`;
  const checks = [];
  async function request(url, headers = {}) {
    const response = await fetchImpl(url, {headers, redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(180000)});
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    return response;
  }
  try {
    const health = await (await request('http://127.0.0.1:4324/__device/health')).json();
    if (health.fixtureOnly !== true || health.databaseAccess !== false || health.providerAccess !== false || health.mutationsEnabled !== false) throw Error('Expected isolated fixture API.');
    checks.push({check: 'fixture_api', passed: true});
  } catch {checks.push({check: 'fixture_api', passed: false, message: 'Fixture API unavailable or not isolated. Check the laptop launcher output.'});}
  try {
    const status = await (await request(`${metro}/status`)).text();
    if (status.trim() !== 'packager-status:running') throw Error();
    checks.push({check: 'metro', passed: true});
  } catch {
    checks.push({check: 'metro', passed: false, message: `Metro is not responding on laptop port ${port}.`});
    return {passed: false, checks, phoneReachabilityVerified: false};
  }
  for (const platform of ['ios', 'android']) {
    try {
      const manifest = await (await request(`${metro}/?platform=${platform}`, {accept: 'application/expo+json', 'expo-platform': platform, 'expo-protocol-version': '0'})).json();
      const client = manifest.extra?.expoClient;
      if (client?.name !== 'Vetit Online' || !/^57\./.test(client.sdkVersion ?? '')) throw Error('Wrong project or SDK.');
      const asset = new URL(manifest.launchAsset?.url);
      checks.push({check: `${platform}_advertised_address`, ...checkAdvertisedAddress(client.hostUri, asset.origin, interfaces)});
      // Use only the path/query against loopback; no remote hosts or tokens are fetched.
      if (!['http:', 'https:'].includes(asset.protocol) || asset.username || asset.password) throw Error('Invalid bundle URL.');
      const bundleUrl = new URL(metro);
      bundleUrl.pathname = asset.pathname;
      bundleUrl.search = asset.search;
      const bundle = await request(bundleUrl.href);
      if (!/(?:java|ecma)script/i.test(bundle.headers.get('content-type') ?? '')) throw Error('Metro did not return JavaScript.');
      const size = (await bundle.arrayBuffer()).byteLength;
      if (size === 0) throw Error('Empty bundle.');
      checks.push({check: `${platform}_development_bundle`, passed: true, sdk: client.sdkVersion, bytes: size});
    } catch {
      checks.push({check: `${platform}_development_bundle`, passed: false, message: 'Manifest/project/SDK or development bundling failed. Read the Metro terminal error.'});
    }
  }
  return {passed: checks.every(row => row.passed), checks, phoneReachabilityVerified: false, note: 'Local compilation does not verify the Windows firewall, phone route, Expo Go client compatibility or JavaScript execution on the phones. Open the printed laptop /status and fixture health URLs in each phone browser.'};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length && (args.length !== 2 || args[0] !== '--port' || !/^\d+$/.test(args[1]))) throw Error('Usage: node scripts/check-phone-preview.mjs [--port PORT]');
    const result = await checkPhonePreview({port: args.length ? Number(args[1]) : 8081});
    console.log(JSON.stringify(result, null, 2));
    if (!result.passed) process.exitCode = 1;
  } catch (error) {console.error(error.message); process.exitCode = 1;}
}
