import {TEST_SUPABASE_ORIGIN,resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {orderId} from './order-contract.js';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation,isSameOriginFormMutation} from '../api/request-security.js';
export const returnReasons=['damaged','wrong_item','not_as_described','changed_mind','other'];
export const returnArrangementMethods=['collection_instructions','dropoff_instructions'];
export const ROUTINE_CONDITION_PROTOCOL='CM-CONDITION-TEST-V1';
export const returnInspectionDispositions=['stock_review_candidate','do_not_restock','specialist_review','routine_condition_confirmed'];
export const returnDecisionReasons=['policy_eligible','policy_ineligible','previously_resolved'];
export const returnDecisionOutcome=reason=>reason==='policy_eligible'?'arrange_return':'declined';
export const returnDispositions=['refer_for_return_validation','support_review'];
export const allowTestReturnIntake=(origin,flag)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true';
export const allowTestReturnDecisions=(origin,intakeFlag,decisionFlag)=>allowTestReturnIntake(origin,intakeFlag)&&decisionFlag==='true';
export const allowTestReturnProgress=(origin,intakeFlag,decisionFlag,progressFlag)=>allowTestReturnDecisions(origin,intakeFlag,decisionFlag)&&progressFlag==='true';
const time=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v));
const policyReference=v=>typeof v==='string'&&/^[A-Z0-9][A-Z0-9._-]{2,63}$/.test(v);
const qty=(v,min=1)=>Number.isSafeInteger(v)&&v>=min&&v<=999;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
export function normalizeReturnReceipt(v,expectedOrder,expectedItem){
 if(!v||orderId(v.orderId)!==orderId(expectedOrder)||orderId(v.orderItemId)!==orderId(expectedItem)||!qty(v.quantity)||!returnReasons.includes(v.reason)||!time(v.requestedAt))throw Error('Return request unconfirmed');
 const result={requestId:orderId(v.requestId),orderId:orderId(v.orderId),orderItemId:orderId(v.orderItemId),quantity:v.quantity,reason:v.reason,requestedAt:v.requestedAt};
 if(v.review!==undefined){if(!v.review||!returnDispositions.includes(v.review.disposition)||!time(v.review.reviewedAt))throw Error();result.review={disposition:v.review.disposition,reviewedAt:v.review.reviewedAt};}
 if(v.decision!==undefined){
  const d=v.decision;
  if(result.review?.disposition!=='refer_for_return_validation'||!d||!returnDecisionReasons.includes(d.reason)||d.outcome!==returnDecisionOutcome(d.reason)||!time(d.decidedAt)||Date.parse(d.decidedAt)<Date.parse(result.review.reviewedAt))throw Error('Return decision unconfirmed');
  result.decision={outcome:d.outcome,reason:d.reason,decidedAt:d.decidedAt};
 }
 if(v.arrangement!==undefined){
  const a=v.arrangement;
  if(result.decision?.outcome!=='arrange_return'||!a||!returnArrangementMethods.includes(a.method)||!time(a.recordedAt)||Date.parse(a.recordedAt)<Date.parse(result.decision.decidedAt))throw Error('Return instructions unconfirmed');
  result.arrangement={method:a.method,recordedAt:a.recordedAt};
 }
 if(v.inspection!==undefined){
  const i=v.inspection;
  if(!result.arrangement||!i||i.quantityReceived!==result.quantity||!time(i.recordedAt)||Date.parse(i.recordedAt)<Date.parse(result.arrangement.recordedAt))throw Error('Return inspection unconfirmed');
  result.inspection={quantityReceived:i.quantityReceived,recordedAt:i.recordedAt};
 }
 return result;
}
export function normalizeReturnIntakes(v,expectedOrder,items){
 if(v?.state==='unavailable')return {state:'unavailable'};
 if(v?.state!=='available'||orderId(v.orderId)!==orderId(expectedOrder)||!Array.isArray(v.rows)||v.rows.length>100)throw Error('Return intake unavailable');
 const rows=v.rows.map(r=>{
  const id=orderId(r.orderItemId),item=items?.find(x=>x.id===id);
  const request=r.request===null?null:normalizeReturnReceipt(r.request,expectedOrder,id);
  if(!qty(r.recordedDeliveredQuantity,0)||(items&&(!item||r.recordedDeliveredQuantity>item.quantity||request&&request.quantity>item.quantity)))throw Error();
  return {orderItemId:id,recordedDeliveredQuantity:r.recordedDeliveredQuantity,request};
 });
 if(new Set(rows.map(r=>r.orderItemId)).size!==rows.length||items&&rows.length!==items.length)throw Error('Return item mismatch');
 return {state:'available',orderId:orderId(expectedOrder),rows};
}
function staffProgress(v,receipt){
 const a=receipt.arrangement,i=receipt.inspection;
 if(a&&!policyReference(v.instructionReference)||!a&&v.instructionReference!==undefined)throw Error('Invalid instruction reference');
 if(i&&(!policyReference(v.inspectionReference)||!policyReference(v.inspectionPolicyReference)||!returnInspectionDispositions.includes(v.inspectionDisposition))||!i&&['inspectionReference','inspectionPolicyReference','inspectionDisposition'].some(k=>v[k]!==undefined))throw Error('Invalid staff inspection');
 if(i&&v.inspectionDisposition==='routine_condition_confirmed'&&(receipt.reason!=='changed_mind'||v.inspectionPolicyReference!==ROUTINE_CONDITION_PROTOCOL))throw Error('Invalid routine condition attestation');
 return {...(a?{instructionReference:v.instructionReference}:{}),...(i?{inspectionReference:v.inspectionReference,inspectionPolicyReference:v.inspectionPolicyReference,inspectionDisposition:v.inspectionDisposition}:{})};
}
export function normalizeReturnQueue(v){
 if(v?.state!=='available'||!Array.isArray(v.rows)||v.rows.length>25||typeof v.more!=='boolean'||v.more&&v.rows.length!==25)throw Error('Invalid queue');
 const rows=v.rows.map(r=>{
  if(!qty(r.recordedDeliveredQuantity,0)||typeof r.own!=='boolean')throw Error();
  const receipt=normalizeReturnReceipt(r,r.orderId,r.orderItemId);
  if(receipt.decision&&!policyReference(r.decisionPolicyReference)||!receipt.decision&&r.decisionPolicyReference!==undefined)throw Error();
  if(r.currentCategorySlug!==undefined&&r.currentCategorySlug!==null&&(typeof r.currentCategorySlug!=='string'||r.currentCategorySlug.length>150||! /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(r.currentCategorySlug)))throw Error('Invalid category signal');
  return {...receipt,recordedDeliveredQuantity:r.recordedDeliveredQuantity,own:r.own,...(receipt.decision?{decisionPolicyReference:r.decisionPolicyReference}:{}),...staffProgress(r,receipt),...(r.currentCategorySlug!==undefined?{currentCategorySlug:r.currentCategorySlug}:{})};
 });
 if(new Set(rows.map(r=>r.requestId)).size!==rows.length||new Set(rows.map(r=>r.orderItemId)).size!==rows.length)throw Error('Duplicate queue');
 return {rows,more:v.more};
}
export function returnQuery(params){
 if(params.size!==1||!params.has('orderId'))throw Error('Invalid return query');
 return {p_order_id:orderId(params.get('orderId'))};
}
export function returnCommand(v){
 if(!exact(v,['orderId','orderItemId','quantity','reason','confirmed'])||!qty(v.quantity)||!returnReasons.includes(v.reason)||v.confirmed!==true)throw Error('Invalid return request');
 return {orderId:orderId(v.orderId),orderItemId:orderId(v.orderItemId),quantity:v.quantity,reason:v.reason,confirmed:true};
}
export async function returnIntakeResponse(request,auth,enabled,invoke){
 const json=(status,data=null)=>Response.json({apiVersion:1,data},{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
 if(!enabled)return json(404);
 if(auth.state!=='authenticated')return json(auth.state==='unavailable'?503:401);
 if(request.headers.get('x-vetit-expected-user')!==auth.user.id)return json(401);
 const params=new URL(request.url).searchParams;let query,command;
 try{
  if(request.method==='GET')query=returnQuery(params);
  else if(request.method==='POST'){
   if(params.size)return json(400);
   if(!isSameOriginMutation(request))return json(403);
   if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')return json(415);
   const body=await readJsonBody(request,1024);if(!body.ok)return json(body.status);
   command=returnCommand(body.value);
  }else return json(405);
 }catch{return json(400);}
 try{
  const {data,error}=await invoke(command?{p_order_id:command.orderId,p_item_id:command.orderItemId,p_quantity:command.quantity,p_reason:command.reason}:query,!!command);
  if(error)return json(503);
  if(data?.state==='not_found')return json(404);
  if(['not_available','conflict'].includes(data?.state))return json(409);
  if(data?.state==='invalid_request')return json(400);
  if(command){
   if(data?.state!=='requested')return json(503);
   const r=normalizeReturnReceipt(data,command.orderId,command.orderItemId);
   if(r.quantity!==command.quantity||r.reason!==command.reason)return json(503);
   return json(200,{...r,state:'requested'});
  }
  const result=normalizeReturnIntakes(data,query.p_order_id);
  return result.state==='available'?json(200,result):json(503);
 }catch{return json(503);}
}
export async function reviewReturnForm(request,auth,enabled,readBody,invoke){
 const result=(status,state)=>({status,state});
 if(!enabled||auth.state==='unavailable')return result(503,'unavailable');
 if(auth.state!=='authenticated'||![true,'true'].includes(auth.user.app_metadata?.vetit_admin)||request.method!=='POST'||!isSameOriginFormMutation(request))return result(403,'restricted');
 if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/x-www-form-urlencoded')return result(415,'invalid_request');
 let args;
 try{
  if(new URL(request.url).searchParams.size)throw Error();
  const form=new URLSearchParams(await readBody(request,1024)),keys=['expectedActor','requestId','orderId','orderItemId','disposition','confirmed'];
  if(form.size!==6||!keys.every(k=>form.getAll(k).length===1)||form.get('confirmed')!=='yes'||!returnDispositions.includes(form.get('disposition')))throw Error();
  if(form.get('expectedActor')!==auth.user.id)return result(401,'restricted');
  args={p_order_id:orderId(form.get('orderId')),p_item_id:orderId(form.get('orderItemId')),p_request_id:orderId(form.get('requestId')),p_disposition:form.get('disposition')};
 }catch{return result(400,'invalid_request');}
 try{
  const {data,error}=await invoke(args);if(error)return result(503,'unavailable');
  if(data?.state==='not_found')return result(404,'not_found');
  if(data?.state==='restricted')return result(403,'restricted');
  if(['conflict','not_available'].includes(data?.state))return result(409,data.state);
  const r=normalizeReturnReceipt(data,args.p_order_id,args.p_item_id);
  if(data?.state!=='reviewed'||r.requestId!==args.p_request_id||r.review?.disposition!==args.p_disposition)throw Error();
  return result(200,'reviewed');
 }catch{return result(503,'unavailable');}
}
export async function decideReturnForm(request,auth,enabled,readBody,invoke){
 const result=(status,state)=>({status,state});
 if(!enabled||auth.state==='unavailable')return result(503,'unavailable');
 if(auth.state!=='authenticated'||![true,'true'].includes(auth.user.app_metadata?.vetit_admin)||request.method!=='POST'||!isSameOriginFormMutation(request))return result(403,'restricted');
 if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/x-www-form-urlencoded')return result(415,'invalid_request');
 let args;
 try{
  const query=new URL(request.url).searchParams;
  if(query.size!==1||query.get('decision')!=='1')throw Error();
  const f=new URLSearchParams(await readBody(request,2048)),keys=['expectedActor','requestId','orderId','orderItemId','expectedQuantity','expectedReason','expectedReviewedAt','reason','policyReference','confirmed'];
  if(f.size!==keys.length||!keys.every(k=>f.getAll(k).length===1)||f.get('confirmed')!=='yes'||!returnDecisionReasons.includes(f.get('reason'))||!returnReasons.includes(f.get('expectedReason'))||!time(f.get('expectedReviewedAt'))||! /^[1-9]\d{0,2}$/.test(f.get('expectedQuantity'))||!policyReference(f.get('policyReference')))throw Error();
  if(f.get('expectedActor')!==auth.user.id)return result(401,'restricted');
  args={p_order_id:orderId(f.get('orderId')),p_item_id:orderId(f.get('orderItemId')),p_request_id:orderId(f.get('requestId')),p_expected_actor:orderId(auth.user.id),p_expected_quantity:Number(f.get('expectedQuantity')),p_expected_reason:f.get('expectedReason'),p_expected_reviewed_at:f.get('expectedReviewedAt'),p_reason:f.get('reason'),p_policy_reference:f.get('policyReference'),p_confirmed:true};
 }catch{return result(400,'invalid_request');}
 try{
  const {data,error}=await invoke(args);if(error)return result(503,'unavailable');
  if(data?.state==='not_found')return result(404,'not_found');
  if(data?.state==='restricted')return result(403,'restricted');
  if(['conflict','not_available'].includes(data?.state))return result(409,data.state);
  if(data?.state==='invalid_request')return result(400,'invalid_request');
  const r=normalizeReturnReceipt(data,args.p_order_id,args.p_item_id);
  if(data?.state!=='decided'||r.requestId!==args.p_request_id||r.quantity!==args.p_expected_quantity||r.reason!==args.p_expected_reason||r.review?.reviewedAt!==args.p_expected_reviewed_at||r.decision?.reason!==args.p_reason||data.policyReference!==args.p_policy_reference)throw Error();
  return result(200,'decided');
 }catch{return result(503,'unavailable');}
}
export async function recordReturnProgressForm(request,auth,enabled,readBody,invoke){
 const result=(status,state)=>({status,state});
 if(!enabled||auth.state==='unavailable')return result(503,'unavailable');
 if(auth.state!=='authenticated'||![true,'true'].includes(auth.user.app_metadata?.vetit_admin)||request.method!=='POST'||!isSameOriginFormMutation(request))return result(403,'restricted');
 if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/x-www-form-urlencoded')return result(415,'invalid_request');
 let args;
 try{
  const query=new URL(request.url).searchParams;
  if(query.size!==1||query.get('progress')!=='1')throw Error();
  const f=new URLSearchParams(await readBody(request,2048)),keys=['expectedActor','requestId','orderId','orderItemId','quantity','expectedAt','stage','detail','reference','policyReference','confirmed'];
  if(f.size!==keys.length||!keys.every(k=>f.getAll(k).length===1)||f.get('confirmed')!=='yes'||!time(f.get('expectedAt'))||! /^[1-9]\d{0,2}$/.test(f.get('quantity'))||!policyReference(f.get('reference'))||!policyReference(f.get('policyReference')))throw Error();
  const stage=f.get('stage'),detail=f.get('detail');
  if(stage==='arrange'?!returnArrangementMethods.includes(detail):stage==='inspect'?!returnInspectionDispositions.includes(detail):true)throw Error();
  if(detail==='routine_condition_confirmed'&&f.get('policyReference')!==ROUTINE_CONDITION_PROTOCOL)throw Error();
  if(f.get('expectedActor')!==auth.user.id)return result(401,'restricted');
  args={p_order_id:orderId(f.get('orderId')),p_item_id:orderId(f.get('orderItemId')),p_request_id:orderId(f.get('requestId')),p_expected_actor:orderId(auth.user.id),p_quantity:Number(f.get('quantity')),p_expected_at:f.get('expectedAt'),p_stage:stage,p_detail:detail,p_reference:f.get('reference'),p_policy_reference:f.get('policyReference'),p_confirmed:true};
 }catch{return result(400,'invalid_request');}
 try{
  const {data,error}=await invoke(args);if(error)return result(503,'unavailable');
  if(data?.state==='not_found')return result(404,'not_found');
  if(data?.state==='restricted')return result(403,'restricted');
  if(['conflict','not_available'].includes(data?.state))return result(409,data.state);
  if(data?.state==='invalid_request')return result(400,'invalid_request');
  const r=normalizeReturnReceipt(data,args.p_order_id,args.p_item_id),audit=staffProgress(data,r);
  if(data?.state!=='recorded'||r.requestId!==args.p_request_id||r.quantity!==args.p_quantity||r.decision?.outcome!=='arrange_return'||
   args.p_detail==='routine_condition_confirmed'&&r.reason!=='changed_mind')throw Error();
  if(args.p_stage==='arrange'?(r.decision.decidedAt!==args.p_expected_at||r.arrangement?.method!==args.p_detail||audit.instructionReference!==args.p_reference||data.decisionPolicyReference!==args.p_policy_reference):
   (r.arrangement?.recordedAt!==args.p_expected_at||r.inspection?.quantityReceived!==args.p_quantity||audit.inspectionDisposition!==args.p_detail||audit.inspectionReference!==args.p_reference||audit.inspectionPolicyReference!==args.p_policy_reference))throw Error();
  return result(200,'recorded');
 }catch{return result(503,'unavailable');}
}
// Current workflow stage only; never infer refund or restock entitlement.
export const returnQueueStages=Object.freeze({
 all:'All requests',awaiting_review:'Awaiting initial review',support_review:'Referred to customer support',
 awaiting_decision:'Awaiting policy decision',awaiting_instructions:'Awaiting return instructions',
 awaiting_inspection:'Awaiting physical inspection',inspected:'Inspection recorded — separate follow-up',declined:'Declined'
});
export function returnQueueStage(row){
 if(!row.review)return 'awaiting_review';
 if(row.review.disposition==='support_review')return 'support_review';
 if(!row.decision)return 'awaiting_decision';
 if(row.decision.outcome==='declined')return 'declined';
 if(!row.arrangement)return 'awaiting_instructions';
 if(!row.inspection)return 'awaiting_inspection';
 return 'inspected';
}
export function returnQueueFilterQuery(params){
 if(params.getAll('stage').length>1)throw Error('Invalid stage');
 const stage=params.get('stage')??'all';
 if(!Object.hasOwn(returnQueueStages,stage))throw Error('Invalid stage');
 const rest=new URLSearchParams(params);rest.delete('stage');
 return {stage,cursor:returnQueueCursor(rest)};
}
export function normalizeReturnQueueStage(value,stage){
 if(stage==='all')return normalizeReturnQueue(value);
 if(!Object.hasOwn(returnQueueStages,stage)||value?.stage!==stage)throw Error('Invalid stage scope');
 const queue=normalizeReturnQueue(value);
 if(queue.rows.some(row=>returnQueueStage(row)!==stage))throw Error('Invalid stage row');
 return queue;
}
export function returnQueueHref(stage,cursor){
 if(!Object.hasOwn(returnQueueStages,stage))throw Error('Invalid stage');
 const params=new URLSearchParams();if(stage!=='all')params.set('stage',stage);
 if(cursor){params.set('afterAt',cursor.requestedAt);params.set('afterId',cursor.requestId);}
 return '/admin/return-requests'+(params.size?'?'+params:'');
}
export function returnQueueCursor(params){
 if(params.size===0)return {p_after_at:null,p_after_id:null};
 if(params.size!==2||params.getAll('afterAt').length!==1||params.getAll('afterId').length!==1||!time(params.get('afterAt')))throw Error('Invalid cursor');
 return {p_after_at:params.get('afterAt'),p_after_id:orderId(params.get('afterId'))};
}
export async function requestReturnIntake({baseUrl,expectedUserId,orderId:id,command,accessToken,signal,fetchImpl=fetch}){
 const base=resolveMobileApiBase(baseUrl,baseUrl);id=orderId(id);expectedUserId=orderId(expectedUserId);
 if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))throw Error('Invalid session');
 if(command){command=returnCommand(command);if(command.orderId!==id)throw Error('Wrong order');}
 const url=new URL('/api/buyer/item-return',base);if(!command)url.searchParams.set('orderId',id);
 const r=await fetchImpl(url.toString(),{method:command?'POST':'GET',credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',signal,headers:{accept:'application/json','x-vetit-expected-user':expectedUserId,...(accessToken?{authorization:'Bearer '+accessToken}:{}),...(command?{'content-type':'application/json'}:{})},...(command?{body:JSON.stringify(command)}:{})});
 if(r.redirected||!r.ok)throw Error('Return intake unavailable');const v=await r.json();if(v.apiVersion!==1)throw Error();
 if(!command)return normalizeReturnIntakes(v.data,id);
 if(v.data?.state!=='requested')throw Error();
 const receipt=normalizeReturnReceipt(v.data,id,command.orderItemId);if(receipt.quantity!==command.quantity||receipt.reason!==command.reason)throw Error('Request mismatch');return receipt;
}
export function createReturnIntake({orderId:id,orderItemId:item,baseUrl,getIdentity,render,request=requestReturnIntake}){
 id=orderId(id);item=orderId(item);let busy=false,done=false,disposed=false,active;
 return {async submit(quantity,reason){
  if(busy||done||disposed)return;
  let command;try{command=returnCommand({orderId:id,orderItemId:item,quantity,reason,confirmed:true});}catch{return;}
  busy=true;const op=new AbortController();active=op;render({phase:'submitting'});
  const current=()=>!disposed&&!op.signal.aborted&&active===op;
  let timer;
  try{
   timer=setTimeout(()=>op.abort(),10000);
   const identity=await getIdentity(op.signal);const expected=orderId(identity.userId);
   if(!current())throw Error();
   const opts={baseUrl,expectedUserId:expected,orderId:id,accessToken:identity.accessToken,signal:op.signal};
   const receipt=await request({...opts,command});
   const again=await getIdentity(op.signal);if(!current()||orderId(again.userId)!==expected)throw Error();
   const observed=await request({...opts,accessToken:again.accessToken});
   const matching=observed.state==='available'&&observed.rows.find(r=>r.orderItemId===item)?.request;
   const after=await getIdentity(op.signal);if(!current()||orderId(after.userId)!==expected||!matching||matching.requestId!==receipt.requestId||matching.quantity!==quantity||matching.reason!==reason||matching.requestedAt!==receipt.requestedAt)throw Error();
   done=true;render({phase:'requested',value:matching});
  }catch{if(!disposed&&active===op){done=true;render({phase:'uncertain'});}}
  finally{clearTimeout(timer);if(active===op){active=undefined;busy=false;}}
 },dispose(){disposed=true;active?.abort();}};
}
export const returnCopy=language=>language==='hi'?{
 title:'वापसी का अनुरोध',intro:'यह केवल अनुरोध है, वापसी या रिफंड की स्वीकृति नहीं। निर्देश मिलने से पहले सामान न भेजें। इस प्रारंभिक सुविधा में प्रत्येक आइटम का एक ऑनलाइन अनुरोध है; अधिक सहायता के लिए ग्राहक सहायता से संपर्क करें।',delivered:'डिलीवरी दर्ज मात्रा',quantity:'वापसी की मात्रा',choose:'कारण चुनें',confirm:'मैं इस आइटम की वापसी का अनुरोध करता हूँ।',submit:'वापसी का अनुरोध भेजें',requested:'अनुरोध दर्ज हुआ। समीक्षा बाकी है।',validation:'समीक्षा दर्ज हुई। वापसी पात्रता और निर्देशों की जाँच बाकी है।',support:'आगे की समीक्षा ग्राहक सहायता करेगी।',unavailable:'वापसी अनुरोध अभी उपलब्ध नहीं हैं। ग्राहक सहायता से संपर्क करें।',uncertain:'अनुरोध की पुष्टि नहीं हुई। दोबारा भेजने से पहले ऑर्डर रीफ़्रेश करें।',submitting:'अनुरोध भेज रहे हैं…',reasons:{damaged:'क्षतिग्रस्त',wrong_item:'गलत आइटम',not_as_described:'विवरण से अलग',changed_mind:'मन बदल गया',other:'अन्य'}
}:{
 title:'Request an item return',intro:'A request is not return or refund approval. Do not send an item back until you receive instructions. One online request per order item in this pilot; contact customer support for extra quantities or exceptions.',delivered:'Recorded delivered quantity',quantity:'Return quantity',choose:'Choose reason',confirm:'I confirm this item return request.',submit:'Send return request',requested:'Request received. Awaiting review.',validation:'Reviewed: return eligibility and instructions still need validation.',support:'Reviewed: further customer support review is needed.',unavailable:'Online return requests are unavailable. Contact customer support.',uncertain:'Request not confirmed. Refresh your order before trying again.',submitting:'Sending request…',reasons:{damaged:'Damaged item',wrong_item:'Wrong item received',not_as_described:'Not as described',changed_mind:'Changed my mind',other:'Other'}
};
export const returnDecisionCopy=language=>language==='hi'?{
 arrange_return:'वापसी की व्यवस्था के लिए स्वीकृति मिली। निर्देश मिलने तक सामान न भेजें। रिफंड अभी स्वीकृत नहीं है।',
 policy_ineligible:'समीक्षा की गई नीति के अनुसार वापसी का अनुरोध स्वीकार नहीं हुआ। सवाल या पुनः समीक्षा के लिए ग्राहक सहायता से संपर्क करें।',
 previously_resolved:'यह अनुरोध पहले हल किए गए मामले के रूप में बंद किया गया। अगर समस्या बाकी है तो ग्राहक सहायता से संपर्क करें।'
}:{
 arrange_return:'Approved to arrange your return. Wait for instructions before sending the item. A refund has not been approved.',
 policy_ineligible:'Return request declined under the reviewed policy. Contact customer support with questions or to request another review.',
 previously_resolved:'This request was declined because the issue was recorded as previously resolved. Contact customer support if it remains unresolved.'
};
export const returnProgressCopy=language=>language==='hi'?{
 collection_instructions:'सहायता टीम ने सामान लेने के निर्देश जारी करने का रिकॉर्ड बनाया है। पुष्टि किए गए निर्देशों का पालन करें या सहायता से संपर्क करें। पिकअप की पुष्टि अभी नहीं हुई है।',
 dropoff_instructions:'सहायता टीम ने सामान जमा करने के निर्देश जारी करने का रिकॉर्ड बनाया है। पुष्टि किए गए निर्देशों का पालन करें या सहायता से संपर्क करें।',
 inspected:'वापसी की पूरी मात्रा प्राप्त और जाँची गई है। आगे की समीक्षा बाकी है; रिफंड की स्वीकृति नहीं हुई है।'
}:{
 collection_instructions:'Support has recorded issuing return collection instructions. Follow the verified instructions from support, or contact support if you have not received them. Pickup has not been confirmed.',
 dropoff_instructions:'Support has recorded issuing return drop-off instructions. Follow the verified instructions from support, or contact support if you have not received them.',
 inspected:'The full return quantity has been recorded as received and inspected. Further review is pending; a refund has not been approved.'
};
export const returnReceiptMessage=(r,language)=>{const c=returnCopy(language),d=returnDecisionCopy(language),p=returnProgressCopy(language);return r.inspection?p.inspected:r.arrangement?p[r.arrangement.method]:r.decision?(r.decision.outcome==='arrange_return'?d.arrange_return:d[r.decision.reason]):r.review?.disposition==='refer_for_return_validation'?c.validation:r.review?.disposition==='support_review'?c.support:c.requested;};
