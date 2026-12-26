import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {reviewEnabled,reviewResponse} from '../../../lib/buyer/verified-reviews.js';
export const prerender=false;
const handle:APIRoute=async({request,cookies})=>{
 const enabled=reviewEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_VERIFIED_REVIEWS);
 const auth=enabled?await authenticateApiRequest(request,cookies):{state:'unavailable' as const};
 return reviewResponse(request,auth,enabled,async v=>{
  if(auth.state!=='authenticated')return {data:null,error:true};
  return 'action' in v?callProposedCommerceRpc(auth.supabase,'vetit_verified_review_command',{p_command:v}):callProposedCommerceRpc(auth.supabase,'vetit_verified_review_read',{p_query:v});
 });
};
export const GET=handle;
export const POST=handle;
