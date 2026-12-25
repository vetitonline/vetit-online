import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {allowTestDeletionIntake,deletionIntakeResponse,DELETION_CONFIRMATION,WITHDRAW_CONFIRMATION} from '../../../lib/legal/account-deletion.js';
export const prerender=false;
const handle:APIRoute=async({request,cookies})=>{
 const enabled=allowTestDeletionIntake(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_ACCOUNT_DELETION_INTAKE);
 const auth=enabled?await authenticateApiRequest(request,cookies):{state:'unavailable' as const};
 return deletionIntakeResponse(request,auth,enabled,async action=>{
  if(auth.state!=='authenticated')return{data:null,error:true};
  if(action.kind==='request')return callProposedCommerceRpc(auth.supabase,'vetit_request_account_deletion',{p_confirmation:DELETION_CONFIRMATION,p_previous_request_id:action.previousRequestId});
  if(action.kind==='withdraw')return callProposedCommerceRpc(auth.supabase,'vetit_withdraw_account_deletion',{p_request_id:action.requestId,p_confirmation:WITHDRAW_CONFIRMATION});
  return callProposedCommerceRpc(auth.supabase,'vetit_my_deletion_request_status',{});
 });
};
export const GET=handle;
export const POST=handle;
