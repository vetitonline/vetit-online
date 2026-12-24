import type { APIRoute } from 'astro';
import {allowTestInitialStock,executeInitialStock} from '../../../lib/seller/initial-stock.js';
import {allowTestInventoryActions,executeInventoryAdjustment} from '../../../lib/seller/inventory-actions.js';
import { readJsonBody } from '../../../lib/api/json-body.js';
import { authenticateApiRequest } from '../../../lib/supabase/api-auth';
import { callProposedCommerceRpc } from '../../../lib/supabase/proposed-commerce-rpc';
import { isSameOriginMutation } from '../../../lib/api/request-security.js';

export const prerender = false;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'Vary':'Authorization, Cookie', 'X-Content-Type-Options': 'nosniff' },
});
export const POST: APIRoute = async ({ request, cookies }) => {
  if(new URL(request.url).search)return json({state:'invalid_request'},400);
  if (!isSameOriginMutation(request)) return json({ state: 'forbidden' }, 403);
  if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') return json({ state: 'invalid_request' }, 415);
  const auth = await authenticateApiRequest(request, cookies);
  if (auth.state === 'unavailable') return json({ state: 'unavailable' }, 503);
  if (auth.state !== 'authenticated') return json({ state: 'unauthorized' }, 401);
  const enabled=allowTestInventoryActions(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_INVENTORY_ACTIONS);
  const initialize=allowTestInitialStock(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_INITIAL_STOCK_ACTIONS);
  if(!enabled&&!initialize)return json({state:'unavailable'},503);
  if(request.headers.get('x-vetit-expected-user')!==auth.user.id)return json({state:'unauthorized'},401);
  const body=await readJsonBody(request);
  if(!body.ok)return json({state:'invalid_request'},body.status);
  if(body.value&&typeof body.value==='object'&&'action' in body.value&&body.value.action==='initialize'){
    const result=await executeInitialStock({input:body.value,actorId:auth.user.id,enabled:initialize,invoke:args=>callProposedCommerceRpc(auth.supabase,'initialize_seller_inventory',args)});
    return json(result.body,result.status);
  }
  const result=await executeInventoryAdjustment({input:body.value,actorId:auth.user.id,enabled,
    invoke:args=>callProposedCommerceRpc(auth.supabase,'adjust_reviewed_seller_inventory',args)});
  return json(result.body,result.status);
};
