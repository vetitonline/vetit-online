// Separate exact disclosure staging and release authority. No live policy activation.
import {isReturnPolicyAdmin,validPolicyUuid as uuid} from './product-return-policy.js';
import {isSameOriginFormMutation} from '../api/request-security.js';
import {validDisclosureText} from './return-policy-preview.js';
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const ref=v=>typeof v==='string'&&/^[A-Z0-9][A-Z0-9._-]{2,63}$/.test(v);
export const canReleasePolicy=auth=>isReturnPolicyAdmin(auth)&&[true,'true'].includes(auth.user?.app_metadata?.vetit_policy_release);
const fail=()=>{throw Error('Invalid disclosure workspace');};
export function normalizeReleaseWorkspace(data,variantId){
 if(data?.state==='not_found')return null;
 if(data?.state!=='available'||!uuid(variantId)||data.variantId!==variantId||typeof data.candidateCurrent!=='boolean'||typeof data.canRelease!=='boolean'||typeof data.releaseCurrent!=='boolean'||
  (data.scope===null?data.scopeToken!==null:!data.scope||data.scope.variantId!==variantId||typeof data.scope.title!=='string'||typeof data.scope.sku!=='string'||!digest(data.scopeToken))||
  (data.revisionId!==null&&!uuid(data.revisionId)))fail();
 const {latest,decision,withdrawal}=data;
 if(latest!==null){
  if(!latest||latest.variant_id!==variantId||!uuid(latest.release_id)||!uuid(latest.revision_id)||!uuid(latest.author_id)||!Number.isInteger(latest.release_no)||latest.release_no<1||
     latest.locale!=='en-IN'||!validDisclosureText(latest.disclosure_text)||!digest(latest.disclosure_digest)||!ref(latest.release_reference))fail();
 }else if(decision!==null||withdrawal!==null||data.releaseCurrent)fail();
 if(decision!==null&&(!latest||decision?.release_id!==latest.release_id||!uuid(decision.reviewer_id)||decision.reviewer_id===latest.author_id||!['released','rejected'].includes(decision.decision)||!ref(decision.approval_reference)))fail();
 if(withdrawal!==null&&(!latest||decision?.decision!=='released'||withdrawal?.release_id!==latest.release_id||!uuid(withdrawal.actor_id)||!ref(withdrawal.withdrawal_reference)))fail();
 if(data.candidateCurrent&&(!data.scope||!data.revisionId)||data.releaseCurrent!==Boolean(data.candidateCurrent&&latest?.revision_id===data.revisionId&&decision?.decision==='released'&&!withdrawal))fail();
 return data;
}
export async function submitReleaseForm(request,auth,enabled,readBody,read,write){
 const result=(status,state,variantId=null)=>({status,state,variantId});
 if(!enabled)return result(404,'restricted');
 if(!isReturnPolicyAdmin(auth)||!isSameOriginFormMutation(request))return result(403,'restricted');
 if(request.method!=='POST'||new URL(request.url).searchParams.size||request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()!=='application/x-www-form-urlencoded')return result(400,'invalid');
 let raw;try{raw=await readBody(request,32000);}catch{return result(413,'invalid');}
 let command,variantId;
 try{
  const p=new URLSearchParams(raw),action=p.get('action');
  const common='action,variantId,releaseId,expectedActor,confirmed,reference';
  const extra=action==='stage'?',revisionId,scopeToken,expectedReleaseId,locale,disclosureText':action==='withdraw'?',disclosureDigest':['release','reject'].includes(action)?',revisionId,scopeToken,disclosureDigest':',invalid';
  if([...p.keys()].sort().join(',')!==(common+extra).split(',').sort().join(',')||p.get('confirmed')!=='yes'||!['stage','release','reject','withdraw'].includes(action))fail();
  if(p.get('expectedActor')!==auth.user.id||action!=='stage'&&!canReleasePolicy(auth))return result(403,'restricted');
  variantId=p.get('variantId');if(!uuid(variantId)||!uuid(p.get('releaseId'))||!ref(p.get('reference')))fail();
  command={action,variantId,releaseId:p.get('releaseId'),expectedActor:auth.user.id,confirmed:true,reference:p.get('reference')};
  if(action!=='withdraw'){
   if(!uuid(p.get('revisionId'))||!digest(p.get('scopeToken')))fail();
   Object.assign(command,{revisionId:p.get('revisionId'),scopeToken:p.get('scopeToken')});
  }
  if(action==='stage'){
   const prior=p.get('expectedReleaseId')||null;
   if(prior!==null&&!uuid(prior)||p.get('locale')!=='en-IN'||!validDisclosureText(p.get('disclosureText')))fail();
   Object.assign(command,{expectedReleaseId:prior,locale:'en-IN',disclosureText:p.get('disclosureText')});
  }else{
   if(!digest(p.get('disclosureDigest')))fail();
   command.disclosureDigest=p.get('disclosureDigest');
  }
 }catch{return result(400,'invalid');}
 try{
  const first=await read({p_variant_id:variantId});if(first.error)throw Error();
  const page=normalizeReleaseWorkspace(first.data,variantId);if(!page)return result(409,'conflict',variantId);
  const {action}=command;
  if(action!=='withdraw'&&(!page.candidateCurrent||page.revisionId!==command.revisionId||page.scopeToken!==command.scopeToken))return result(409,'conflict',variantId);
  if(action==='stage'){
   if((page.latest?.release_id??null)!==command.expectedReleaseId)return result(409,'conflict',variantId);
  }else if(!page.canRelease||page.latest?.release_id!==command.releaseId||page.latest.disclosure_digest!==command.disclosureDigest||
   (action==='withdraw'?page.decision?.decision!=='released'||page.withdrawal:page.decision||page.latest.revision_id!==command.revisionId||page.latest.author_id===auth.user.id))return result(409,'conflict',variantId);
  const r=await write({p_command:command});if(r.error)throw Error();
  if(r.data?.state==='restricted')return result(403,'restricted',variantId);
  if(r.data?.state==='conflict')return result(409,'conflict',variantId);
  if(r.data?.state==='invalid_request')return result(400,'invalid',variantId);
  const expected={stage:'staged',release:'released',reject:'rejected',withdraw:'withdrawn'}[action];
  if(r.data?.state!==expected||r.data.releaseId!==command.releaseId)throw Error();
  const verified=await read({p_variant_id:variantId});if(verified.error)throw Error();
  const page2=normalizeReleaseWorkspace(verified.data,variantId),latest=page2?.latest;
  if(latest?.release_id!==command.releaseId)throw Error();
  if(action==='stage'&&(latest.author_id!==auth.user.id||latest.revision_id!==command.revisionId||latest.release_reference!==command.reference||latest.disclosure_text!==command.disclosureText))throw Error();
  if(action==='withdraw'&&(page2.withdrawal?.actor_id!==auth.user.id||page2.withdrawal?.withdrawal_reference!==command.reference))throw Error();
  if(['release','reject'].includes(action)&&(page2.decision?.reviewer_id!==auth.user.id||page2.decision?.decision!==expected||page2.decision?.approval_reference!==command.reference))throw Error();
  return result(303,'recorded',variantId);
 }catch{return result(503,'uncertain',variantId);}
}
