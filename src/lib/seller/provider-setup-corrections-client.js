import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {parseBearerAccessToken} from '../supabase/auth-token.js';
import {isSellerUuid} from './validation.js';
import {providerSetupCorrectionQuery,normalizeProviderSetupCorrection,projectProviderSetupCorrection} from './provider-setup-corrections.js';
const fail=(state,status)=>Object.assign(Error('Provider correction could not be confirmed.'),{state,status});
export async function requestProviderSetupCorrection({target,command,expectedUserId,apiBaseUrl,testApiOrigin,accessToken,signal,fetchImpl=globalThis.fetch}){
 const writing=command!==undefined;
 if(!isSellerUuid(expectedUserId)|| (writing&&target!==undefined)||(!writing&&!target))throw fail('invalid_request',400);
 const c=writing?normalizeProviderSetupCorrection(command):providerSetupCorrectionQuery(new URLSearchParams(target));
 const path='/api/seller/provider-setup-correction'+(writing?'':'?'+new URLSearchParams(c));
 const native=apiBaseUrl!==undefined||testApiOrigin!==undefined||accessToken!==undefined;
 const headers={accept:'application/json','x-vetit-expected-user':expectedUserId.toLowerCase()};
 let url=path;
 if(native){
  if(typeof accessToken!=='string'||!parseBearerAccessToken('Bearer '+accessToken))throw fail('unauthenticated',401);
  url=new URL(path,resolveMobileApiBase(apiBaseUrl,testApiOrigin)).href;headers.authorization='Bearer '+accessToken;
 }
 if(writing)headers['content-type']='application/json';
 const uncertain=()=>fail(writing?'confirmation_required':'unavailable',503);
 let response,body;
 try{response=await fetchImpl(url,{method:writing?'PATCH':'GET',headers,credentials:native?'omit':'same-origin',redirect:'error',cache:'no-store',signal,...(writing?{body:JSON.stringify(c)}:{})});body=await response.json();}
 catch{throw uncertain();}
 if(response.redirected||body?.apiVersion!==1)throw uncertain();
 if(response.status!==200||body.state!=='available'){
  const known={400:'invalid_request',401:'unauthenticated',403:'restricted',404:'unavailable',409:'conflict',413:'invalid_request',415:'invalid_request',422:'invalid_request'};
  throw known[response.status]===body.state?fail(body.state,response.status):uncertain();
 }
 try{
  if(Object.keys(body).sort().join(',')!=='apiVersion,item,state')throw Error();
  const item=projectProviderSetupCorrection(body.item,c,writing?['updated','unchanged']:['preview']);
  if(writing&&((item.outcome==='unchanged')!==(item.revision===c.expectedRevision)||JSON.stringify(item.details)!==JSON.stringify(c.details)))throw Error();
  return item;
 }catch{throw uncertain();}
}
