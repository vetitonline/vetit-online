// Shared web/native transport. The host verifies identity before and after the
// call and clears stale context on cart, address, account or lifecycle changes.
import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {validPolicyUuid as uuid} from './product-return-policy.js';
import {payablePrepareCommand,payablePrepareReceipt} from './payable-prepare.js';
const error=(status,state)=>Object.assign(Error('Payable checkout preparation unavailable'),{status,state});
export async function requestPreparedPayableContext(command,{enabled=false,baseUrl,testApiOrigin,expectedUserId,accessToken,signal,fetchImpl=fetch}={}){
 if(enabled!==true)throw error(503,'disabled');
 if(!uuid(expectedUserId)||accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))throw error(401,'signin');
 let origin,body;try{origin=resolveMobileApiBase(baseUrl,testApiOrigin);body=payablePrepareCommand(command);if(!accessToken&&globalThis.location?.origin&&globalThis.location.origin!==origin)throw Error();}catch{throw error(400,'unavailable');}
 let response;try{response=await fetchImpl(new URL('/api/checkout/payable-prepare',origin).href,{method:'POST',credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',signal,
  headers:{'content-type':'application/json',accept:'application/json','x-vetit-expected-user':expectedUserId,...(accessToken?{authorization:`Bearer ${accessToken}`}:{})},body:JSON.stringify(body)});}catch{throw error(0,'unavailable');}
 if(response.status===401)throw error(401,'signin');
 let result;try{result=await response.json();}catch{throw error(response.status,'unavailable');}
 if(response.status===409&&result?.apiVersion===1&&result.state==='new_checkout_required')throw error(409,result.state);
 if(!response.ok)throw error(response.status,'unavailable');
 try{const receipt=payablePrepareReceipt(result,body.holdAttempt);return {enabled:true,holdAttempt:receipt.holdAttempt,expectedUserId,contextRevision:receipt.contextRevision,baseUrl:origin,testApiOrigin:origin,expiresAtMs:receipt.expiresAtMs};}catch{throw error(503,'unavailable');}
}
/** One explicit preparation per current cart/hold/destination context.
 * The host must clear/dispose on context changes, logout or backgrounding.
 * No automatic retry, policy acceptance, payment or order creation. */
export function createPayablePreparation({enabled=false,baseUrl,testApiOrigin,expectedUserId,holdAttempt,selection,getIdentity,render,prepare=requestPreparedPayableContext,timeoutMs=15000}={}){
 if(!uuid(expectedUserId)||typeof getIdentity!=='function'||typeof render!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000)throw error(400,'unavailable');
 const input=payablePrepareCommand({action:'prepare',holdAttempt,selection});
 const origin=enabled===true?resolveMobileApiBase(baseUrl,testApiOrigin):null;
 let epoch=0,active=null,disposed=false,expiryTimer;
 function publish(phase,context=null){clearTimeout(expiryTimer);render({phase,context});if(context){const version=epoch;expiryTimer=setTimeout(()=>{if(!disposed&&epoch===version)clear('expired');},Math.min(2147483647,Math.max(0,context.expiresAtMs-Date.now())));}}
 function clear(phase='idle'){if(disposed)return;epoch++;active?.abort();active=null;publish(phase);}
 async function run(){
  if(disposed||active)return;if(enabled!==true){publish('disabled');return;}
  const version=++epoch,c=new AbortController();active=c;let timer;
  const guard=()=>{if(disposed||epoch!==version||c.signal.aborted)throw error(0,'unavailable');};
  const identity=async()=>{const value=await getIdentity(c.signal);guard();if(value?.userId!==expectedUserId)throw error(401,'signin');return value;};
  publish('preparing');
  try{const context=await Promise.race([(async()=>{const auth=await identity();const result=await prepare(input,{enabled:true,baseUrl:origin,testApiOrigin:origin,expectedUserId,accessToken:auth.accessToken,signal:c.signal});guard();await identity();guard();
   if(result?.enabled!==true||result.expectedUserId!==expectedUserId||result.holdAttempt!==holdAttempt||result.baseUrl!==origin||result.testApiOrigin!==origin||typeof result.contextRevision!=='string'||!/^[a-f0-9]{64}$/.test(result.contextRevision)||!Number.isSafeInteger(result.expiresAtMs)||result.expiresAtMs<=Date.now())throw error(503,'unavailable');
   return Object.freeze({enabled:true,baseUrl:origin,testApiOrigin:origin,expectedUserId,holdAttempt,contextRevision:result.contextRevision,expiresAtMs:result.expiresAtMs});})(),new Promise((_,reject)=>{timer=setTimeout(()=>{c.abort();reject(error(0,'unavailable'));},timeoutMs);})]);guard();publish('prepared',context);
  }catch(e){if(!disposed&&epoch===version)publish(e?.status===401?'signin':e?.state==='new_checkout_required'?'new_checkout_required':'unavailable');}
  finally{clearTimeout(timer);if(active===c)active=null;}
 }
 return Object.freeze({run,clear:()=>clear(),dispose(){if(disposed)return;disposed=true;epoch++;active?.abort();active=null;clearTimeout(expiryTimer);}});
}
