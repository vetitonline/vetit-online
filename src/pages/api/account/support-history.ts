import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {supportEnabled} from '../../../lib/support/intake.js';
import {supportHistoryResponse} from '../../../lib/support/history.js';
export const prerender=false;
export const GET:APIRoute=async({request,cookies})=>{
 const enabled=supportEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_SUPPORT_INTAKE);
 const auth=enabled?await authenticateApiRequest(request,cookies):{state:'unavailable' as const};
 return supportHistoryResponse(request,auth,enabled,async query=>{
  if(auth.state!=='authenticated')return{data:null,error:true};
  if(query.kind==='list')return callProposedCommerceRpc(auth.supabase,'vetit_my_support_case_page',{p_before_at:query.beforeAt,p_before_id:query.beforeId});
  return callProposedCommerceRpc(auth.supabase,'vetit_my_support_case_thread',{p_case_id:query.caseId,p_before_version:query.beforeVersion});
 });
};
