// A normal browser form navigation under Referrer-Policy: no-referrer sends
// Origin: null, even for a same-origin POST (Fetch Standard). That correctly
// fails the existing mutation guards. Permit referrers only within our origin
// on the audited HTML form documents. Never relax the Origin/actor checks.
const FORM_DOCUMENT_PATHS = new Set([
  '/seller', '/seller/onboarding', '/seller/stock-health',
  '/admin/support-requests', '/admin/cancellation-requests', '/admin/support-case',
  '/admin/return-policies', '/admin/return-policy-releases', '/admin/pricing-plans',
  '/admin/return-requests',
  '/community', '/favourites', '/animals', '/animal-reminders', '/my-reviews',
]);

export function applyBrowserFormReferrerPolicy(pathname, headers) {
  const path = pathname.replace(/\/$/, '') || '/';
  if (!FORM_DOCUMENT_PATHS.has(path) && !/^\/seller\/products\/[^/]+$/.test(path)) return false;
  if (!/^text\/html(?:\s*;|$)/i.test(headers.get('content-type') ?? '')) return false;
  const existing = headers.get('referrer-policy');
  if (existing !== null && existing.toLowerCase() !== 'no-referrer') return false;
  headers.set('Referrer-Policy', 'same-origin');
  return true;
}
