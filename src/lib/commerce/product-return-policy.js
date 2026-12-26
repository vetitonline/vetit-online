// Admin planning only. No public terms, claim rejection, refunds or checkout acceptance.
import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {isSameOriginFormMutation} from '../api/request-security.js';
import {returnCategorySignal} from './return-policy-screening.js';
export const returnPolicyRegistryEnabled=(origin,flag)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true';
export const isReturnPolicyAdmin=auth=>auth?.state==='authenticated'&&auth.user?.is_anonymous!==true&&[true,'true'].includes(auth.user?.app_metadata?.vetit_admin);
export const validPolicyUuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const token=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const ref=v=>typeof v==='string'&&/^[A-Z0-9][A-Z0-9._-]{2,63}$/.test(v);
const classifications=['ordinary_nonregulated','sealed_consumable','sensitive_health','restricted','unclassified'];
const lanes=['window','sealed_only','support_review'];
const decisions=['approved_candidate','rejected_candidate'];
const exactKeys=(p,keys)=>[...p.keys()].sort().join(',')===keys.split(',').sort().join(',');
const integer=(v,max)=>{
 if(v==='')return null;
 if(typeof v!=='string'||!/^[1-9][0-9]{0,15}$/.test(v)||!Number.isSafeInteger(Number(v))||Number(v)>max)throw Error('Invalid amount');
 return Number(v);
};
const invalid=()=>{throw Error('Invalid policy data');};
export function validatePolicyTerms(v,categorySlug){
 if(!v||!classifications.includes(v.classification)||!lanes.includes(v.changeMind)||typeof v.automationEnabled!=='boolean'||!ref(v.policyReference))invalid();
 const ordinary=v.classification==='ordinary_nonregulated'&&returnCategorySignal(categorySlug)==='ordinary_candidate';
 if(v.changeMind==='support_review'?v.windowDays!==null:!Number.isInteger(v.windowDays)||v.windowDays<1||v.windowDays>365)invalid();
 if(!ordinary&&v.changeMind!=='support_review'&&!(v.classification==='sealed_consumable'&&v.changeMind==='sealed_only'))invalid();
 if(v.automationEnabled?(!ordinary||v.changeMind!=='window'||!Number.isSafeInteger(v.autoLimitMinor)||v.autoLimitMinor<=0):v.autoLimitMinor!==null)invalid();
 return v;
}
export function normalizeReturnPolicyWorkspace(data,variantId){
 if(data?.state==='not_found')return null;
 if(data?.state!=='available'||!validPolicyUuid(variantId)||data.scope?.variantId!==variantId||![data.scope.listingId,data.scope.businessId,data.scope.categoryId].every(validPolicyUuid)||data.scope.marketCode!=='IN'||data.scope.currencyCode!=='INR'||typeof data.scope.categorySlug!=='string'||typeof data.scope.title!=='string'||typeof data.scope.sku!=='string'||!token(data.scopeToken)||typeof data.draftCurrent!=='boolean'||typeof data.candidateCurrent!=='boolean')invalid();
 const {latest,review}=data;
 if(latest!==null){
  if(!latest||latest.variant_id!==variantId||!validPolicyUuid(latest.revision_id)||latest.scope?.variantId!==variantId||!validPolicyUuid(latest.author_id)||!Number.isInteger(latest.revision_no)||latest.revision_no<1)invalid();
  validatePolicyTerms({classification:latest.classification,changeMind:latest.change_mind,windowDays:latest.window_days,automationEnabled:latest.automation_enabled,autoLimitMinor:latest.auto_limit_minor,policyReference:latest.policy_reference},latest.scope.categorySlug);
 }else if(review!==null||data.draftCurrent||data.candidateCurrent)invalid();
 if(review!==null&&(!latest||review?.revision_id!==latest.revision_id||!validPolicyUuid(review.reviewer_id)||review.reviewer_id===latest.author_id||!decisions.includes(review.decision)||!ref(review.review_reference)))invalid();
 if(data.candidateCurrent!==Boolean(data.draftCurrent&&review?.decision==='approved_candidate'))invalid();
 return data;
}
export async function submitReturnPolicyForm(request,auth,enabled,readBody,read,save,review){
 const result=(status,state,variantId=null)=>({status,state,variantId});
 if(!enabled)return result(404,'restricted');
 if(!isReturnPolicyAdmin(auth)||!isSameOriginFormMutation(request))return result(403,'restricted');
 if(request.method!=='POST'||new URL(request.url).searchParams.size||request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()!=='application/x-www-form-urlencoded')return result(400,'invalid');
 let raw;try{raw=await readBody(request,4096);}catch{return result(413,'invalid');}
 let p,variantId,scopeToken,revision,action,args,requestId,terms;
 try{
  p=new URLSearchParams(raw);action=p.get('action');
  const common='action,variantId,scopeToken,expectedRevision,expectedActor,confirmed';
  if(p.get('confirmed')!=='yes'||!exactKeys(p,common+(action==='draft'?',requestId,classification,changeMind,windowDays,automationEnabled,autoLimitMinor,policyReference':action==='review'?',decision,reviewReference':',unknown')))return result(400,'invalid');
  if(p.get('expectedActor')!==auth.user.id)return result(403,'restricted');
  variantId=p.get('variantId');scopeToken=p.get('scopeToken');revision=p.get('expectedRevision')||null;
  if(!validPolicyUuid(variantId)||!token(scopeToken)||(revision!==null&&!validPolicyUuid(revision)))invalid();
  args={p_variant_id:variantId,p_scope_token:scopeToken,p_expected_actor:auth.user.id};
  if(action==='draft'){
   requestId=p.get('requestId');
   if(!validPolicyUuid(requestId)||!['yes','no'].includes(p.get('automationEnabled')))invalid();
   terms={classification:p.get('classification'),changeMind:p.get('changeMind'),windowDays:integer(p.get('windowDays'),365),automationEnabled:p.get('automationEnabled')==='yes',autoLimitMinor:integer(p.get('autoLimitMinor'),Number.MAX_SAFE_INTEGER),policyReference:p.get('policyReference')};
  }else if(!revision||!decisions.includes(p.get('decision'))||!ref(p.get('reviewReference')))invalid();
 }catch{return result(400,'invalid');}
 try{
  const current=await read({p_variant_id:variantId});
  if(current.error)throw Error();
  const page=normalizeReturnPolicyWorkspace(current.data,variantId);
  // Reject an outdated page; no previously approved revision is silently reused.
  if(!page||page.scopeToken!==scopeToken||(page.latest?.revision_id??null)!==revision)return result(409,'conflict',variantId);
  let response;
  if(action==='draft'){
   try{validatePolicyTerms(terms,page.scope.categorySlug);}catch{return result(400,'invalid',variantId);}
   response=await save({...args,p_expected_revision:revision,p_request_id:requestId,p_classification:terms.classification,p_change_mind:terms.changeMind,p_window_days:terms.windowDays,p_automation_enabled:terms.automationEnabled,p_auto_limit_minor:terms.autoLimitMinor,p_policy_reference:terms.policyReference});
  }else{
   if(!page.draftCurrent||page.review||page.latest.author_id===auth.user.id)return result(409,'conflict',variantId);
   response=await review({...args,p_revision_id:revision,p_decision:p.get('decision'),p_review_reference:p.get('reviewReference')});
  }
  if(response.error)throw Error();
  const expected=action==='draft'?requestId:revision;
  if(response.data?.state==='conflict')return result(409,'conflict',variantId);
  if(response.data?.state==='restricted')return result(403,'restricted',variantId);
  if(response.data?.state==='invalid_request')return result(400,'invalid',variantId);
  if(response.data?.state!==(action==='draft'?'saved':'reviewed')||response.data?.revisionId!==expected)throw Error();
  const confirmed=await read({p_variant_id:variantId});
  if(confirmed.error)throw Error();
  const durable=normalizeReturnPolicyWorkspace(confirmed.data,variantId);
  if(!durable?.draftCurrent||durable.latest?.revision_id!==expected)throw Error();
  if(action==='draft'){
   const d=durable.latest;
   if(d.author_id!==auth.user.id||d.classification!==terms.classification||d.change_mind!==terms.changeMind||d.window_days!==terms.windowDays||d.automation_enabled!==terms.automationEnabled||d.auto_limit_minor!==terms.autoLimitMinor||d.policy_reference!==terms.policyReference)throw Error();
  }else if(durable.review?.reviewer_id!==auth.user.id||durable.review?.decision!==p.get('decision')||durable.review?.review_reference!==p.get('reviewReference'))throw Error();
  return result(303,'recorded',variantId);
 }catch{return result(503,'uncertain',variantId);}
}
