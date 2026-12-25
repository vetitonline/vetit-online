import type { APIRoute } from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {allowTestDispatchAddress,dispatchAddressResponse} from '../../../lib/seller/dispatch-address.js';
export const prerender=false;
export const GET:APIRoute=async({request,cookies})=>{
 const auth=await authenticateApiRequest(request,cookies);
 return dispatchAddressResponse(request,auth,allowTestDispatchAddress(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_DISPATCH_ADDRESS),
  args=>auth.state==='authenticated'?callProposedCommerceRpc(auth.supabase,'vetit_seller_dispatch_address',args):Promise.resolve({data:null,error:true}));
};
