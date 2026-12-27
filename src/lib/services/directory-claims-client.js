import {normalizeDirectoryClaimCommand,projectDirectoryClaimReceipt} from './directory-claims.js';
import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {parseBearerAccessToken} from '../supabase/auth-token.js';
const failure=(state,status)=>Object.assign(new Error('Directory claim request was not confirmed.'),{state,status});
/** Browser uses same-origin cookies; native owner uses explicit Test API + bearer. */
export async function requestDirectoryClaim({mode='owner',command,apiBaseUrl,testApiOrigin,accessToken,signal,fetchImpl=globalThis.fetch}){
 const input=normalizeDirectoryClaimCommand(mode,command);
 const native=apiBaseUrl!==undefined||testApiOrigin!==undefined||accessToken!==undefined;
 const path=mode==='admin'?'/api/admin/service-directory-claim':'/api/seller/directory-claim';
 let url=path,headers={'content-type':'application/json','accept':'application/json','x-vetit-expected-user':input.expectedActor};
 if(native){
  if(mode!=='owner'||typeof accessToken!=='string'||!parseBearerAccessToken('Bearer '+accessToken))throw failure('restricted',403);
  url=new URL(path,resolveMobileApiBase(apiBaseUrl,testApiOrigin)).href;
  headers.authorization='Bearer '+accessToken;
 }
 const init={method:'POST',headers,credentials:native?'omit':'same-origin',redirect:'error',cache:'no-store',signal,body:JSON.stringify(input)};
 let response,data;
 try{response=await fetchImpl(url,init);data=await response.json();}catch{throw failure('confirmation_required',503);}
 if(response.redirected||data?.apiVersion!==1)throw failure('confirmation_required',503);
 if(response.status!==200||data.state!=='available'){
  const allowed={400:'invalid_request',401:'unauthenticated',403:'restricted',404:'unavailable',409:'conflict',413:'invalid_request',415:'invalid_request'};
  throw Object.hasOwn(allowed,response.status)&&allowed[response.status]===data.state?failure(data.state,response.status):failure('confirmation_required',503);
 }
 try{return projectDirectoryClaimReceipt(data.item,input);}catch{throw failure('confirmation_required',503);}
}
