import {prepareDirectoryCandidates} from './directory-candidates.js';
import {projectDirectoryContactPage} from './directory-public.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hash=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const timestamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v));
const invalid=()=>{throw Error('Invalid directory release request or receipt.');};
const base=['action','expectedActor'];
const fields={'inspect-intake':[...base,'intakeId'],'inspect-release':[...base,'publicId'],
 release:[...base,'intakeId','expectedFingerprint','requestId','evidenceRef','checkedOn','sourceRights','contactCurrent','publicContact','removalReady','confirmed'],
 withdraw:[...base,'publicId','expectedReleaseRequestId','requestId','evidenceRef','reason','confirmed']};
export const directoryWithdrawalReasons=Object.freeze(['owner-request','incorrect-contact','source-rights','privacy','duplicate','stale','other-review']);
export function normalizeDirectoryReleaseCommand(input){
 const keys=typeof input?.action==='string'&&Object.hasOwn(fields,input.action)?fields[input.action]:null;
 if(!keys||!exact(input,keys)||!uuid(input.expectedActor))invalid();
 for(const k of ['intakeId','publicId','expectedReleaseRequestId','requestId','evidenceRef'])if(keys.includes(k)&&!uuid(input[k]))invalid();
 if(keys.includes('confirmed')&&input.confirmed!==true)invalid();
 if(input.action==='release'&&(!hash(input.expectedFingerprint)||!date(input.checkedOn)||!['sourceRights','contactCurrent','publicContact','removalReady'].every(k=>input[k]===true)))invalid();
 if(input.action==='withdraw'&&!directoryWithdrawalReasons.includes(input.reason))invalid();
 return Object.fromEntries(keys.map(k=>[k,input[k]]));
}
const candidateKeys=['name','category','city','state','countryCode','businessPhone','website','sourceUrl','sourceType','checkedOn','reuseBasis'];
function candidateProjection(value){
 if(!exact(value,candidateKeys)||!date(value.checkedOn)||!['business-website','business-provided','licensed-feed'].includes(value.sourceType)||!['business-authorised','license-reviewed'].includes(value.reuseBasis))invalid();
 const input=Object.fromEntries(candidateKeys.filter(k=>k!=='countryCode').map(k=>[k,value[k]]));
 const normalized=prepareDirectoryCandidates([{...input,publicContactConfirmed:true}],{asOf:value.checkedOn}).candidates[0];
 if(!candidateKeys.every(k=>normalized[k]===value[k]))invalid();
 return Object.fromEntries(candidateKeys.map(k=>[k,value[k]]));
}
export function projectDirectoryReleaseIntake(value,intakeId){
 if(!exact(value,['scope','requestId','savedBy','batchFingerprint','rowNumber','candidateFingerprint','candidate','savedAt','published','ownershipVerified','bookingEnabled'])||
 value.scope!=='private-intake-only'||value.requestId!==intakeId||!uuid(intakeId)||!uuid(value.savedBy)||!hash(value.batchFingerprint)||!hash(value.candidateFingerprint)||
 !Number.isInteger(value.rowNumber)||value.rowNumber<1||value.rowNumber>500||!timestamp(value.savedAt)||
 value.published!==false||value.ownershipVerified!==false||value.bookingEnabled!==false)invalid();
 return {intakeId,savedBy:value.savedBy,candidateFingerprint:value.candidateFingerprint,candidate:candidateProjection(value.candidate)};
}
export function projectDirectoryReleasePreview(value,intakeId){
 if(!exact(value,['intakeId','savedBy','candidateFingerprint','candidate'])||!uuid(intakeId)||value.intakeId!==intakeId||!uuid(value.savedBy)||!hash(value.candidateFingerprint))invalid();
 return {intakeId,savedBy:value.savedBy,candidateFingerprint:value.candidateFingerprint,candidate:candidateProjection(value.candidate)};
}
export function validateDirectoryReleaseCandidate(item,command){
 if(item.intakeId!==command.intakeId||item.savedBy===command.expectedActor||item.candidateFingerprint!==command.expectedFingerprint||command.checkedOn<item.candidate.checkedOn)invalid();
 const c=item.candidate;
 // Apply the same public safety contract before the immutable publication write.
 projectDirectoryContactPage({state:'available',hasMore:false,items:[{directoryId:item.intakeId,name:c.name,category:c.category,city:c.city,state:c.state,countryCode:c.countryCode,businessPhone:c.businessPhone,website:c.website,checkedOn:command.checkedOn,kind:'contact-only',providerVerified:false,bookingEnabled:false}]},{state:c.state,city:c.city,category:c.category,limit:1});
 return item;
}
const receiptKeys=['scope','publicId','intakeId','releaseRequestId','status','checkedOn','expiresAt','withdrawnAt','withdrawalRequestId','providerVerified','bookingEnabled','feesActivated'];
export function projectDirectoryReleaseReceipt(value,command){
 if(!exact(value,receiptKeys)||value.scope!=='contact-only-release'||!uuid(value.publicId)||!uuid(value.intakeId)||!uuid(value.releaseRequestId)||value.publicId===value.intakeId||value.publicId===value.releaseRequestId||
 !['released','expired','withdrawn'].includes(value.status)||!date(value.checkedOn)||!timestamp(value.expiresAt)||
 ['providerVerified','bookingEnabled','feesActivated'].some(k=>value[k]!==false)||
 (value.status==='withdrawn'?(!timestamp(value.withdrawnAt)||!uuid(value.withdrawalRequestId)):(value.withdrawnAt!==null||value.withdrawalRequestId!==null)))invalid();
 if(command.publicId!==undefined&&value.publicId!==command.publicId||command.action==='release'&&(value.intakeId!==command.intakeId||value.releaseRequestId!==command.requestId||value.checkedOn!==command.checkedOn)||
 command.action==='withdraw'&&(value.releaseRequestId!==command.expectedReleaseRequestId||value.status!=='withdrawn'||value.withdrawalRequestId!==command.requestId))invalid();
 return Object.fromEntries(receiptKeys.map(k=>[k,value[k]]));
}
