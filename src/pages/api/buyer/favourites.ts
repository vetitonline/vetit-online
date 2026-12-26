import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {favouritesEnabled,favouriteResponse} from '../../../lib/buyer/favourites.js';
export const prerender=false;
const handle:APIRoute=async({request,cookies})=>{
 const enabled=favouritesEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_FAVOURITES);
 const auth=enabled?await authenticateApiRequest(request,cookies):{state:'unavailable' as const};
 return favouriteResponse(request,auth,enabled,async(v)=>{
  if(auth.state!=='authenticated')return {data:null,error:true};
  return 'saved' in v?callProposedCommerceRpc(auth.supabase,'vetit_set_favourite',{p_command:v}):callProposedCommerceRpc(auth.supabase,'vetit_my_favourites',{p_query:v});
 });
};
export const GET=handle;
export const POST=handle;
