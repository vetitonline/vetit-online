import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareDirectoryCandidates} from '../src/lib/services/directory-candidates.js';
import {createDirectoryReviewTemplate,validateDirectoryReview} from '../src/lib/services/directory-review.server.js';
import {mkdtemp,readFile,writeFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const asOf='2026-12-27';
const candidate=(changes={})=>({name:'Synthetic clinic',category:'veterinary-clinic',city:'Chennai',state:'Tamil Nadu',businessPhone:'+91 11111 11111',sourceUrl:'https://test.invalid/contact',sourceType:'business-website',checkedOn:asOf,publicContactConfirmed:true,reuseBasis:'business-authorised',...changes});
const prepared=(...rows)=>prepareDirectoryCandidates(rows,{asOf});
function reviewFor(batch){
 const doc=createDirectoryReviewTemplate(batch);
 doc.reviewerRef='TEST_STAFF';doc.reviewedOn=asOf;
 for(const row of doc.rows){row.decision='ready-for-staff-intake';row.checks=Object.fromEntries(Object.keys(row.checks).map(k=>[k,true]));row.duplicateDisposition=row.candidate.possibleDuplicateRows.length?'distinct':'none';row.note='Synthetic review.';}
 return doc;
}
test('prepared directory template is bound to exact reviewed batch; returned review remains private and unapproved',()=>{
 const batch=prepared(candidate());
 const template=createDirectoryReviewTemplate(batch);
 assert.equal(template.rows[0].decision,null);assert.equal(template.rows[0].fingerprint.length,64);assert.ok(Object.values(template.rows[0].checks).every(v=>v===false));
 const result=validateDirectoryReview(batch,reviewFor(batch),{asOf});
 assert.equal(result.readyCount,1);assert.equal(result.publicationApproved,false);assert.equal(result.bookingApproved,false);assert.equal(result.ownershipVerified,false);
 assert.doesNotMatch(JSON.stringify(result),/Synthetic clinic|11111|https:\/\/test/);
});
test('directory review rejects changed contacts, changed source, forged approval, duplicate/reordered rows and missing decisions',()=>{
 const batch=prepared(candidate(),candidate({name:'Synthetic groomer',category:'grooming',businessPhone:'+91 22222 22222',sourceUrl:'https://other.invalid/'}));
 for(const edit of [
  r=>{r.rows[0].candidate.businessPhone='+913333333333';},r=>{r.rows[0].candidate.sourceUrl='https://other.invalid/';},r=>{r.publicationApproved=true;},r=>{r.rows.reverse();},r=>{r.rows[1]=r.rows[0];},r=>{r.rows[0].decision=null;},r=>{r.rows[0].candidate.possibleDuplicateRows=[2];}
 ]){const review=reviewFor(batch);edit(review);assert.throws(()=>validateDirectoryReview(batch,review,{asOf}),/Directory review/);}
 const changed=prepared(candidate({sourceUrl:'https://changed.invalid/'}),candidate({name:'Synthetic groomer',category:'grooming',businessPhone:'+91 22222 22222',sourceUrl:'https://other.invalid/'}));
 assert.throws(()=>validateDirectoryReview(changed,reviewFor(batch),{asOf}),/mismatch/);
 const forged=structuredClone(batch);forged.candidates[0].published=true;assert.throws(()=>createDirectoryReviewTemplate(forged),/invalid prepared batch/);
});
test('directory review requires explicit source and duplicate dispositions; unreviewed research can only be held or excluded',()=>{
 const batch=prepared(candidate({sourceType:'directory-discovery',reuseBasis:'not-reviewed'}),candidate({name:'Synthetic branch'}));
 const review=reviewFor(batch);
 assert.throws(()=>validateDirectoryReview(batch,review,{asOf}),/source and checks incomplete/);
 review.rows[0].decision='hold';review.rows[0].duplicateDisposition='unresolved';
 review.rows[1].duplicateDisposition='unresolved';
 assert.throws(()=>validateDirectoryReview(batch,review,{asOf}),/duplicate unresolved/);
 review.rows[1].duplicateDisposition='duplicate';
 assert.throws(()=>validateDirectoryReview(batch,review,{asOf}),/duplicate/);
 review.rows[1].decision='exclude';
 assert.equal(validateDirectoryReview(batch,review,{asOf}).readyCount,0);
 const single=prepared(candidate()),fresh=reviewFor(single);fresh.rows[0].checks.publicBusinessContact=false;
 assert.throws(()=>validateDirectoryReview(single,fresh,{asOf}),/checks incomplete/);
 fresh.rows[0].decision='hold';fresh.reviewedOn='2026-12-26';assert.throws(()=>validateDirectoryReview(single,fresh,{asOf}),/review date/);
});
test('offline directory review CLI creates exclusive private template and receipt; invalid return cannot create receipt',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'vetit-directory-review-'));
 try {
  const batch=prepared(candidate()),input=join(dir,'batch.json'),template=join(dir,'template.json'),result=join(dir,'result.json'),invalid=join(dir,'invalid.json');
  await writeFile(input,JSON.stringify(batch));
  const run=(...args)=>spawnSync(process.execPath,['scripts/review-service-directory.mjs',...args],{encoding:'utf8'});
  const t=run('template',input,template);assert.equal(t.status,0,t.stderr);assert.equal(JSON.parse(await readFile(template,'utf8')).rows[0].decision,null);
  assert.equal(run('template',input,template).status,1);
  assert.equal(run('validate',input,template,invalid,asOf).status,1);await assert.rejects(stat(invalid),{code:'ENOENT'});
  await writeFile(template,JSON.stringify(reviewFor(batch)));
  const v=run('validate',input,template,result,asOf);assert.equal(v.status,0,v.stderr);assert.match(v.stdout,/ready for staff intake only/);assert.doesNotMatch(v.stdout,/Synthetic clinic|11111/);
  assert.equal(JSON.parse(await readFile(result,'utf8')).publicationApproved,false);
  if(process.platform!=='win32')assert.equal((await stat(result)).mode&0o777,0o600);
  assert.equal(run('validate',input,template,result,asOf).status,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
