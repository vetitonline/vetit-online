import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const output = new URL('../.vercel/output/', import.meta.url);
const config = JSON.parse(await readFile(new URL('config.json', output), 'utf8'));
const { default: handler } = await import(new URL('functions/_render.func/dist/server/entry.mjs', output));
const origin = 'https://vetit-preview.example.invalid';
const syntheticToken = 'synthetic_only_test_token_hash';

for (const [client, userAgent] of Object.entries({
  web: 'Mozilla/5.0 Chrome/130.0.0.0 Safari/537.36',
  iOS: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1',
  Android: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36',
})) {
  test(`Vercel artifact sends readable Auth pages to ${client}`, async () => {
    for (const route of ['/auth/confirm', '/auth/callback']) {
      assert.ok(config.routes.some(({ src, dest }) => src && dest === '_render' && new RegExp(src).test(route)));
    }

    for (const [query, status, copy] of [
      ['', 400, /This link is invalid/],
      [`?token_hash=${syntheticToken}&type=email`, 200, /Confirm and continue/],
      [`?token_hash=${syntheticToken}&type=recovery`, 200, /Update password/],
    ]) {
      const response = await handler.fetch(new Request(`${origin}/auth/confirm${query}`, {
        headers: { 'user-agent': userAgent },
      }));
      assert.equal(response.status, status);
      assert.match(response.headers.get('content-type') ?? '', /^text\/html\b/i);
      assert.equal(response.headers.get('referrer-policy'), 'strict-origin');
      assert.doesNotMatch(response.headers.get('content-disposition') ?? '', /attachment/i);
      assert.match(await response.text(), copy);
    }

    for (const [formOrigin, fetchSite, status] of [
      [origin, 'same-origin', 400],
      ['null', 'same-origin', 403],
      ['https://outside.example.invalid', 'cross-site', 403],
      [origin, 'cross-site', 403],
    ]) {
      const response = await handler.fetch(new Request(`${origin}/auth/confirm`, {
        method: 'POST',
        headers: { 'user-agent': userAgent, origin: formOrigin, 'sec-fetch-site': fetchSite },
        body: new URLSearchParams({ type: 'email' }),
      }));
      assert.equal(response.status, status);
      assert.match(await response.text(), status === 403
        ? /request was blocked|Cross-site POST form submissions are forbidden/
        : /This link is invalid/);
    }

    const callback = await handler.fetch(new Request(`${origin}/auth/callback`, {
      headers: { 'user-agent': userAgent },
    }));
    assert.equal(callback.status, 303);
    assert.equal(callback.headers.get('location'), '/login?reason=callback-failed');
  });
}
