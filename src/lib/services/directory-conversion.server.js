import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {normalizeDirectoryConversionQuery,projectDirectoryConversionSummary} from './directory-conversion.js';
export const directoryConversionEnabled=(url,flag)=>url===TEST_SUPABASE_ORIGIN&&flag==='true';
const admin=a=>a?.state==='authenticated'&&a.user?.app_metadata?.vetit_admin===true&&typeof a.user.id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(a.user.id);
export async function loadDirectoryConversion({enabled,request,authenticate,invoke}){
 if(!enabled)return{state:'unavailable',status:404};
 // Private administrator browser only; no public or native analytics API.
 if(request.method!=='GET'||request.headers.has('authorization'))return{state:'restricted',status:403};
 let scope;try{scope=normalizeDirectoryConversionQuery(new URL(request.url).searchParams);}catch{return{state:'invalid_request',status:400};}
 let auth;try{auth=await authenticate();}catch{return{state:'unavailable',status:503};}
 if(auth?.state==='unauthenticated')return{state:'unauthenticated',status:401};
 if(auth?.state!=='authenticated')return{state:'unavailable',status:503};
 if(!admin(auth))return{state:'restricted',status:403};
 try{
  const result=await invoke(auth,{p_expected_actor:auth.user.id,p_state:scope.region,p_city:scope.city});
  if(result.error)return{state:'unavailable',status:503};
  if(result.data?.state==='restricted')return{state:'restricted',status:403};
  const summary=projectDirectoryConversionSummary(result.data,scope);
  return{state:'available',status:200,summary};
 }catch{return{state:'unavailable',status:503};}
}
