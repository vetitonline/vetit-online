import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {stockHealthEnabled,stockHealthResponse,stockThresholdArgs} from '../../../lib/seller/stock-health.js';
import {bulkStockEnabled} from '../../../lib/seller/bulk-stock.js';
export const prerender=false;
const handle:APIRoute=async({request,cookies})=>{
 const enabled=stockHealthEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_STOCK_HEALTH);
 const auth=enabled?await authenticateApiRequest(request,cookies):{state:'unavailable' as const};
 return stockHealthResponse(request,auth,enabled,input=>{
  if(auth.state!=='authenticated')return Promise.resolve({data:null,error:true});
  return input.kind==='read'?(input.query.sku!==undefined?callProposedCommerceRpc(auth.supabase,'vetit_seller_stock_health_search',{p_view:input.query.view,p_after_id:input.query.after,p_sku:input.query.sku}):callProposedCommerceRpc(auth.supabase,'vetit_seller_stock_health',{p_view:input.query.view,p_after_id:input.query.after})):callProposedCommerceRpc(auth.supabase,'vetit_set_stock_threshold',stockThresholdArgs(input.command));
 },bulkStockEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_STOCK_HEALTH,import.meta.env.VETIT_TEST_INVENTORY_ACTIONS,import.meta.env.VETIT_TEST_BULK_STOCK));
};
export const GET=handle;
export const POST=handle;
