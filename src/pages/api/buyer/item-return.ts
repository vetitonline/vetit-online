import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {allowTestReturnIntake,returnIntakeResponse} from '../../../lib/buyer/return-intake.js';
export const prerender=false;
const handle:APIRoute=async({request,cookies})=>{
 const enabled=allowTestReturnIntake(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_RETURN_INTAKE);
 const auth=enabled?await authenticateApiRequest(request,cookies):{state:'unavailable' as const};
 return returnIntakeResponse(request,auth,enabled,async(args,write)=>{
  if(auth.state!=='authenticated')return {data:null,error:true};
  return write&&'p_item_id' in args?callProposedCommerceRpc(auth.supabase,'vetit_request_item_return',args):callProposedCommerceRpc(auth.supabase,'vetit_buyer_return_intakes',{p_order_id:args.p_order_id});
 });
};
export const GET=handle;
export const POST=handle;
