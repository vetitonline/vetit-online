import {parseBearerAccessToken} from '../supabase/auth-token.js';

const publicReads = new Set(['/api/catalog', '/api/catalog/window', '/api/services', '/api/services/slots']);
const sessionReads = new Set(['/api/moderation-session', '/api/moderation', '/api/buyer/orders', '/api/appointments', '/api/seller/catalogue']);
const sessionWrites = new Set(['/api/moderation', '/api/checkout/quote', '/api/appointments', '/api/buyer/appointments', '/api/seller/catalogue']);

/** Restrict the separate device-facing Test deployment before any page or RPC runs. */
export function nativeTestApiRejection(request: Request): Response | undefined {
  const {pathname} = new URL(request.url);
  const path = pathname.replace(/\/$/, '');
  if (request.method === 'GET' && publicReads.has(path)) return;

  const supportsMethod = request.method === 'GET' && sessionReads.has(path) ||
    request.method === 'POST' && sessionWrites.has(path);
  const headers = {'Cache-Control': 'private, no-store'};
  if (!supportsMethod) return Response.json({error: 'Not found'}, {status: 404, headers});
  if (!parseBearerAccessToken(request.headers.get('authorization'))) {
    return Response.json({error: 'Test bearer session required'}, {status: 401, headers});
  }
  // Each allowed route still verifies the bearer with Test Auth and applies its normal roles and RLS.
}
