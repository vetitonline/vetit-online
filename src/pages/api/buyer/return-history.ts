import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {returnHistoryEnabled,returnHistoryResponse} from '../../../lib/buyer/return-history.js';
export const prerender=false;
export const GET:APIRoute=async({request,cookies})=>{
 const enabled=returnHistoryEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_RETURN_INTAKE,import.meta.env.VETIT_TEST_RETURN_DECISIONS,import.meta.env.VETIT_TEST_RETURN_PROGRESS,import.meta.env.VETIT_TEST_RETURN_HISTORY);
 const auth=enabled?await authenticateApiRequest(request,cookies):{state:'unavailable' as const};
 return returnHistoryResponse(request,auth,enabled,async cursor=>{
  if(auth.state!=='authenticated')return {data:null,error:true};
  return callProposedCommerceRpc(auth.supabase,'vetit_my_return_history',cursor);
 });
};
