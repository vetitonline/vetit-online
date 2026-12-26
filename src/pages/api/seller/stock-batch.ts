import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {bulkStockEnabled,bulkStockResponse} from '../../../lib/seller/bulk-stock.js';
export const prerender=false;
export const POST:APIRoute=async({request,cookies})=>{
 const enabled=bulkStockEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_STOCK_HEALTH,import.meta.env.VETIT_TEST_INVENTORY_ACTIONS,import.meta.env.VETIT_TEST_BULK_STOCK);
 const auth=enabled?await authenticateApiRequest(request,cookies):{state:'unavailable' as const};
 return bulkStockResponse(request,auth,enabled,args=>auth.state==='authenticated'?callProposedCommerceRpc(auth.supabase,'vetit_adjust_stock_batch',args):Promise.resolve({data:null,error:{code:'42501'}}));
};
