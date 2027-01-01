// Private staff inspection evidence. No refund, stock or payment command.
import {allowTestReturnProgress,returnReasons,returnInspectionDispositions,ROUTINE_CONDITION_PROTOCOL} from './return-intake.js';
import {returnSafetyEnabled} from '../commerce/return-policy-screening.js';
import {orderId} from './order-contract.js';
import {isSameOriginFormMutation} from '../api/request-security.js';
export const allowTestReturnEvidence=(origin,intake,decisions,progress,safety,evidence)=>
 allowTestReturnProgress(origin,intake,decisions,progress)&&returnSafetyEnabled(origin,safety)&&evidence==='true';
export const canReviewReturnEvidence=auth=>auth?.state==='authenticated'&&auth.user?.is_anonymous!==true&&
 [true,'true'].includes(auth.user?.app_metadata?.vetit_admin)&&auth.user?.app_metadata?.vetit_return_evidence===true;
// A distinct, versioned inspection attestation is required; an ordinary
// stock-review or no-restock disposition is not change-of-mind proof.
export const canCorroborateReturnEvidence=v=>v.reportedReason==='changed_mind'?
 v.inspectionDisposition==='routine_condition_confirmed'&&v.inspectionPolicyReference===ROUTINE_CONDITION_PROTOCOL:
 ['damaged','wrong_item','not_as_described'].includes(v.reportedReason)&&['stock_review_candidate','do_not_restock'].includes(v.inspectionDisposition);
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const ref=v=>typeof v==='string'&&/^[A-Z0-9][A-Z0-9._-]{2,63}$/.test(v);
const qty=v=>Number.isSafeInteger(v)&&v>=1&&v<=999;
const time=v=>{
 if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(v))return false;
 const local=v.slice(0,19),n=Date.parse(local+'Z');
 return Number.isFinite(Date.parse(v))&&Number.isFinite(n)&&new Date(n).toISOString().slice(0,19)===local;
};
const epochMicros=v=>BigInt(Date.parse(v))*1000n+BigInt((v.match(/\.(\d+)/)?.[1]??'').padEnd(6,'0').slice(3,6));
const outcomes=['claim_corroborated','manual_review'];
const scopeKeys=['orderId','orderItemId','requestId'];
const snapshotKeys=[...scopeKeys,'reportedReason','quantityReceived','inspectedAt','inspectionReference','inspectionPolicyReference','inspectionDisposition','decisionPolicyReference'];
const parseScope=v=>({orderId:orderId(v.orderId),orderItemId:orderId(v.orderItemId),requestId:orderId(v.requestId)});
const sameScope=(a,b)=>scopeKeys.every(k=>a[k]===b[k]);
const sameSnapshot=(a,b)=>snapshotKeys.every(k=>a[k]===b[k]);
export function returnEvidenceQuery(params){
 if(params.size!==3||!scopeKeys.every(k=>params.getAll(k).length===1))throw Error('Invalid return evidence scope');
 const scope=parseScope(Object.fromEntries(params));
 return {p_order:scope.orderId,p_item:scope.orderItemId,p_request:scope.requestId};
}
const scopeFromArgs=a=>parseScope({orderId:a.p_order,orderItemId:a.p_item,requestId:a.p_request});
export function returnEvidenceHref(row){
 const scope=parseScope(row);
 return '/admin/return-evidence?'+new URLSearchParams(scope);
}
function parseSnapshot(v){
 if(!returnReasons.includes(v.reportedReason)||!qty(v.quantityReceived)||!time(v.inspectedAt)||!ref(v.inspectionReference)||
  !ref(v.inspectionPolicyReference)||!ref(v.decisionPolicyReference)||!returnInspectionDispositions.includes(v.inspectionDisposition))throw Error('Invalid inspection evidence');
 if(v.inspectionDisposition==='routine_condition_confirmed'&&(v.reportedReason!=='changed_mind'||v.inspectionPolicyReference!==ROUTINE_CONDITION_PROTOCOL))throw Error('Invalid routine condition attestation');
 return {...parseScope(v),reportedReason:v.reportedReason,quantityReceived:v.quantityReceived,inspectedAt:v.inspectedAt,
  inspectionReference:v.inspectionReference,inspectionPolicyReference:v.inspectionPolicyReference,inspectionDisposition:v.inspectionDisposition,decisionPolicyReference:v.decisionPolicyReference};
}
export function normalizeReturnEvidence(v,args){
 const state=v?.state;
 if(!['pending','recorded'].includes(state))throw Error('Return evidence unavailable');
 const keys=state==='pending'?['state',...snapshotKeys,'mayReview']:['state',...snapshotKeys,'evidenceId','outcome','reviewedAt'];
 if(!exact(v,keys))throw Error('Invalid evidence response');
 const snapshot=parseSnapshot(v);
 if(!sameScope(snapshot,scopeFromArgs(args)))throw Error('Evidence scope mismatch');
 if(state==='pending'){
  if(typeof v.mayReview!=='boolean')throw Error('Invalid reviewer permission');
  return {...snapshot,state,mayReview:v.mayReview};
 }
 if(!outcomes.includes(v.outcome)||v.outcome==='claim_corroborated'&&!canCorroborateReturnEvidence(snapshot)||
  !time(v.reviewedAt)||epochMicros(v.reviewedAt)<epochMicros(v.inspectedAt))throw Error('Invalid evidence receipt');
 return {...snapshot,state,evidenceId:orderId(v.evidenceId),outcome:v.outcome,reviewedAt:v.reviewedAt};
}
function readStatus(v){
 if(!exact(v,['state']))return null;
 const statuses={not_found:404,not_available:409,restricted:403,invalid_request:400,conflict:409,manual_review_required:409};
 return Object.hasOwn(statuses,v.state)?{status:statuses[v.state],state:v.state}:null;
}
export async function returnEvidencePage(request,auth,enabled,readBody,invoke){
 const result=(status,state)=>({status,state});
 if(!enabled)return result(404,'disabled');
 if(auth?.state==='unavailable')return result(503,'unavailable');
 if(!canReviewReturnEvidence(auth))return result(403,'restricted');
 let args;
 try{args=returnEvidenceQuery(new URL(request.url).searchParams);}catch{return result(400,'invalid_request');}
 if(request.method==='GET'){
  try{
   const {data,error}=await invoke('read',args);
   if(error)return result(503,'unavailable');
   const failure=readStatus(data);if(failure)return failure;
   const workspace=normalizeReturnEvidence(data,args);
   return {...result(200,workspace.state),workspace};
  }catch{return result(503,'unavailable');}
 }
 if(request.method!=='POST')return result(405,'invalid_request');
 if(!isSameOriginFormMutation(request))return result(403,'restricted');
 if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/x-www-form-urlencoded')return result(415,'invalid_request');
 let command,snapshot;
 try{
  const f=new URLSearchParams(await readBody(request,2048)),keys=[...snapshotKeys,'expectedActor','outcome','confirmed'];
  if(f.size!==keys.length||!keys.every(k=>f.getAll(k).length===1)||f.get('confirmed')!=='yes'||!outcomes.includes(f.get('outcome'))||
   !/^[1-9]\d{0,2}$/.test(f.get('quantityReceived')))throw Error('Invalid evidence form');
  if(f.get('expectedActor')!==auth.user.id)return result(401,'restricted');
  snapshot=parseSnapshot({...Object.fromEntries(f),quantityReceived:Number(f.get('quantityReceived'))});
  if(!sameScope(snapshot,scopeFromArgs(args)))throw Error('Evidence form scope mismatch');
  if(f.get('outcome')==='claim_corroborated'&&!canCorroborateReturnEvidence(snapshot))return result(409,'manual_review_required');
  command={...args,p_expected_actor:orderId(auth.user.id),p_reason:snapshot.reportedReason,p_quantity:snapshot.quantityReceived,
   p_inspected_at:snapshot.inspectedAt,p_inspection_reference:snapshot.inspectionReference,p_inspection_policy:snapshot.inspectionPolicyReference,
   p_inspection_disposition:snapshot.inspectionDisposition,p_decision_policy:snapshot.decisionPolicyReference,p_outcome:f.get('outcome'),p_confirmed:true};
 }catch(e){return result(e?.constructor?.name==='RequestTooLargeError'?413:400,'invalid_request');}
 try{
  const {data,error}=await invoke('write',command);if(error)return result(503,'unavailable');
  const failure=readStatus(data);if(failure)return failure;
  const receipt=normalizeReturnEvidence(data,args);
  if(receipt.state!=='recorded'||!sameSnapshot(receipt,snapshot)||receipt.outcome!==command.p_outcome)throw Error('Evidence review not confirmed');
  return {status:303,state:'recorded',redirectHref:returnEvidenceHref(receipt)};
 }catch{return result(503,'unavailable');}
}
