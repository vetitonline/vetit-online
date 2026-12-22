import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {normalizeSellerOperations} from '../../src/lib/seller/operations-contract.js';
import {nextFulfilmentStatus,normalizeForwardFulfilment,requestForwardFulfilment} from '../../src/lib/seller/fulfilment-actions.js';

export async function requestSellerOperations({baseUrl,accessToken,expectedUserId,signal,fetchImpl=fetch}) {
 if (typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)) throw Error('Invalid session');
 if(typeof expectedUserId!=='string'||! /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(expectedUserId))throw Error('Invalid expected account');
 const response=await fetchImpl(new URL('/api/seller/operations',baseUrl).toString(),{
  method:'GET',headers:{accept:'application/json',authorization:'Bearer '+accessToken,'x-vetit-expected-user':expectedUserId},credentials:'omit',redirect:'error',cache:'no-store',signal,
 });
 if(!response.ok||response.redirected) throw Object.assign(Error('Operations unavailable'),{status:response.status});
 return normalizeSellerOperations(await response.json());
}
export function createNativeSellerOperations({session,apiBaseUrl,testApiOrigin,render,read=requestSellerOperations,write=requestForwardFulfilment,readTimeoutMs=5000,writeTimeoutMs=8000}) {
 let owner=session.snapshot()?.userId??null, epoch=0, disposed=false, controller, latest=null, busy=false;
 const invalidate=()=>{epoch++;controller?.abort();controller=undefined;latest=null;busy=false;};
 const clear=()=>{if(!disposed){invalidate();render({phase:'signin'});}};
 const unsubscribe=session.subscribe(identity=>{
  const next=identity?.userId??null;
  if(next!==owner){owner=next;clear();}
 });
 // A deadline covers Auth, HTTP and the post-read identity verification.
 // The task also checks its epoch after every await, so a transport ignoring
 // abort cannot publish private data or dispatch a late mutation.
 async function bounded(task,current,delay){
  let timer;
  try{return await Promise.race([task(),new Promise((_,reject)=>{
   timer=setTimeout(()=>{current.abort();reject(Error('Timeout'));},delay);
  })]);}finally{clearTimeout(timer);}
 }
 async function readVerified(initial,current,valid){
  const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
  const auth=await session.getSession();
  if(!valid())throw Error('Session changed');
  if(auth.userId!==initial){clear();throw Error('Session changed');}
  const value=await read({baseUrl,accessToken:auth.accessToken,expectedUserId:initial,signal:current.signal});
  if(!valid())throw Error('Session changed');
  const verified=await session.getSession();
  if(!valid())throw Error('Session changed');
  if(verified.userId!==initial){clear();throw Error('Session changed');}
  return normalizeSellerOperations(value);
 }
 async function load(){
  if(disposed||busy)return;
  invalidate();const generation=epoch;const initial=owner;
  if(!initial){render({phase:'signin'});return;}
  const current=new AbortController();controller=current;render({phase:'loading'});
  const valid=()=>!disposed&&epoch===generation&&owner===initial&&!current.signal.aborted;
  try{
   const value=await bounded(()=>readVerified(initial,current,valid),current,readTimeoutMs);
   if(!valid())return;
   latest=value;
   render({phase:'ready',data:latest});
  }catch(error){if(!disposed&&epoch===generation)render({phase:error?.status===401?'signin':'error'});}
  finally{if(controller===current)controller=undefined;}
 }
 async function advance({fulfilmentId,expectedStatus,carrier,trackingReference}){
  if(disposed||busy||!owner||!latest?.forwardActions||latest.fulfilments.state!=='available')return;
  const row=latest.fulfilments.rows.find(item=>item.id===fulfilmentId&&item.status===expectedStatus);
  const nextStatus=nextFulfilmentStatus(expectedStatus);
  if(!row||!nextStatus)return;
  let command;
  try{command=normalizeForwardFulfilment({fulfilmentId,expectedActorId:owner,expectedStatus,nextStatus,carrier,trackingReference,confirmed:true});}
  catch{return;}
  invalidate();busy=true;
  const generation=epoch,initial=owner,current=new AbortController();controller=current;
  const valid=()=>!disposed&&epoch===generation&&owner===initial&&!current.signal.aborted;
  render({phase:'updating'});
  try{
   await bounded(async()=>{
    const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
    const auth=await session.getSession();
    if(!valid())throw Error('Session changed');
    if(auth.userId!==initial){clear();throw Error('Session changed');}
    await write(command,{baseUrl,accessToken:auth.accessToken,signal:current.signal});
   },current,writeTimeoutMs);
   if(!valid())return;
   const value=await bounded(()=>readVerified(initial,current,valid),current,readTimeoutMs);
   if(!valid())return;
   const confirmed=value.fulfilments.state==='available'&&value.fulfilments.rows.find(item=>
    item.id===row.id&&item.business_id===row.business_id&&item.order_id===row.order_id&&item.status===nextStatus&&
    (nextStatus!=='shipped'||item.carrier===command.carrier&&item.tracking_reference===command.trackingReference));
   // Receipt alone is not a confirmed seller-facing outcome. A stale, omitted,
   // restricted or different shipment must be checked by explicit refresh.
   if(!confirmed)throw Error('Shipment not verified');
   latest=value;
   render({phase:'ready',data:latest});
  }catch{
   if(!disposed&&epoch===generation)render({phase:'uncertain'});
  }finally{
   if(epoch===generation){busy=false;if(controller===current)controller=undefined;}
  }
 }
 return {load,advance,clear,dispose(){disposed=true;invalidate();unsubscribe();}};
}
