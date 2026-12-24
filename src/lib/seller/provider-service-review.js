import {isSellerUuid} from './validation.js';
import {SellerOnboardingError} from './onboarding.js';
const fail=(status=503,message='Service review could not be confirmed.')=>{throw new SellerOnboardingError(status,message);};
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const id=v=>isSellerUuid(v)?v.toLowerCase():fail(400);
const revision=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const actions=['submit_review','resume_corrections'];
const statuses=['draft','submitted','published','rejected'];
const caseStates=['pending','screened','eligible','approved','rejected','corrections','escalated','blocked'];
export const serviceReviewBlockers={SELLER_NOT_VERIFIED:'Complete business verification',PROVIDER_ACTIVATION_REQUIRED:'Complete provider activation and location review',POLICY_UNAVAILABLE:'Review policy is not configured',PROHIBITED:'This service category cannot be submitted',SERVICE_DETAILS_REQUIRED:'Complete eligible private service details',IMAGES_REQUIRED:'Upload all reserved photos (at least one)'};
export const isServiceReviewAction=v=>object(v)&&Object.hasOwn(v,'action');
export function projectServiceReview(v){
 if(!object(v)||!isSellerUuid(v.listingId)||typeof v.title!=='string'||v.title.length<1||v.title.length>160||!statuses.includes(v.status)
  ||!(v.revision===null||revision(v.revision))||typeof v.canSubmit!=='boolean'||typeof v.canResume!=='boolean'||typeof v.caseCurrent!=='boolean'
  ||!Array.isArray(v.blockers)||v.blockers.length>6||new Set(v.blockers).size!==v.blockers.length||v.blockers.some(k=>!Object.hasOwn(serviceReviewBlockers,k))
  ||!Array.isArray(v.caseReasons)||v.caseReasons.length>30||v.caseReasons.some(r=>typeof r!=='string'||!/^[A-Z][A-Z0-9_]{1,63}$/.test(r))||typeof v.correction!=='string'||v.correction.length>1000)fail();
 if(v.caseId===null){if(v.caseState!==null||v.caseVersion!==null||v.caseCurrent||v.correction||v.caseReasons.length)fail();}
 else if(!isSellerUuid(v.caseId)||!caseStates.includes(v.caseState)||!Number.isSafeInteger(v.caseVersion)||v.caseVersion<1||v.caseState!=='corrections'&&v.correction)fail();
 if(v.canSubmit&&(v.status!=='draft'||!revision(v.revision)||v.caseCurrent||v.blockers.length)||v.canResume&&(v.status!=='rejected'||!revision(v.revision)||!v.caseCurrent||v.caseState!=='corrections'||v.blockers.length)
  ||v.revision!==null&&!(v.status==='draft'&&!v.caseCurrent||v.canResume))fail();
 return{listingId:id(v.listingId),title:v.title,status:v.status,revision:v.revision,blockers:[...v.blockers],canSubmit:v.canSubmit,canResume:v.canResume,caseId:v.caseId===null?null:id(v.caseId),caseState:v.caseState,caseVersion:v.caseVersion,caseCurrent:v.caseCurrent,caseReasons:[...v.caseReasons],correction:v.correction};
}
export function projectServiceReviews(v){
 if(!Array.isArray(v)||v.length>100)fail();
 const rows=v.map(projectServiceReview);if(new Set(rows.map(r=>r.listingId)).size!==rows.length)fail();return rows;
}
export function normalizeServiceReviewAction(v){
 if(!object(v)||Object.keys(v).some(k=>!['action','businessId','listingId','expectedRevision'].includes(k))||!actions.includes(v.action)||!revision(v.expectedRevision))fail(400,'Refresh the service review before continuing.');
 return{action:v.action,businessId:id(v.businessId),listingId:id(v.listingId),expectedRevision:v.expectedRevision};
}
export function validateServiceReviewAction(v,w){
 const command=normalizeServiceReviewAction(v);
 if(w?.state!=='ready'||w.business?.id!==command.businessId)fail(403);
 const item=w.services.find(s=>s.id===command.listingId),review=item?.review;
 if(!review||projectServiceReview(review).revision!==command.expectedRevision||review.listingId!==command.listingId)fail(409,'Service review changed. Refresh before continuing.');
 if(command.action==='submit_review'?!review.canSubmit:!review.canResume)fail(422,'Service review requirements are incomplete.');
 return command;
}
export function projectServiceReviewReceipt(v,command){
 const d=normalizeServiceReviewAction(command);
 if(!object(v)||v.apiVersion!==1||v.action!==d.action||v.businessId!==d.businessId)fail();
 const review=projectServiceReview(v.review);
 if(review.listingId!==d.listingId||review.caseId===null||review.revision===d.expectedRevision||
  (d.action==='submit_review'?(review.status!=='submitted'||review.caseState!=='pending'||!review.caseCurrent||review.canResume||review.canSubmit):
  (review.status!=='draft'||review.caseState!=='corrections'||review.caseCurrent||review.canResume||!review.revision)))fail();
 return{apiVersion:1,action:d.action,businessId:d.businessId,review};
}
