import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyBrowserFormReferrerPolicy } from '../src/lib/api/form-document-security.js';
import { isSameOriginFormMutation } from '../src/lib/api/request-security.js';

const html = (policy) => new Headers({'content-type':'text/html; charset=utf-8', ...(policy ? {'referrer-policy':policy}: {})});
test('audited HTML forms can send their actual origin, without external referrer disclosure', () => {
  for (const path of ['/seller','/seller/onboarding','/seller/onboarding/','/seller/products/fixture-id','/seller/stock-health',
    '/admin/support-requests','/admin/cancellation-requests','/admin/support-case','/admin/return-policies','/admin/return-policy-releases','/admin/pricing-plans','/admin/return-requests',
    '/community','/favourites','/animals','/animal-reminders','/my-reviews']) {
    for (const previous of [null,'no-referrer']) {
      const headers = html(previous);
      assert.equal(applyBrowserFormReferrerPolicy(path, headers), true, path);
      assert.equal(headers.get('referrer-policy'), 'same-origin', path);
    }
  }
});
test('authentication/token pages and unrelated documents keep their existing privacy policy', () => {
  for (const path of ['/auth/confirm','/login','/admin/login','/seller/service-photos','/account','/seller/onboarding/extra','/api/seller/business']) {
    const headers = html('no-referrer');
    assert.equal(applyBrowserFormReferrerPolicy(path, headers), false);
    assert.equal(headers.get('referrer-policy'), 'no-referrer');
  }
  const headers = html('strict-origin');
  assert.equal(applyBrowserFormReferrerPolicy('/seller/onboarding', headers), false);
  assert.equal(headers.get('referrer-policy'), 'strict-origin');
});
test('JSON responses and redirects are unchanged', () => {
  for (const type of [null,'application/json','text/plain']) {
    const headers = new Headers({'referrer-policy':'no-referrer', ...(type ? {'content-type':type}: {})});
    assert.equal(applyBrowserFormReferrerPolicy('/seller/onboarding',headers),false);
    assert.equal(headers.get('referrer-policy'),'no-referrer');
  }
});
test('middleware applies policy before the fallback privacy header and skips native-only mode', () => {
  const code = readFileSync(new URL('../src/middleware.ts',import.meta.url),'utf8');
  const apply = code.indexOf('if (!testApi) applyBrowserFormReferrerPolicy(context.url.pathname, response.headers)');
  const fallback = code.indexOf("response.headers.set('Referrer-Policy', 'no-referrer')");
  assert.ok(apply >= 0 && fallback > apply);
});
test('same-origin form guard stays strict for null, missing and foreign Origin', () => {
  const origin = 'https://test.example';
  for (const [headers, expected] of [
    [{origin,'sec-fetch-site':'same-origin'},true],
    [{origin:'null','sec-fetch-site':'same-origin'},false],
    [{'sec-fetch-site':'same-origin'},false],
    [{origin:'https://foreign.example','sec-fetch-site':'same-site'},false],
    [{origin,'sec-fetch-site':'cross-site'},false],
  ]) {
    assert.equal(isSameOriginFormMutation(new Request(origin+'/api/seller/business',{method:'POST',headers})),expected);
  }
});
