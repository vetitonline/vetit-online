import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {directoryClaimsEnabled,handleDirectoryClaim} from '../../../lib/services/directory-claims.server.js';
export const prerender=false;
export const POST:APIRoute=({request,cookies})=>handleDirectoryClaim(request,{
 enabled:directoryClaimsEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_DIRECTORY_CLAIMS),
 mode:'owner',
 authenticate:()=>authenticateApiRequest(request,cookies),
 // The disposable proposal is not part of generated hosted types.
 invoke:(auth,name,args)=>{
  const rpc=auth.supabase.rpc.bind(auth.supabase) as unknown as (name:string,args:object)=>PromiseLike<{data:unknown;error:unknown}>;
  return rpc(name,args);
 }
});
