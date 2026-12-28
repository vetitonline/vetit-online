import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {providerSetupCorrectionsEnabled} from '../../../lib/seller/provider-setup-corrections.js';
import {handleProviderSetupCorrection} from '../../../lib/seller/provider-setup-corrections.server.js';
export const prerender=false;
const handler:APIRoute=({request,cookies})=>handleProviderSetupCorrection(request,{
 enabled:providerSetupCorrectionsEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_PROVIDER_SETUP_CORRECTIONS),
 authenticate:()=>authenticateApiRequest(request,cookies),
 invoke:(auth,name,args)=>{
  const rpc=auth.supabase.rpc.bind(auth.supabase) as unknown as (name:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>;
  return rpc(name,args);
 }
});
export const GET=handler;
export const PATCH=handler;
