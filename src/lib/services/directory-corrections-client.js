import {normalizeDirectoryCorrectionCommand,projectDirectoryCorrectionReceipt,projectDirectoryCorrectionQueue} from './directory-corrections.js';
import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {parseBearerAccessToken} from '../supabase/auth-token.js';
const failure=(state,status)=>Object.assign(new Error('Directory correction request was not confirmed.'),{state,status});
export async function requestDirectoryCorrection({mode='reporter',command,apiBaseUrl,testApiOrigin,accessToken,signal,fetchImpl=globalThis.fetch}){
 const c=normalizeDirectoryCorrectionCommand(mode,command),write=c.action==='submit'||c.action==='resolve';
 const uncertain=()=>failure(write?'confirmation_required':'unavailable',503);
 const native=apiBaseUrl!==undefined||testApiOrigin!==undefined||accessToken!==undefined;
 const path=mode==='admin'?'/api/admin/service-directory-correction':'/api/services/directory-correction';
 let url=path;const headers={'content-type':'application/json',accept:'application/json','x-vetit-expected-user':c.expectedActor};
 if(native){
  if(mode!=='reporter'||typeof accessToken!=='string'||!parseBearerAccessToken('Bearer '+accessToken))throw failure('restricted',403);
  url=new URL(path,resolveMobileApiBase(apiBaseUrl,testApiOrigin)).href;headers.authorization='Bearer '+accessToken;
 }
 let response,data;
 try{response=await fetchImpl(url,{method:'POST',headers,credentials:native?'omit':'same-origin',redirect:'error',cache:'no-store',signal,body:JSON.stringify(c)});data=await response.json();}catch{throw uncertain();}
 if(response.redirected||data?.apiVersion!==1)throw uncertain();
 if(response.status!==200||data.state!=='available'){
  const allowed={400:['invalid_request'],401:['unauthenticated'],403:['restricted'],404:['unavailable'],409:['conflict','duplicate_pending','withdrawal_required'],413:['invalid_request'],415:['invalid_request'],429:['rate_limited']};
  throw allowed[response.status]?.includes(data.state)?failure(data.state,response.status):uncertain();
 }
 try{return c.action==='queue'?projectDirectoryCorrectionQueue({state:data.state,items:data.items,hasMore:data.hasMore},c):projectDirectoryCorrectionReceipt(data.item,c);}catch{throw uncertain();}
}
