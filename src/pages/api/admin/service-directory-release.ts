import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {directoryReleaseEnabled,handleDirectoryRelease} from '../../../lib/services/directory-release.server.js';
export const prerender=false;
export const POST:APIRoute=({request,cookies})=>handleDirectoryRelease(request,{
 enabled:directoryReleaseEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_DIRECTORY_RELEASE),
 authenticate:()=>authenticateApiRequest(request,cookies),
 invoke:(auth,name,args)=>{
  const rpc=auth.supabase.rpc.bind(auth.supabase) as unknown as (name:string,args:object)=>PromiseLike<{data:unknown;error:unknown}>;
  return rpc(name,args);
 }
});
