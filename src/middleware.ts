import { defineMiddleware } from 'astro:middleware';
import { isProtectedPath } from './lib/auth/navigation.js';
import { applyBrowserFormReferrerPolicy } from './lib/api/form-document-security.js';
import { nativeTestApiRejection } from './lib/api/native-test-boundary';
import { getSupabasePublicConfig } from './lib/supabase/config';
import { resolveTestBuildRevision, runtimeStatusResponse, TEST_REVISION_HEADER } from './lib/api/test-runtime-status.js';

export const onRequest = defineMiddleware(async (context, next) => {
  const env: Record<string, string | undefined> = process.env;
  const testApi = env.VETIT_NATIVE_TEST_API_ONLY === 'true';
  // Vercel git deployments report the revision; prebuilt candidates can bake
  // the clean checkout revision at build time. Disagreement is never ready.
  const revision = testApi ? resolveTestBuildRevision(env.VERCEL_GIT_COMMIT_SHA, import.meta.env.VETIT_TEST_BUILD_REVISION) : null;
  if (context.url.pathname.replace(/\/$/, '') === '/api/test-readiness') {
    let config = null;
    if (testApi) try { config = getSupabasePublicConfig(); } catch { /* Fail closed. */ }
    const response = runtimeStatusResponse(context.request, {enabled:testApi,config,revision});
    if (testApi && revision) response.headers.set(TEST_REVISION_HEADER, revision);
    return response;
  }
  if (testApi) {
    const rejection = nativeTestApiRejection(context.request);
    if (rejection) {
      if (revision) rejection.headers.set(TEST_REVISION_HEADER, revision);
      return rejection;
    }
  }
  const response = await next();
  if (testApi && revision) response.headers.set(TEST_REVISION_HEADER, revision);
  if (!testApi) applyBrowserFormReferrerPolicy(context.url.pathname, response.headers);
  if (isProtectedPath(context.url.pathname) || /^\/(login|auth)(\/|$)/.test(context.url.pathname)) {
    response.headers.set('Cache-Control', 'private, no-store');
    if (!response.headers.has('Referrer-Policy')) {
      response.headers.set('Referrer-Policy', 'no-referrer');
    }
  }
  return response;
});
