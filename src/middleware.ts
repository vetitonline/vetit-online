import { defineMiddleware } from 'astro:middleware';
import { isProtectedPath } from './lib/auth/navigation.js';
import { nativeTestApiRejection } from './lib/api/native-test-boundary';

export const onRequest = defineMiddleware(async (context, next) => {
  const env: Record<string, string | undefined> = process.env;
  if (env.VETIT_NATIVE_TEST_API_ONLY === 'true') {
    const rejection = nativeTestApiRejection(context.request);
    if (rejection) return rejection;
  }
  const response = await next();
  if (isProtectedPath(context.url.pathname) || /^\/(login|auth)(\/|$)/.test(context.url.pathname)) {
    response.headers.set('Cache-Control', 'private, no-store');
    if (!response.headers.has('Referrer-Policy')) {
      response.headers.set('Referrer-Policy', 'no-referrer');
    }
  }
  return response;
});
