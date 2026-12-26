import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {supportEnabled,supportResponse} from '../../../lib/support/intake.js';
export const prerender=false;
const handle:APIRoute=async({request,cookies})=>{
 const enabled=supportEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_SUPPORT_INTAKE);
 const auth=enabled?await authenticateApiRequest(request,cookies):{state:'unavailable' as const};
 return supportResponse(request,auth,enabled,async command=>{
  if(auth.state!=='authenticated')return{data:null,error:true};
  if(command&&'action' in command)return callProposedCommerceRpc(auth.supabase,'vetit_followup_support_case',{p_case_id:command.caseId,p_expected_version:command.expectedVersion,p_message:command.message});
  return command?callProposedCommerceRpc(auth.supabase,'vetit_submit_support_case',{p_client_request_id:command.clientRequestId,p_topic:command.topic,p_message:command.message}):
   callProposedCommerceRpc(auth.supabase,'vetit_my_support_cases',{});
 });
};
export const GET=handle;
export const POST=handle;
