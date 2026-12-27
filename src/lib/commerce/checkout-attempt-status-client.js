// Web and native callers supply a fresh verified identity before and after read.
// No polling, payment mutation, retry instruction or cache.
import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {validPolicyUuid as uuid} from './product-return-policy.js';
import {checkoutAttemptCommand,checkoutAttemptReceipt} from './checkout-attempt-status.js';
const fail=()=>Error('Checkout confirmation unavailable');
export async function readCheckoutAttemptStatus(holdAttempt,{enabled=false,baseUrl,testApiOrigin,expectedUserId,getIdentity,signal,fetchImpl=fetch,timeoutMs=10000}={}){
 if(enabled!==true||!uuid(expectedUserId)||typeof getIdentity!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)throw fail();
 const origin=resolveMobileApiBase(baseUrl,testApiOrigin),command=checkoutAttemptCommand({action:'status',holdAttempt});
 const c=new AbortController();let timer;
 const abort=()=>c.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 const guard=()=>{if(c.signal.aborted)throw fail();};
 const identity=async()=>{guard();const v=await getIdentity(c.signal);guard();if(v?.userId!==expectedUserId)throw fail();return v;};
 try{return await Promise.race([(async()=>{
  const auth=await identity(),token=auth.accessToken;
  if(token!==undefined&&(typeof token!=='string'||!token||token.length>8192||/\s/.test(token)))throw fail();
  if(!token&&globalThis.location?.origin&&globalThis.location.origin!==origin)throw fail();
  const response=await fetchImpl(new URL('/api/checkout/attempt-status',origin).href,{method:'POST',credentials:token?'omit':'same-origin',redirect:'error',cache:'no-store',signal:c.signal,headers:{'content-type':'application/json',accept:'application/json','x-vetit-expected-user':expectedUserId,...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(command)});
  guard();if(!response.ok)throw fail();const view=checkoutAttemptReceipt(await response.json(),holdAttempt);await identity();guard();return view;
 })(),new Promise((_,reject)=>{timer=setTimeout(()=>{c.abort();reject(fail());},timeoutMs);c.signal.addEventListener('abort',()=>reject(fail()),{once:true});if(c.signal.aborted)reject(fail());})]);}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);c.abort();}
}
