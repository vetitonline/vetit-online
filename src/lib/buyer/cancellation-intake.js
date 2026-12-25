import {TEST_SUPABASE_ORIGIN,resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {orderId} from './order-contract.js';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation} from '../api/request-security.js';
export const cancellationDispositions=['refer_for_validation','support_review'];
export const cancellationReasons=['changed_mind','incorrect_order','delivery_concern','other'];
export const allowTestCancellationIntake=(url,flag)=>url===TEST_SUPABASE_ORIGIN&&flag==='true';
const time=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(value)&&Number.isFinite(Date.parse(value));
export function normalizeCancellationReview(value){
 if(!value||!cancellationDispositions.includes(value.disposition)||!time(value.reviewedAt))throw Error('Review unavailable');
 return{disposition:value.disposition,reviewedAt:value.reviewedAt};
}
export function normalizeCancellation(value,id){
 try{
  if(value?.state==='unavailable')return {state:'unavailable'};
  if(orderId(value.orderId)!==orderId(id))throw Error();
  if(['eligible','not_eligible'].includes(value.state))return {state:value.state,orderId:orderId(id)};
  if(value.state==='requested'&&cancellationReasons.includes(value.reason)&&time(value.requestedAt))return {
   state:'requested',orderId:orderId(id),requestId:orderId(value.requestId),reason:value.reason,requestedAt:value.requestedAt,...(value.review===undefined?{}:{review:normalizeCancellationReview(value.review)})};
 }catch{/* fail closed */}
 return{state:'unavailable'};
}
export function normalizeCancellationQueue(value){
 if(value?.state!=='available'||!Array.isArray(value.rows)||value.rows.length>25||typeof value.more!=='boolean'||(value.more&&value.rows.length!==25))throw Error('Queue unavailable');
 const rows=value.rows.map(r=>{
  if(!cancellationReasons.includes(r.reason)||!time(r.requestedAt)||typeof r.eligibleNow!=='boolean'||!['pending','confirmed','processing','fulfilled','cancelled','refunded'].includes(r.orderStatus))throw Error();
  return{requestId:orderId(r.requestId),orderId:orderId(r.orderId),reason:r.reason,requestedAt:r.requestedAt,orderStatus:r.orderStatus,eligibleNow:r.eligibleNow,...(r.review===undefined?{}:{review:normalizeCancellationReview(r.review)})};
 });
 if(new Set(rows.map(r=>r.requestId)).size!==rows.length||new Set(rows.map(r=>r.orderId)).size!==rows.length)throw Error();
 return{rows,more:value.more};
}
export async function cancellationResponse(request,auth,enabled,invoke){
 const json=(body,status=200)=>Response.json({apiVersion:1,...body},{status,headers:{'Cache-Control':'private, no-store','Vary':'Authorization, Cookie','X-Content-Type-Options':'nosniff'}});
 if(auth.state==='unavailable')return json({state:'unavailable'},503);
 if(auth.state!=='authenticated'||request.headers.get('x-vetit-expected-user')!==auth.user.id)return json({state:'unauthorized'},401);
 if(!enabled)return json({state:'unavailable'},503);
 let id,reason;
 try{
  const p=new URL(request.url).searchParams;
  if(request.method==='GET'){
   if(p.size!==1)throw Error();id=orderId(p.get('orderId'));
  }else if(request.method==='POST'){
   if(!isSameOriginMutation(request))return json({state:'forbidden'},403);
   if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')return json({state:'invalid_request'},415);
   if(p.size)throw Error();const read=await readJsonBody(request,1024);
   if(!read.ok)return json({state:'invalid_request'},read.status);
   const b=read.value;if(!b||Object.keys(b).sort().join(',')!=='confirmed,orderId,reason'||b.confirmed!==true||!cancellationReasons.includes(b.reason))throw Error();
   id=orderId(b.orderId);reason=b.reason;
  }else return json({state:'invalid_request'},405);
 }catch{return json({state:'invalid_request'},400);}
 try{
  const {data,error}=await invoke(reason?{p_order_id:id,p_reason:reason}:{p_order_id:id},Boolean(reason));
  if(error)return json({state:'unavailable'},503);
  if(data?.state==='not_found')return json({state:'not_found'},404);
  const normalized=normalizeCancellation(data,id);
  if(normalized.state==='unavailable'||(reason&&normalized.state==='eligible'))return json({state:'unavailable'},503);
  return json(normalized,reason&&normalized.state==='not_eligible'?409:200);
 }catch{return json({state:'unavailable'},503);}
}
// Admin's same-origin form records triage only. An authenticated customer or
// wrong/stale administrator cannot submit it. No refund or order RPC is called.
export async function reviewCancellationForm(request,auth,enabled,readBody,invoke){
 const result=(status,state)=>({status,state});
 if(auth.state==='unavailable'||!enabled)return result(503,'unavailable');
 if(auth.state!=='authenticated'||![true,'true'].includes(auth.user.app_metadata?.vetit_admin))return result(403,'restricted');
 if(request.method!=='POST'||!isSameOriginMutation(request,{allowBearer:false}))return result(403,'restricted');
 if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/x-www-form-urlencoded')return result(415,'invalid_request');
 let id,requestId,disposition;
 try{
  if(new URL(request.url).searchParams.size)throw Error();
  const body=new URLSearchParams(await readBody(request,1024));
  if(body.size!==5||[...body.keys()].sort().join(',')!=='confirmed,disposition,expectedActor,orderId,requestId'||body.get('confirmed')!=='yes')throw Error();
  if(body.get('expectedActor')!==auth.user.id)return result(401,'restricted');
  id=orderId(body.get('orderId'));requestId=orderId(body.get('requestId'));disposition=body.get('disposition');
  if(!cancellationDispositions.includes(disposition))throw Error();
 }catch{return result(400,'invalid_request');}
 try{
  const {data,error}=await invoke({p_order_id:id,p_request_id:requestId,p_disposition:disposition});
  if(error)return result(503,'unavailable');
  if(data?.state==='not_found')return result(404,'not_found');
  if(data?.state==='restricted')return result(403,'restricted');
  if(['conflict','not_eligible'].includes(data?.state))return result(409,data.state);
  if(data?.state!=='reviewed'||orderId(data.orderId)!==id||orderId(data.requestId)!==requestId||normalizeCancellationReview(data.review).disposition!==disposition)return result(503,'unavailable');
  return result(200,'reviewed');
 }catch{return result(503,'unavailable');}
}
export async function requestBuyerCancellation({baseUrl,expectedUserId,orderId:id,reason,accessToken,signal,fetchImpl=fetch}){
 id=orderId(id);expectedUserId=orderId(expectedUserId);
 if(reason!==undefined&&!cancellationReasons.includes(reason))throw Error('Invalid reason');
 if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))throw Error('Invalid session');
 const base=new URL(baseUrl);if(base.pathname!=='/'||base.search||base.hash||base.username||base.password)throw Error('Invalid API origin');
 resolveMobileApiBase(base.origin,base.origin);
 const url=new URL('/api/buyer/order-cancellation',base);if(reason===undefined)url.searchParams.set('orderId',id);
 const response=await fetchImpl(url.toString(),{method:reason===undefined?'GET':'POST',
  headers:{accept:'application/json','x-vetit-expected-user':expectedUserId,...(accessToken?{authorization:'Bearer '+accessToken}:{}),...(reason===undefined?{}:{'content-type':'application/json'})},
  credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',signal,...(reason===undefined?{}:{body:JSON.stringify({orderId:id,reason,confirmed:true})})});
 if(!response.ok||response.redirected)throw Error('Cancellation request not confirmed');
 const body=await response.json();if(body.apiVersion!==1)throw Error();
 const result=normalizeCancellation(body,id);if(result.state==='unavailable')throw Error('Cancellation request not confirmed');
 return result;
}
// One explicit request with verified account before dispatch and after readback.
// Unknown commits require an explicit order refresh, not a retry.
export function createCancellationIntake({orderId:id,getIdentity,baseUrl,render,request=requestBuyerCancellation,timeoutMs=10000}){
 let epoch=0,active,busy=false,blocked=false,disposed=false;
 async function submit(reason){
  if(disposed||busy||blocked||!cancellationReasons.includes(reason))return;
  busy=true;const generation=++epoch,controller=new AbortController();active=controller;render({phase:'submitting'});let timer;
  const valid=()=>!disposed&&epoch===generation&&!controller.signal.aborted;
  try{
   const task=async()=>{
    const before=await getIdentity(controller.signal);if(!valid())throw Error();
    const options={baseUrl,expectedUserId:before.userId,accessToken:before.accessToken,orderId:id,signal:controller.signal};
    const receipt=await request({...options,reason});if(!valid()||receipt.state!=='requested'||receipt.orderId!==orderId(id))throw Error();
    const mid=await getIdentity(controller.signal);if(!valid()||mid.userId!==before.userId)throw Error();
    const readback=await request({...options,accessToken:mid.accessToken});if(!valid()||readback.state!=='requested'||readback.requestId!==receipt.requestId||readback.reason!==receipt.reason||readback.orderId!==receipt.orderId||readback.requestedAt!==receipt.requestedAt)throw Error();
    const after=await getIdentity(controller.signal);if(!valid()||after.userId!==before.userId)throw Error();return readback;
   };
   const result=await Promise.race([task(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error());},timeoutMs);})]);
   if(valid()){blocked=true;render({phase:'requested',value:result});}
  }catch{if(!disposed&&epoch===generation){blocked=true;render({phase:'uncertain'});}}
  finally{clearTimeout(timer);if(epoch===generation){busy=false;active=undefined;}}
 }
 return{submit,dispose(){disposed=true;epoch++;active?.abort();}};
}
export const cancellationCopy=language=>language==='hi'?{
 title:'रद्द करने का अनुरोध',intro:'यह केवल अनुरोध है। ऑर्डर अपने आप रद्द नहीं होगा और शिपमेंट जारी रह सकता है।',choose:'कारण चुनें',submit:'अनुरोध भेजें',confirm:'मैं रद्द करने का अनुरोध करना चाहता हूँ।',requested:'अनुरोध दर्ज हुआ। समीक्षा बाकी है।',validation:'अनुरोध की समीक्षा हुई। रद्द करने और भुगतान की जाँच बाकी है।',support:'अनुरोध की समीक्षा हुई। ग्राहक सहायता द्वारा आगे की जाँच बाकी है।',unavailable:'अनुरोध अभी उपलब्ध नहीं है।',notEligible:'यह ऑर्डर ऑनलाइन रद्द करने के अनुरोध के लिए पात्र नहीं है।',uncertain:'अनुरोध की पुष्टि नहीं हुई। दोबारा कोशिश करने से पहले ऑर्डर रीफ़्रेश करें।',submitting:'अनुरोध भेज रहे हैं…',reasons:{changed_mind:'मन बदल गया',incorrect_order:'गलत ऑर्डर',delivery_concern:'डिलीवरी संबंधी चिंता',other:'अन्य'}
}:{title:'Request cancellation',intro:'This is a request only. Your order is not cancelled and dispatch may continue.',choose:'Choose a reason',submit:'Send cancellation request',confirm:'I confirm that I want to request cancellation.',requested:'Request received. Awaiting review.',validation:'Reviewed: cancellation and payment checks are pending. Your order has not been cancelled by this request.',support:'Reviewed: further customer support review is needed. Your order has not been cancelled by this request.',unavailable:'Cancellation requests are currently unavailable.',notEligible:'This order is not eligible for an online cancellation request.',uncertain:'Request not confirmed. Refresh the order before trying again.',submitting:'Sending request…',reasons:{changed_mind:'Changed my mind',incorrect_order:'Ordered the wrong item',delivery_concern:'Delivery concern',other:'Other'}};

export function cancellationRequestMessage(value,language){const copy=cancellationCopy(language);return value?.review?.disposition==='refer_for_validation'?copy.validation:value?.review?.disposition==='support_review'?copy.support:copy.requested;}
