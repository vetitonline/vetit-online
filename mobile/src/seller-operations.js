import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {normalizeSellerOperations} from '../../src/lib/seller/operations-contract.js';
import {nextFulfilmentStatus,requestForwardFulfilment} from '../../src/lib/seller/fulfilment-actions.js';

export async function requestSellerOperations({baseUrl,accessToken,signal,fetchImpl=fetch}) {
 if (typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)) throw Error('Invalid session');
 const response=await fetchImpl(new URL('/api/seller/operations',baseUrl).toString(),{
  method:'GET',headers:{accept:'application/json',authorization:'Bearer '+accessToken},credentials:'omit',redirect:'error',cache:'no-store',signal,
 });
 if(!response.ok||response.redirected) throw Error('Operations unavailable');
 return normalizeSellerOperations(await response.json());
}
export function createNativeSellerOperations({session,apiBaseUrl,testApiOrigin,render,read=requestSellerOperations,write=requestForwardFulfilment}) {
 let owner=session.snapshot()?.userId??null, epoch=0, disposed=false, controller, latest=null, busy=false;
 const invalidate=()=>{epoch++;controller?.abort();controller=undefined;latest=null;busy=false;};
 const clear=()=>{if(!disposed){invalidate();render({phase:'signin'});}};
 const unsubscribe=session.subscribe(identity=>{
  const next=identity?.userId??null;
  if(next!==owner){owner=next;clear();}
 });
 async function load(){
  if(disposed||busy)return;
  invalidate();const generation=epoch;const initial=owner;
  if(!initial){render({phase:'signin'});return;}
  const current=new AbortController();controller=current;render({phase:'loading'});
  const valid=()=>!disposed&&epoch===generation&&owner===initial&&!current.signal.aborted;
  let timer;
  try{
   const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
   const auth=await session.getSession();
   if(!valid())return;
   if(auth.userId!==initial){clear();return;}
   const value=await Promise.race([
    read({baseUrl,accessToken:auth.accessToken,signal:current.signal}),
    new Promise((_,reject)=>{timer=setTimeout(()=>{current.abort();reject(Error('Timeout'));},5000);}),
   ]);
   if(!valid())return;
   const verified=await session.getSession();
   if(!valid())return;
   if(verified.userId!==initial){clear();return;}
   latest=normalizeSellerOperations(value);
   render({phase:'ready',data:latest});
  }catch{if(!disposed&&epoch===generation)render({phase:'error'});}
  finally{clearTimeout(timer);if(controller===current)controller=undefined;}
 }
 async function advance({fulfilmentId,expectedStatus,carrier,trackingReference}){
  if(disposed||busy||!owner||!latest?.forwardActions||latest.fulfilments.state!=='available')return;
  const row=latest.fulfilments.rows.find(item=>item.id===fulfilmentId&&item.status===expectedStatus);
  const nextStatus=nextFulfilmentStatus(expectedStatus);
  if(!row||!nextStatus)return;
  invalidate();busy=true;
  const generation=epoch,initial=owner,current=new AbortController();controller=current;
  const valid=()=>!disposed&&epoch===generation&&owner===initial&&!current.signal.aborted;
  render({phase:'updating'});
  let timer;
  try{
   const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
   const auth=await session.getSession();
   if(!valid())return;
   if(auth.userId!==initial){clear();return;}
   await Promise.race([
    write({fulfilmentId,expectedActorId:initial,expectedStatus,nextStatus,carrier,trackingReference,confirmed:true},{baseUrl,accessToken:auth.accessToken,signal:current.signal}),
    new Promise((_,reject)=>{timer=setTimeout(()=>{current.abort();reject(Error('Timeout'));},8000);}),
   ]);
   if(!valid())return;
   const verified=await session.getSession();
   if(!valid())return;
   if(verified.userId!==initial){clear();return;}
   busy=false;
   await load();
  }catch{
   if(!disposed&&epoch===generation)render({phase:'uncertain'});
  }finally{
   clearTimeout(timer);
   if(epoch===generation){busy=false;if(controller===current)controller=undefined;}
  }
 }
 return {load,advance,clear,dispose(){disposed=true;invalidate();unsubscribe();}};
}
