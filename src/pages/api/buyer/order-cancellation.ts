import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {allowTestCancellationIntake,cancellationResponse} from '../../../lib/buyer/cancellation-intake.js';
export const prerender=false;
const handle:APIRoute=async({request,cookies})=>{
 const auth=await authenticateApiRequest(request,cookies);
 return cancellationResponse(request,auth,allowTestCancellationIntake(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_CANCELLATION_INTAKE),
  async(args,submit)=>{
   if(auth.state!=='authenticated')return {data:null,error:true};
   return submit&&args.p_reason?callProposedCommerceRpc(auth.supabase,'vetit_request_order_cancellation',{p_order_id:args.p_order_id,p_reason:args.p_reason}):
    callProposedCommerceRpc(auth.supabase,'vetit_buyer_cancellation_status',{p_order_id:args.p_order_id});
  });
};
export const GET=handle;
export const POST=handle;
