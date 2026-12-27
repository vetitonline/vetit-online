// Offline staff-review handoff; no public directory authorization is produced.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {prepareDirectoryCandidates} from './directory-candidates.js';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const fail=(code,row)=>{throw new Error(row===undefined?`Directory review: ${code}.`:`Directory review row ${row}: ${code}.`);};
function validDate(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
 const d=new Date(v+'T00:00:00Z');
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
}
const checks=['sourceRights','publicBusinessContact','currentBusinessDetails','locationAndCategory'];
const rowKeys=['row','fingerprint','candidate','decision','checks','duplicateDisposition','note'];
const docKeys=['schemaVersion','scope','batchFingerprint','reviewerRef','reviewedOn','rows'];
function validatedBatch(batch){
 if(!exact(batch,['schemaVersion','asOf','scope','count','candidates'])||batch.schemaVersion!==1||batch.scope!=='private-research-only'||!Array.isArray(batch.candidates)||batch.count!==batch.candidates.length||batch.count<1||batch.count>500)fail('invalid prepared batch');
 // Reconstruct with the original allowlist. Compare the full normalized projection
 // including duplicate clues and non-public flags, not just the claimed hash.
 const input=batch.candidates.map(c=>({
  name:c?.name,category:c?.category,city:c?.city,state:c?.state,businessPhone:c?.businessPhone,website:c?.website,
  sourceUrl:c?.sourceUrl,sourceType:c?.sourceType,checkedOn:c?.checkedOn,reuseBasis:c?.reuseBasis,publicContactConfirmed:true
 }));
 let expected;
 try{expected=prepareDirectoryCandidates(input,{asOf:batch.asOf});}catch{fail('invalid prepared batch');}
 if(!isDeepStrictEqual(batch,expected))fail('invalid prepared batch');
 return expected;
}
export function createDirectoryReviewTemplate(batch){
 const canonical=validatedBatch(batch);
 return {schemaVersion:1,scope:'private-directory-review',batchFingerprint:hash(canonical),
  reviewerRef:null,reviewedOn:null,rows:canonical.candidates.map((candidate,index)=>({
   row:index+1,fingerprint:hash(candidate),candidate,decision:null,
   checks:Object.fromEntries(checks.map(key=>[key,false])),duplicateDisposition:null,note:''
  }))};
}
export function validateDirectoryReview(batch,review,{asOf}={}){
 const template=createDirectoryReviewTemplate(batch);
 if(!exact(review,docKeys)||review.schemaVersion!==1||review.scope!==template.scope||review.batchFingerprint!==template.batchFingerprint||
    !Array.isArray(review.rows)||review.rows.length!==template.rows.length)fail('batch or review mismatch');
 if(typeof review.reviewerRef!=='string'||!/^[-A-Za-z0-9_]{1,64}$/.test(review.reviewerRef))fail('reviewer reference required');
 if(!validDate(asOf)||!validDate(review.reviewedOn)||review.reviewedOn<batch.asOf||review.reviewedOn>asOf)fail('invalid review date');
 const decisions=review.rows.map((row,i)=>{
  const expected=template.rows[i],n=i+1;
  if(!exact(row,rowKeys)||row.row!==n||row.fingerprint!==expected.fingerprint||!isDeepStrictEqual(row.candidate,expected.candidate))fail('candidate mismatch',n);
  if(!['ready-for-staff-intake','hold','exclude'].includes(row.decision))fail('decision required',n);
  if(!exact(row.checks,checks)||checks.some(k=>typeof row.checks[k]!=='boolean'))fail('invalid checks',n);
  const note=row.note;
  if(typeof note!=='string'||note.length>500||/[\u0000-\u001f\u007f]/u.test(note)||!note.trim())fail('review note required',n);
  const duplicates=expected.candidate.possibleDuplicateRows.length>0;
  if(duplicates?!['distinct','duplicate','unresolved'].includes(row.duplicateDisposition):row.duplicateDisposition!=='none')fail('duplicate disposition required',n);
  if(row.decision==='ready-for-staff-intake'){
   if(!checks.every(k=>row.checks[k])||expected.candidate.sourceType==='directory-discovery'||expected.candidate.reuseBasis==='not-reviewed')fail('source and checks incomplete',n);
   if(duplicates&&row.duplicateDisposition!=='distinct')fail('duplicate unresolved',n);
  }
  if(row.duplicateDisposition==='duplicate'&&row.decision!=='exclude')fail('duplicate must be excluded',n);
  return {row:n,fingerprint:expected.fingerprint,decision:row.decision,checks:{...row.checks},duplicateDisposition:row.duplicateDisposition,note:note.trim()};
 });
 return {schemaVersion:1,scope:'private-reviewed-handoff',batchFingerprint:template.batchFingerprint,
  reviewerRef:review.reviewerRef,reviewedOn:review.reviewedOn,count:decisions.length,
  readyCount:decisions.filter(row=>row.decision==='ready-for-staff-intake').length,decisions,
  publicationApproved:false,bookingApproved:false,ownershipVerified:false};
}
