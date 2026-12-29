// Astro validates proxy-provided hosts before constructing Request.url. Enable
// the exact protected web Preview alias only for the existing Test Git branch.
// Do not trust all Vercel subdomains or turn off the same-origin check.
export const TEST_WEB_PREVIEW_HOST = 'vetit-online-git-codex-development-readiness-9fafef-vetitonline.vercel.app';
const TEST_BRANCH = 'codex/development-readiness-2026-10-21';

export function testWebProxySecurity(env = process.env) {
  const protectedWebPreview = env.VERCEL_ENV === 'preview'
    && env.VERCEL_GIT_COMMIT_REF === TEST_BRANCH
    && env.VETIT_NATIVE_TEST_API_ONLY !== 'true';
  return {
    checkOrigin: true,
    allowedDomains: protectedWebPreview
      ? [{ protocol: 'https', hostname: TEST_WEB_PREVIEW_HOST, port: '443' }]
      : [],
  };
}
