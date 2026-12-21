import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {normalizeSellerOperations} from '../../src/lib/seller/operations-contract.js';

export async function requestSellerOperations({baseUrl,accessToken,signal,fetchImpl=fetch}) {
 if (typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)) throw Error('Invalid session');
 const response=await fetchImpl(new URL('/api/seller/operations',baseUrl).toString(),{
  method:'GET',headers:{accept:'application/json',authorization:'Bearer '+accessToken},credentials:'omit',redirect:'error',cache:'no-store',signal,
 });
 if(!response.ok||response.redirected) throw Error('Operations unavailable');
 return normalizeSellerOperations(await response.json());
}
export function createNativeSellerOperations({session,apiBaseUrl,testApiOrigin,render,read=requestSellerOperations}) {
 let owner=session.snapshot()?.userId??null, epoch=0, disposed=false, controller;
 const invalidate=()=>{epoch++;controller?.abort();controller=undefined;};
 const clear=()=>{if(!disposed){invalidate();render({phase:'signin'});}};
 const unsubscribe=session.subscribe(identity=>{
  const next=identity?.userId??null;
  if(next!==owner){owner=next;clear();}
 });
 async function load(){
  if(disposed)return;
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
   const latest=await session.getSession();
   if(!valid())return;
   if(latest.userId!==initial){clear();return;}
   render({phase:'ready',data:normalizeSellerOperations(value)});
  }catch{if(!disposed&&epoch===generation)render({phase:'error'});}
  finally{clearTimeout(timer);if(controller===current)controller=undefined;}
 }
 return {load,clear,dispose(){disposed=true;invalidate();unsubscribe();}};
}
