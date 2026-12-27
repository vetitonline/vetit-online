import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {directoryIntakeEnabled,handleDirectoryIntake} from '../../../lib/services/directory-intake.server.js';

export const prerender=false;
export const POST:APIRoute=({request,cookies})=>handleDirectoryIntake(request,{
 enabled:directoryIntakeEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_DIRECTORY_INTAKE),
 authenticate:()=>authenticateApiRequest(request,cookies),
 // The SQL proposal is intentionally not installed in generated hosted types.
 invoke:(auth,name,args)=>{
  const rpc=auth.supabase.rpc.bind(auth.supabase) as unknown as (name:string,args:object)=>PromiseLike<{data:unknown;error:unknown}>;
  return rpc(name,args);
 }
});
