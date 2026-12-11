import type { APIRoute } from 'astro';
import { readBoundedBody, RequestTooLargeError } from '../../../lib/api/read-bounded-body';
import { isSameOriginFormMutation } from '../../../lib/api/request-security.js';
import { safeNextPath } from '../../../lib/auth/navigation.js';
import { sendEmailOtp, sendIndianPhoneOtp, verifyEmailOtp, verifyIndianPhoneOtp } from '../../../lib/auth/otp';
import { createSupabaseServerClient } from '../../../lib/supabase/server';

const reply = (status: number, message?: string) => Response.json(message ? { message } : { ok: true }, {
  status, headers: { 'Cache-Control': 'private, no-store' },
});

export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isSameOriginFormMutation(request)) return reply(403, 'This sign-in request was blocked.');
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return reply(415, 'Invalid sign-in request.');
  }
  let raw: unknown;
  try { raw = JSON.parse(await readBoundedBody(request, 4 * 1024)); }
  catch (error) {
    return error instanceof RequestTooLargeError
      ? reply(413, 'This sign-in request is too large.')
      : reply(400, 'Invalid sign-in request.');
  }
  if (!raw || typeof raw !== 'object') return reply(400, 'Invalid sign-in request.');
  const { action, method, contact, code, next } = raw as Record<string, unknown>;
  if ((action !== 'send' && action !== 'verify') || (method !== 'email' && method !== 'phone') ||
      typeof contact !== 'string' || contact.length > 254 || !contact.trim() ||
      (action === 'verify' && (typeof code !== 'string' || !/^\d{6,8}$/.test(code)))) {
    return reply(400, 'Check your contact details and one-time code.');
  }
  const origin = new URL(request.url).origin;
  const returnPath = safeNextPath(typeof next === 'string' ? next : null, origin);
  const route = new URL(returnPath, origin).pathname;
  const shouldCreateUser = route !== '/admin' && !route.startsWith('/admin/');
  const callback = new URL('/auth/callback', origin);
  callback.searchParams.set('next', returnPath);
  try {
    const client = createSupabaseServerClient({request, cookies});
    const outcome = action === 'send'
      ? method === 'email'
        ? await sendEmailOtp(client, contact, callback.href, shouldCreateUser)
        : await sendIndianPhoneOtp(client, contact, shouldCreateUser)
      : method === 'email'
        ? await verifyEmailOtp(client, contact, String(code))
        : await verifyIndianPhoneOtp(client, contact, String(code));
    if (outcome.error) return outcome.error.status === 429
      ? reply(429, 'Too many attempts. Wait before trying again.')
      : (outcome.error.status ?? 0) >= 500
      ? reply(503, 'Sign-in is temporarily unavailable. Try again shortly.')
      : reply(400, action === 'send' ? 'Could not send a sign-in code. Check your contact details and try again.' : 'This code could not be verified. Request a new code if needed.');
    if (action === 'verify' && !outcome.data.session) return reply(400, 'This code did not establish a session.');
    return reply(200);
  } catch {
    return reply(503, 'Sign-in is temporarily unavailable. Try again shortly.');
  }
};
