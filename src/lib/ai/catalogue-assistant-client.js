// Shared web/iOS/Android transport. A suggestion is preview data, not an action.
import {normalizeAssistantRequest,assistantCatalogueDestination,CatalogueAssistantError} from './catalogue-assistant.js';
import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
export async function requestCatalogueSuggestion(input,{taxonomy,baseUrl,testApiOrigin,accessToken,expectedUserId,signal,fetchImpl=fetch}={}){
 const normalized=normalizeAssistantRequest(input);
 let origin;
 try{
  if(accessToken!==undefined){
   if(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken))throw Error();
   origin=resolveMobileApiBase(baseUrl,testApiOrigin);
  }else{
   const url=new URL(baseUrl??globalThis.location?.origin);
   if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.pathname!=='/'||url.search||url.hash||
      globalThis.location?.origin&&url.origin!==globalThis.location.origin)throw Error();
   origin=url.origin;
  }
 }catch{throw new CatalogueAssistantError('Invalid assistant origin or identity.');}
 if(expectedUserId!==undefined&&(typeof expectedUserId!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(expectedUserId)))throw new CatalogueAssistantError('Invalid identity.');
 let response;
 try{response=await fetchImpl(new URL('/api/catalog/assistant',origin).toString(),{
  method:'POST',cache:'no-store',redirect:'error',credentials:accessToken?'omit':'same-origin',signal,
  headers:{'content-type':'application/json',accept:'application/json',...(expectedUserId?{'x-vetit-expected-user':expectedUserId}:{}),...(accessToken?{authorization:'Bearer '+accessToken}:{})},
  body:JSON.stringify({...normalized,consent:true}),
 });}catch{return {state:'unavailable',destination:null};}
 if(!response.ok)return {state:response.status===401?'signin':'unavailable',destination:null};
 try{
  const body=await response.json();
  if(body?.apiVersion!==1)throw Error();
  if(body.state==='unsupported'&&body.suggestion===null)return {state:'unsupported',destination:null};
  if(body.state!=='suggested')throw Error();
  const destination=assistantCatalogueDestination(body.suggestion,taxonomy,{baseUrl:origin});
  if(!destination)throw Error();
  return {state:'suggested',destination};
 }catch{return {state:'unavailable',destination:null};}
}
