import {isSellerUuid} from './validation.js';
import {SellerOnboardingError} from './onboarding.js';
import {providerTypes} from './provider-setup.js';
const fail=(status=503,message='Provider activation could not be confirmed.')=>{throw new SellerOnboardingError(status,message);};
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=(v,status=503)=>isSellerUuid(v)?v.toLowerCase():fail(status);
const revision=(v,status=503)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)?v:fail(status);
const str=(v,max,min=0)=>typeof v==='string'&&v.length>=min&&v.length<=max?v:fail();
const date=v=>typeof v==='string'&&v.length<=50&&/^\d{4}-\d\d-\d\dT/.test(v)&&Number.isFinite(Date.parse(v))?v:fail();
const coordinate=(v,max)=>v===null||typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=max?v:fail();
const bool=v=>typeof v==='boolean'?v:fail();
export const activationBlockers={
 BUSINESS_NOT_VERIFIED:'Complete seller business verification',
 MARKET_UNAVAILABLE:'India market is unavailable',
 PROFILE_REVIEW_REQUIRED:'Provider profile requires manual review',
 LOCATION_REVIEW_REQUIRED:'Review the private India location',
 EXISTING_SERVICE_REVIEW_REQUIRED:'Existing service submissions require manual review',
 DETAILS_CHANGED:'Provider details changed; request a fresh review'
};
export const activationChecks=['credentials','location','profile'];
export const activationCheckLabels={credentials:'Provider credentials',location:'Business location',profile:'Public profile'};
const blockers=v=>{
 if(!Array.isArray(v)||v.length>6||new Set(v).size!==v.length||v.some(k=>!Object.hasOwn(activationBlockers,k)))fail();
 return [...v];
};
export function projectActivationDetails(v){
 if(!record(v)||!providerTypes.includes(v.providerType)||!['individual','company','clinic','farm','service_provider','other'].includes(v.businessType)||v.countryCode!=='IN')fail();
 const latitude=coordinate(v.latitude,90),longitude=coordinate(v.longitude,180);
 if((latitude===null)!==(longitude===null))fail();
 return{businessId:id(v.businessId),businessName:str(v.businessName,160,1),businessType:v.businessType,providerType:v.providerType,biography:str(v.biography,1200),contactEmail:str(v.contactEmail,254),contactPhone:str(v.contactPhone,80),locationId:id(v.locationId),addressLine1:str(v.addressLine1,180),addressLine2:str(v.addressLine2,180),locality:str(v.locality,100),city:str(v.city,100),stateRegion:str(v.stateRegion,100),postalCode:str(v.postalCode,20),countryCode:v.countryCode,latitude,longitude,timezone:str(v.timezone,80)};
}
function projectCase(v,reviewerScope){
 if(!record(v)||!['pending','approved','rejected'].includes(v.state)||!record(v.checks))fail();
 const checks={};
 for(const key of activationChecks){
  const e=v.checks[key];
  if(!record(e)||!['missing','expired','passed','failed','uncertain','unavailable'].includes(e.status))fail();
  if(e.status==='missing'){if(e.id!==null||e.expiresAt!==null)fail();checks[key]={status:'missing',id:null,expiresAt:null};}
  else checks[key]={status:e.status,id:id(e.id),expiresAt:date(e.expiresAt)};
 }
 const requestedAt=date(v.requestedAt),decidedAt=v.decidedAt===null?null:date(v.decidedAt),reason=str(v.reason,1000),reasons=blockers(v.blockers),canApprove=bool(v.canApprove);
 if(v.state==='pending'&&(decidedAt!==null||reason)||v.state!=='pending'&&(!decidedAt||Date.parse(decidedAt)<Date.parse(requestedAt))||v.state==='rejected'&&!reason.trim())fail();
 // Evidence is necessary but not sufficient for staff approval: the scoped
 // database projection can also withhold publication authority. The owner
 // projection remains an exact evidence/status contract.
 const evidenceReady=v.state==='pending'&&reasons.length===0&&activationChecks.every(k=>checks[k].status==='passed');
 if(canApprove&&!evidenceReady||!reviewerScope&&canApprove!==evidenceReady)fail();
 return{requestId:id(v.requestId),state:v.state,requestedAt,decidedAt,reason,details:projectActivationDetails(v.details),revision:revision(v.revision),decisionRevision:revision(v.decisionRevision),checks,blockers:reasons,canApprove};
}
export const projectActivationCase=v=>projectCase(v,false);
export const projectReviewerActivationCase=v=>projectCase(v,true);
export function isActivationApprovalPermissionLimited(v){
 const c=projectReviewerActivationCase(v);
 return c.state==='pending'&&!c.canApprove&&!c.blockers.length&&activationChecks.every(k=>c.checks[k].status==='passed');
}
export function projectOwnerActivation(v){
 if(!record(v)||!['setup_required','manual_review','available'].includes(v.state))fail();
 const businessId=v.businessId===null?null:id(v.businessId);
 if(v.state!=='available')return{state:v.state,businessId};
 if(!businessId||!['draft','published','suspended'].includes(v.profileStatus)||!['not_required','pending','verified','rejected'].includes(v.credentialStatus))fail();
 const details=projectActivationDetails(v.details),rev=revision(v.revision),reasons=blockers(v.blockers),canRequest=bool(v.canRequest),locationPublic=bool(v.locationPublic);
 const request=v.request===null?null:projectActivationCase(v.request);
 if(details.businessId!==businessId||request&&request.details.businessId!==businessId)fail();
 if(canRequest&&(v.profileStatus!=='draft'||!['pending','rejected'].includes(v.credentialStatus)||locationPublic||reasons.length||request&&request.state!=='rejected'))fail();
 return{state:'available',businessId,details,revision:rev,profileStatus:v.profileStatus,credentialStatus:v.credentialStatus,locationPublic,blockers:reasons,canRequest,request};
}
export function projectActivationQueue(v){
 if(!record(v)||!Array.isArray(v.items)||v.items.length>50||typeof v.hasMore!=='boolean'||v.hasMore&&v.items.length!==50)fail();
 const items=v.items.map(projectReviewerActivationCase);
 if(items.some(c=>c.state!=='pending')||new Set(items.map(c=>c.requestId)).size!==items.length)fail();
 return{items,hasMore:v.hasMore};
}
export function normalizeActivationCommand(v){
 if(!record(v))fail(400);
 const expectedRevision=revision(v.expectedRevision,400);
 if(v.action==='request'){
  if(Object.keys(v).some(k=>!['action','businessId','locationId','expectedRevision','consent'].includes(k))||v.consent!==true)fail(400,'Explicit publication consent is required.');
  return{action:'request',businessId:id(v.businessId,400),locationId:id(v.locationId,400),expectedRevision,consent:true};
 }
 if(!['approve','reject'].includes(v.action)||Object.keys(v).some(k=>!['action','requestId','expectedRevision','reason'].includes(k))||typeof v.reason!=='string'||v.reason.length>1000||/[\u0000-\u0009\u000b-\u001f\u007f]/.test(v.reason)||v.action==='reject'&&!v.reason.trim())fail(400,'Enter a valid decision and reason.');
 return{action:v.action,requestId:id(v.requestId,400),expectedRevision,reason:v.reason.trim()};
}
export function validateActivationCommand(input,current){
 const c=normalizeActivationCommand(input);
 if(c.action==='request'){
  const v=projectOwnerActivation(current);
  if(v.state!=='available'||v.businessId!==c.businessId)fail(403);
  if(v.details.locationId!==c.locationId||v.revision!==c.expectedRevision)fail(409);
  if(!v.canRequest)fail(422);
 }else{
  const v=projectReviewerActivationCase(current);
  if(v.requestId!==c.requestId||v.decisionRevision!==c.expectedRevision||v.state!=='pending')fail(409);
  if(c.action==='approve'&&!v.canApprove)fail(422);
 }
 return c;
}
export function projectActivationReceipt(v,command){
 const c=normalizeActivationCommand(command);
 if(c.action==='request'){
  const d=projectOwnerActivation(v),r=d.request;
  if(d.state!=='available'||d.businessId!==c.businessId||d.details.locationId!==c.locationId||d.revision!==c.expectedRevision||d.canRequest||d.profileStatus!=='draft'||d.locationPublic||r?.state!=='pending'||r.revision!==c.expectedRevision||r.details.locationId!==c.locationId||JSON.stringify(r.details)!==JSON.stringify(d.details))fail();
  return d;
 }
 const d=projectReviewerActivationCase(v);
 if(d.requestId!==c.requestId||d.decisionRevision===c.expectedRevision||d.state!==(c.action==='approve'?'approved':'rejected')||d.reason!==c.reason||d.canApprove)fail();
 return d;
}
export function parseActivationView(params){
 if(params.size===0)return{kind:'owner'};
 if(params.size===1&&params.get('view')==='queue')return{kind:'queue'};
 if(params.size===2&&params.get('view')==='case'&&isSellerUuid(params.get('request')))return{kind:'case',requestId:params.get('request').toLowerCase()};
 fail(400,'Invalid provider activation view.');
}
export function activationViewQuery(view){
 if(view?.kind==='owner')return '';
 if(view?.kind==='queue')return '?view=queue';
 if(view?.kind==='case')return '?view=case&request='+id(view.requestId,400);
 fail(400);
}
/** The exact business-facing fields previewed before consent or staff decision. */
export function activationDetailLines(input){
 const d=projectActivationDetails(input);
 return [
  ['Business',d.businessName],['Business type',d.businessType],['Provider type',d.providerType.replaceAll('_',' ')],
  ['Description',d.biography||'Not provided'],['Contact email',d.contactEmail||'Not provided'],['Contact phone',d.contactPhone||'Not provided'],
  ['Address',[d.addressLine1,d.addressLine2,d.locality,d.city,d.stateRegion,d.postalCode,d.countryCode].filter(Boolean).join(', ')],
  ['Map coordinates',d.latitude===null?'Not provided':d.latitude+', '+d.longitude],['Time zone',d.timezone||'Not provided']
 ];
}
