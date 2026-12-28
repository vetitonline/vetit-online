import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {directoryInterestEnabled,handleDirectoryInterest} from '../../../lib/services/directory-interest.server.js';
export const prerender=false;
export const POST:APIRoute=({request,cookies})=>handleDirectoryInterest(request,{
 enabled:directoryInterestEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_DIRECTORY_INTEREST),
 mode:'provider',
 authenticate:()=>authenticateApiRequest(request,cookies),
 invoke:(auth,name,args)=>{
  const rpc=auth.supabase.rpc.bind(auth.supabase) as unknown as (name:string,args:object)=>PromiseLike<{data:unknown;error:unknown}>;
  return rpc(name,args);
 }
});
