// Private owner-pinned read workspace. No return, refund or payment mutations.
import {normalizeReturnHistory,requestReturnHistory,returnHistoryNext} from '../../src/lib/buyer/return-history.js';
import {orderId} from '../../src/lib/buyer/order-contract.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
const initial=()=>({p_before_at:null,p_before_id:null});
export function createNativeReturnHistory({session,owner,apiBaseUrl,testApiOrigin,isCurrent,render,read=requestReturnHistory,timeoutMs=10000}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin),actor=orderId(owner);
 let disposed=false,pending=null,state={phase:'idle'};
 const current=()=>!disposed&&isCurrent()&&session.snapshot()?.userId===actor;
 const publish=next=>{state=next;render(next);};
 async function load(cursor){
  if(!current()||pending)return;
  const op=new AbortController();pending=op;publish({phase:'loading'});
  const still=()=>current()&&pending===op&&!op.signal.aborted;
  const verify=async()=>{
   const auth=await session.getSession();if(!still()||auth.userId!==actor||typeof auth.accessToken!=='string'||!auth.accessToken)throw Error('Session changed');
   return auth;
  };
  let timer,cancel;
  try{
   const cancellation=new Promise((_,reject)=>{cancel=()=>reject(Error('History cancelled or timed out'));op.signal.addEventListener('abort',cancel,{once:true});});
   timer=setTimeout(()=>op.abort(),Number.isFinite(timeoutMs)?Math.max(1,Math.min(timeoutMs,10000)):10000);
   const operation=(async()=>{
    const auth=await verify();
    const raw=await read({baseUrl:base,testApiOrigin:base,expectedUserId:actor,cursor,accessToken:auth.accessToken,signal:op.signal});
    if(!still())throw Error('History cancelled');
    const page=normalizeReturnHistory(raw,actor,cursor);
    await verify();return page;
   })();
   const page=await Promise.race([operation,cancellation]);
   if(still())publish({phase:'ready',page});
  }catch{if(current()&&pending===op)publish({phase:'unavailable'});}
  finally{clearTimeout(timer);if(cancel)op.signal.removeEventListener('abort',cancel);if(pending===op)pending=null;}
 }
 const cancel=()=>{const op=pending;pending=null;op?.abort();};
 return {
  newest:()=>load(initial()),
  older:page=>{if(state.phase!=='ready'||state.page!==page||!current())return;const cursor=returnHistoryNext(page);if(cursor)return load(cursor);},
  orderFor:(requestId,page)=>{
   if(!current()||state.phase!=='ready'||state.page!==page)return null;
   return page.rows.find(r=>r.requestId===requestId)?.orderId??null;
  },
  clear(){if(disposed)return;cancel();publish({phase:'idle'});},
  dispose(){disposed=true;cancel();state={phase:'idle'};}
 };
}
