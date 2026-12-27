// Shared, deliberately unmounted Test consent transport and account-bound controller.
// No payment/order creation, live endpoint, stored consent or automatic retry.
import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {validPolicyUuid as uuid} from './product-return-policy.js';
import {payablePolicyCommand,payablePolicyReview} from './payable-policy-consent.js';
const error=(status,state)=>Object.assign(Error('Payable policy review unavailable'),{status,state});
const conflict=v=>['review_changed','new_checkout_required'].includes(v);
const proof=v=>JSON.stringify({...v,state:undefined,acceptedAtMs:undefined});
export async function requestPayablePolicy(command,{enabled=false,baseUrl,testApiOrigin,expectedUserId,accessToken,signal,fetchImpl=fetch}={}){
 if(enabled!==true)throw error(503,'disabled');
 if(!uuid(expectedUserId)||accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))throw error(401,'signin');
 let origin,body;try{origin=resolveMobileApiBase(baseUrl,testApiOrigin);body=payablePolicyCommand(command);if(!accessToken&&globalThis.location?.origin&&globalThis.location.origin!==origin)throw Error();}catch{throw error(400,'unavailable');}
 let response;try{response=await fetchImpl(new URL('/api/checkout/payable-policy',origin).href,{method:'POST',credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',signal,
  headers:{'content-type':'application/json',accept:'application/json','x-vetit-expected-user':expectedUserId,...(accessToken?{authorization:`Bearer ${accessToken}`}:{})},body:JSON.stringify(body)});}catch{throw error(0,'unavailable');}
 if(response.status===401)throw error(401,'signin');
 let result;try{result=await response.json();}catch{throw error(response.status,'unavailable');}
 if(result?.apiVersion!==1)throw error(503,'unavailable');
 if(response.status===409&&conflict(result.state))throw error(409,result.state);
 if(!response.ok)throw error(response.status,'unavailable');
 try{const v=payablePolicyReview(result,body.holdAttempt);
  if(body.action==='accept'&&(v.state!=='already_accepted'||v.checkoutDigest!==body.checkoutDigest||v.manifestDigest!==body.manifestDigest))throw Error();
  return v;
 }catch{throw error(503,'unavailable');}
}
/** Caller must dispose/clear on account, hold, cart or destination changes and backgrounding. */
export function createPayablePolicyConsent({enabled=false,holdAttempt,expectedUserId,baseUrl,testApiOrigin,getIdentity,render,read=requestPayablePolicy,timeoutMs=10000,expectedManifestDigest,expectedExpiresAtMs}={}){
 if(!uuid(holdAttempt)||!uuid(expectedUserId)||typeof getIdentity!=='function'||typeof render!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000)throw Error('Invalid payable review context');
 const prepared=expectedManifestDigest!==undefined||expectedExpiresAtMs!==undefined;
 if(prepared&&(!/^[a-f0-9]{64}$/.test(expectedManifestDigest??'')||!Number.isSafeInteger(expectedExpiresAtMs)||expectedExpiresAtMs<=0))throw Error('Invalid prepared checkout proof');
 if(enabled)resolveMobileApiBase(baseUrl,testApiOrigin);
 let view=null,phase='idle',epoch=0,active=null,expiryTimer,disposed=false;
 function publish(next,nextView=null){clearTimeout(expiryTimer);phase=next;view=nextView?Object.freeze({...nextView,lines:Object.freeze(nextView.lines.map(l=>Object.freeze({...l})))}):null;
  render({phase,review:view,canAccept:phase==='review_required'&&view!==null});
  if(view){const current=epoch;expiryTimer=setTimeout(()=>{if(!disposed&&epoch===current)clear('expired');},Math.min(2147483647,Math.max(0,view.expiresAtMs-Date.now())));}
 }
 function clear(next='idle'){if(disposed)return;epoch++;active?.abort();active=null;publish(next);}
 async function execute(action){
  if(disposed||active)return;
  if(!enabled){publish('disabled');return;}
  if(prepared&&Date.now()>=expectedExpiresAtMs){clear('expired');return;}
  const prior=view;
  if(action==='accept'&&(phase!=='review_required'||!prior||Date.now()>=prior.expiresAtMs)){if(phase==='review_required')clear('expired');return;}
  const command=action==='review'?{action,holdAttempt}:{action,holdAttempt,accepted:true,checkoutDigest:prior.checkoutDigest,manifestDigest:prior.manifestDigest};
  const version=++epoch,controller=new AbortController();active=controller;let timer;
  const guard=()=>{if(disposed||epoch!==version||controller.signal.aborted)throw error(0,'unavailable');};
  async function verify(){const identity=await getIdentity(controller.signal);guard();if(identity?.userId!==expectedUserId)throw error(401,'signin');return identity;}
  publish(action==='review'?'loading':'submitting');
  try{
   const result=await Promise.race([(async()=>{const identity=await verify();if(action==='accept'&&Date.now()>=prior.expiresAtMs)throw error(409,'review_changed');
    const v=payablePolicyReview(await read(command,{enabled:true,baseUrl,testApiOrigin,expectedUserId,accessToken:identity.accessToken,signal:controller.signal}),holdAttempt);guard();
    await verify();guard();if(prepared&&(v.manifestDigest!==expectedManifestDigest||v.expiresAtMs!==expectedExpiresAtMs||Date.now()>=expectedExpiresAtMs))throw error(409,'review_changed');if(action==='accept'&&(v.state!=='already_accepted'||proof(v)!==proof(prior)))throw error(503,'unavailable');return v;
   })(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(error(0,'unavailable'));},timeoutMs);})]);
   guard();publish(result.state,result);
  }catch(e){if(!disposed&&epoch===version)publish(e?.status===401?'signin':conflict(e?.state)?e.state:action==='accept'?'uncertain':'unavailable');}
  finally{clearTimeout(timer);if(active===controller)active=null;}
 }
 return Object.freeze({review:()=>execute('review'),accept:()=>execute('accept'),clear:()=>clear(),dispose:()=>{if(disposed)return;disposed=true;epoch++;active?.abort();active=null;clearTimeout(expiryTimer);view=null;}});
}
