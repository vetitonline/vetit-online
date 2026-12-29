import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { testWebProxySecurity, TEST_WEB_PREVIEW_HOST } from '../src/lib/api/test-web-proxy-security.js';
import { isSameOriginFormMutation } from '../src/lib/api/request-security.js';

const env = { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'codex/development-readiness-2026-10-21' };
const origin = 'https://' + TEST_WEB_PREVIEW_HOST;
const request = (url, headers) => new Request(url + '/api/seller/business', { method: 'POST', headers, body: '' });

test('only the protected Test branch Preview permits its exact HTTPS host', () => {
  assert.deepEqual(testWebProxySecurity(env), { checkOrigin: true, allowedDomains: [
    { protocol: 'https', hostname: TEST_WEB_PREVIEW_HOST, port: '443' },
  ] });
  assert.equal(TEST_WEB_PREVIEW_HOST, 'vetit-online-git-codex-development-readiness-9fafef-vetitonline.vercel.app');
});
test('non-Test builds and the native-only Test API do not trust a forwarded host', () => {
  for (const config of [{}, { ...env, VERCEL_ENV: 'production' }, { ...env, VERCEL_GIT_COMMIT_REF: 'main' },
    { ...env, VETIT_NATIVE_TEST_API_ONLY: 'true' }, { VERCEL_ENV: 'preview' }]) {
    assert.deepEqual(testWebProxySecurity(config), { checkOrigin: true, allowedDomains: [] });
  }
});
test('Astro build configuration uses the exact-host policy', () => {
  const config = readFileSync(new URL('../astro.config.mjs', import.meta.url), 'utf8');
  assert.match(config, /security:\s*testWebProxySecurity\(\)/);
});
test('seller guard still requires exact Origin even when proxy request URL is corrected', () => {
  const headers = { origin, 'sec-fetch-site': 'same-origin' };
  assert.equal(isSameOriginFormMutation(request('https://localhost', headers)), false);
  assert.equal(isSameOriginFormMutation(request(origin, headers)), true);
  for (const rejected of [
    { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
    { origin: 'https://evil.example', 'sec-fetch-site': 'same-origin' },
    { origin, 'sec-fetch-site': 'cross-site' },
    { origin: 'null' },
    { 'sec-fetch-site': 'same-origin' },
    { origin: 'http://' + TEST_WEB_PREVIEW_HOST },
    { origin: origin + ':444' },
  ]) assert.equal(isSameOriginFormMutation(request(origin, rejected)), false);
});
