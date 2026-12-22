import {readBoundedBody,RequestTooLargeError} from '../api/read-bounded-body.ts';
import {normalizeAssistantRequest,CatalogueAssistantError} from './catalogue-assistant.js';
import {createCatalogueAssistant} from './catalogue-assistant.server.js';
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const reply=(state,status=200,suggestion=null)=>new Response(JSON.stringify({apiVersion:1,state,suggestion}),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff','vary':'Cookie, Authorization, Origin'}});
/** No provider, quota backend or paid request is enabled by default. */
export function createCatalogueAssistantHttpHandler({enabled=false,authenticate,readTaxonomy,authorizeUse,provider,timeoutMs=5000}={}){
 return async({request,cookies})=>{
  if(request.method!=='POST')return reply('invalid_request',405);
  if(enabled!==true||typeof authenticate!=='function'||typeof readTaxonomy!=='function'||typeof authorizeUse!=='function'||typeof provider?.suggest!=='function')return reply('unavailable',503);
  try{
   const origin=request.headers.get('origin'),bearer=request.headers.get('authorization');
   if(origin!==null&&origin!==new URL(request.url).origin||bearer===null&&origin===null)return reply('unauthorized',403);
   if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply('invalid_request',415);
   const auth=await authenticate(request,cookies);
   if(auth?.state!=='authenticated')return reply(auth?.state==='unavailable'?'unavailable':'unauthorized',auth?.state==='unavailable'?503:401);
   if(typeof auth.user?.id!=='string'||!UUID.test(auth.user.id))return reply('unauthorized',401);
   const expected=request.headers.get('x-vetit-expected-user');
   if(expected!==null&&expected!==auth.user.id)return reply('unauthorized',401);
   let input;
   try{input=JSON.parse(await readBoundedBody(request,2048));normalizeAssistantRequest(input);}
   catch(error){return reply('invalid_request',error instanceof RequestTooLargeError?413:400);}
   if(request.signal.aborted)return reply('unavailable',503);
   const taxonomy=await readTaxonomy(request,cookies);
   if(request.signal.aborted)return reply('unavailable',503);
   const assist=createCatalogueAssistant({enabled:true,timeoutMs,provider:{suggest:(input,{signal})=>{
    if(request.signal.aborted||signal.aborted)throw Error('Cancelled');
    return provider.suggest(input,{signal:AbortSignal.any([signal,request.signal])});
   }},authorizeUse:async({signal})=>{
    if(request.signal.aborted||signal.aborted)return false;
    const allowed=await authorizeUse({userId:auth.user.id,signal:AbortSignal.any([signal,request.signal])});
    return allowed===true&&!request.signal.aborted&&!signal.aborted;
   }});
   const result=await assist(input,taxonomy);
   if(request.signal.aborted)return reply('unavailable',503);
   return reply(result.state,result.state==='unavailable'?503:200,result.suggestion);
  }catch{return reply('unavailable',503);}
 };
}
