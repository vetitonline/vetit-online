import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {animalProfilesEnabled,animalProfilesResponse} from '../../../lib/buyer/animal-profiles.js';
export const prerender=false;
const handle:APIRoute=async({request,cookies})=>{
 const enabled=animalProfilesEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_ANIMAL_PROFILES);
 const auth=enabled?await authenticateApiRequest(request,cookies):{state:'unavailable' as const};
 return animalProfilesResponse(request,auth,enabled,async c=>{
  if(auth.state!=='authenticated')return {data:null,error:true};
  return c?callProposedCommerceRpc(auth.supabase,'vetit_animal_profile_command',{p_command:c}):callProposedCommerceRpc(auth.supabase,'vetit_my_animal_profiles',{});
 });
};
export const GET=handle;
export const POST=handle;
