import type { APIRoute } from 'astro';
import { readJsonBody } from '../../../lib/api/json-body.js';
import { authenticateApiRequest } from '../../../lib/supabase/api-auth';
import { callProposedCommerceRpc } from '../../../lib/supabase/proposed-commerce-rpc';
import { isSameOriginMutation } from '../../../lib/api/request-security.js';
import { allowTestFulfilmentActions, executeForwardFulfilment } from '../../../lib/seller/fulfilment-actions.js';

export const prerender = false;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
});
export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isSameOriginMutation(request)) return json({ state: 'forbidden' }, 403);
  if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') return json({ state: 'invalid_request' }, 415);
  const auth = await authenticateApiRequest(request, cookies);
  if (auth.state === 'unavailable') return json({ state: 'unavailable' }, 503);
  if (auth.state !== 'authenticated') return json({ state: 'unauthorized' }, 401);
  const enabled = allowTestFulfilmentActions(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_FULFILMENT_ACTIONS);
  if (!enabled) return json({ state:'unavailable' },503);
  const body = await readJsonBody(request);
  if (!body.ok) return json({ state: 'invalid_request' }, body.status);
  const result = await executeForwardFulfilment({
    input:body.value,actorId:auth.user.id,enabled,
    invoke:args=>callProposedCommerceRpc(auth.supabase,'advance_seller_fulfilment',args),
  });
  return json(result.body,result.status);
};
