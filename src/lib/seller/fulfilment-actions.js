import {normalizeFulfilmentTransitionInput,BuyerInputError} from '../buyer/validation.js';
import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';

const forward = new Map([['pending','packed'],['packed','shipped'],['shipped','delivered']]);
const uuid = value => typeof value==='string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export function nextFulfilmentStatus(status){return forward.get(status)??null;}
export function allowTestFulfilmentActions(databaseUrl,flag){return databaseUrl===TEST_SUPABASE_ORIGIN&&flag==='true';}
export function normalizeForwardFulfilment(input){
 const command=normalizeFulfilmentTransitionInput(input);
 if(!uuid(input.expectedActorId)||input.confirmed!==true||nextFulfilmentStatus(input.expectedStatus)!==command.nextStatus
   ||(command.nextStatus!=='shipped'&&(command.carrier!==null||command.trackingReference!==null))) {
  throw new BuyerInputError('invalid_fulfilment','Review and confirm the next shipment status.');
 }
 return {...command,expectedActorId:input.expectedActorId.toLowerCase(),expectedStatus:input.expectedStatus,confirmed:true};
}
export async function executeForwardFulfilment({input,actorId,enabled,invoke}){
 if(!enabled)return {status:503,body:{state:'unavailable'}};
 let command;
 try{command=normalizeForwardFulfilment(input);}catch{return {status:400,body:{state:'invalid_request'}};}
 if(command.expectedActorId!==actorId.toLowerCase())return {status:409,body:{state:'conflict'}};
 try{
  // The existing RPC serializes each fulfilment row and permits only the next
  // forward transition (or an immutable same-state acknowledgement).
  const {data,error}=await invoke({p_fulfilment_id:command.fulfilmentId,p_next_status:command.nextStatus,p_carrier:command.carrier,p_tracking_reference:command.trackingReference});
  if(error)return {status:['42501','P0002'].includes(error.code)?403:['40001','40P01','22023','23514'].includes(error.code)?409:503,body:{state:'not_confirmed'}};
  if(typeof data!=='string'||data.toLowerCase()!==command.fulfilmentId.toLowerCase())return {status:503,body:{state:'not_confirmed'}};
  return {status:200,body:{apiVersion:1,state:'updated',fulfilmentId:data}};
 }catch{return {status:503,body:{state:'not_confirmed'}};}
}
export async function requestForwardFulfilment(input,{baseUrl,accessToken,signal,fetchImpl=fetch}){
 const command=normalizeForwardFulfilment(input);
 const origin=new URL(baseUrl);
 if(!['http:','https:'].includes(origin.protocol)||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||/(^|\.)vetit\.online$/i.test(origin.hostname.replace(/\.+$/,'')))throw Error('Invalid Test origin');
 if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))throw Error('Invalid session');
 const response=await fetchImpl(new URL('/api/seller/fulfilments',origin).toString(),{
  method:'POST',headers:{accept:'application/json','content-type':'application/json',...(accessToken?{authorization:'Bearer '+accessToken}:{})},
  credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',body:JSON.stringify(command),signal,
 });
 if(!response.ok||response.redirected)throw Error('Fulfilment update not confirmed');
 const body=await response.json();
 if(body?.apiVersion!==1||body.state!=='updated'||typeof body.fulfilmentId!=='string'||body.fulfilmentId.toLowerCase()!==command.fulfilmentId.toLowerCase())throw Error('Fulfilment update not confirmed');
 return {fulfilmentId:body.fulfilmentId};
}
