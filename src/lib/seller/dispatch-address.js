import {TEST_SUPABASE_ORIGIN,resolveMobileApiBase} from '../supabase/test-endpoints.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const text=(v,n)=>typeof v==='string'&&v.trim()!==''&&v.length<=n&&!/[\u0000-\u001f\u007f]/.test(v);
export const allowTestDispatchAddress=(url,flag)=>url===TEST_SUPABASE_ORIGIN&&flag==='true';
export const canRevealDispatchAddress=row=>['pending','packed'].includes(row?.status)&&row?.packing_list?.state==='available';
export function normalizeDispatchAddress(body,fulfilmentId){
 if(body?.state!=='available'||!uuid(fulfilmentId)||body.fulfilmentId!==fulfilmentId.toLowerCase())throw Error('Address unavailable');
 const a=body.address;
 if(!a||a.countryCode!=='IN'||typeof a.postalCode!=='string'||!/^\d{6}$/.test(a.postalCode)||
    !text(a.recipientName,120)||!text(a.addressLine1,200)||!text(a.city,120)||!text(a.stateRegion,120)||
    !(a.addressLine2===null||text(a.addressLine2,200))||!(a.locality===null||text(a.locality,120)))throw Error('Address unavailable');
 return {fulfilmentId:body.fulfilmentId,address:{recipientName:a.recipientName,addressLine1:a.addressLine1,addressLine2:a.addressLine2,
  locality:a.locality,city:a.city,stateRegion:a.stateRegion,postalCode:a.postalCode,countryCode:'IN'}};
}
export async function dispatchAddressResponse(request,auth,enabled,invoke){
 const json=(body,status)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Vary':'Authorization, Cookie','X-Content-Type-Options':'nosniff'}});
 if(auth.state==='unavailable')return json({state:'unavailable'},503);
 if(auth.state!=='authenticated'||request.headers.get('x-vetit-expected-user')!==auth.user.id)return json({state:'unauthorized'},401);
 if(!enabled)return json({state:'unavailable'},503);
 const params=new URL(request.url).searchParams,id=params.get('fulfilmentId');
 if(params.size!==1||!uuid(id))return json({state:'invalid_request'},400);
 try{
  const {data,error}=await invoke({p_fulfilment_id:id.toLowerCase()});
  if(error)return json({state:'unavailable'},503);
  if(data?.state==='not_found')return json({state:'not_found'},404);
  return json({apiVersion:1,state:'available',...normalizeDispatchAddress(data,id)},200);
 }catch{return json({state:'unavailable'},503);}
}
export async function requestDispatchAddress({baseUrl,expectedUserId,fulfilmentId,accessToken,signal,fetchImpl=fetch}){
 if(!uuid(expectedUserId)||!uuid(fulfilmentId)||(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken))))throw Error('Invalid request');
 const origin=new URL(baseUrl);
 if(!['http:','https:'].includes(origin.protocol)||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||/(^|\.)vetit\.online$/i.test(origin.hostname.replace(/\.+$/,'')))throw Error('Invalid Test API');
 resolveMobileApiBase(origin.origin,origin.origin);
 const url=new URL('/api/seller/dispatch-address',origin);url.searchParams.set('fulfilmentId',fulfilmentId.toLowerCase());
 const response=await fetchImpl(url.toString(),{method:'GET',headers:{accept:'application/json','x-vetit-expected-user':expectedUserId,...(accessToken?{authorization:'Bearer '+accessToken}:{})},
  credentials:accessToken?'omit':'same-origin',cache:'no-store',redirect:'error',signal});
 if(!response.ok||response.redirected)throw Error('Address unavailable');
 const body=await response.json();if(body.apiVersion!==1)throw Error('Address unavailable');
 return normalizeDispatchAddress(body,fulfilmentId);
}
// Private one-record ephemeral reveal. No auto-retries, caching or persistence.
// Clearing aborts a late response even if the transport ignores the abort.
export function createDispatchAddressReveal({load,render,timeoutMs=5000,visibleMs=60000}){
 let epoch=0,controller,timer,disposed=false;
 function reset(){epoch++;controller?.abort();controller=undefined;clearTimeout(timer);}
 function clear(){reset();if(!disposed)render({phase:'hidden'});}
 async function show(){
  if(disposed)return;reset();const current=epoch,aborter=new AbortController();controller=aborter;
  render({phase:'loading'});
  timer=setTimeout(()=>{if(epoch===current){reset();render({phase:'error'});}},timeoutMs);
  try{
   const value=await load(aborter.signal);
   if(disposed||epoch!==current||aborter.signal.aborted)return;
   clearTimeout(timer);render({phase:'ready',value});
   timer=setTimeout(clear,visibleMs);
  }catch{if(!disposed&&epoch===current){reset();render({phase:'error'});}}
 }
 return {show,clear,dispose(){disposed=true;reset();}};
}
export const dispatchAddressLines=a=>[a.recipientName,a.addressLine1,a.addressLine2,a.locality,[a.city,a.stateRegion,a.postalCode].join(', '),'India'].filter(Boolean);
