import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {INDIAN_LANGUAGE_CODES} from '../src/lib/i18n/locales.js';
import {selectableMarketLanguage} from '../src/lib/i18n/language-preference.js';
import {createTranslationReviewUnit,requiredTranslationReviewRoles,translationReviewPayload,verifyTranslationMemory,checkoutTranslationUnits,createCheckoutTranslationReviewPlan,translationReviewInventory} from '../scripts/translation-review-memory.mjs';

// Synthetic keys and signatures exercise the contract only. They establish
// no actual reviewer identity, qualification, translation quality or release.
function reviewer(role,unit,id=role,principalId=id,pair=generateKeyPairSync('ed25519')){
 return {privateKey:pair.privateKey,trust:{reviewerId:id,principalId,active:true,roles:[role],markets:[unit.market],languageTags:[unit.languageTag],publicKey:pair.publicKey.export({type:'spki',format:'pem'}).toString()}};
}
function signed(unit,reviewedText,reviewers){
 return {segmentId:unit.segmentId,fingerprint:unit.fingerprint,reviewedText,receipts:reviewers.map(({trust,privateKey})=>{
  const role=trust.roles[0];return {reviewerId:trust.reviewerId,role,signature:sign(null,Buffer.from(translationReviewPayload(unit,reviewedText,trust.reviewerId,role)),privateKey).toString('base64')};
 })};
}
const sample=()=>checkoutTranslationUnits('ta').find(({unit})=>unit.key==='caution');
test('all pending India languages get exact source and no automatic activation',()=>{
 let draftCount=0,missingCount=0;
 for(const language of INDIAN_LANGUAGE_CODES.filter(code=>!['en','hi'].includes(code))){
  const plan=createCheckoutTranslationReviewPlan(language);
  assert.deepEqual(plan.counts,{total:52,pending:52,reusable:0});assert.equal(plan.market,'IN');
  assert.equal(new Set(plan.pending.map(row=>row.unit.segmentId)).size,52);
  assert.equal(plan.customerActivation,false);assert.equal(selectableMarketLanguage(language),null);
  for(const row of plan.pending){
   assert.equal(row.unit.sourceSha256.length,64);assert.equal(row.unit.fingerprint.length,64);assert.deepEqual(row.unit.requiredRoles,['language','payment']);
   if(row.draft!==null){draftCount++;assert.equal(row.reason,'draft_needs_review');}else{missingCount++;assert.equal(row.reason,'translation_missing');}
  }
 }
 assert.equal(draftCount,780);assert.equal(missingCount,312);
 for(const language of ['en','hi','ja','invalid'])assert.throws(()=>createCheckoutTranslationReviewPlan(language));
});
test('verified unchanged text is reused for just that segment and cannot enable the language',()=>{
 const {unit,draft}=sample();const reviewers=[reviewer('language',unit),reviewer('payment',unit)];
 const memory=signed(unit,draft,reviewers),trust=reviewers.map(r=>r.trust);
 assert.equal(verifyTranslationMemory(unit,memory,trust),true);
 const plan=createCheckoutTranslationReviewPlan('ta',{memory:[memory],trustedReviewers:trust});
 assert.deepEqual(plan.counts,{total:52,pending:51,reusable:1});
 assert.deepEqual(plan.reusable,[{segmentId:unit.segmentId,fingerprint:unit.fingerprint}]);
 assert.ok(!plan.pending.some(row=>row.unit.segmentId===unit.segmentId));assert.equal(plan.customerActivation,false);assert.equal(selectableMarketLanguage('ta'),null);
 assert.doesNotMatch(JSON.stringify(plan),/BEGIN PUBLIC KEY|reviewerId|signature/);
 // An unrelated source change cannot invalidate all unchanged segments.
 const other=checkoutTranslationUnits('ta').find(row=>row.unit.segmentId!==unit.segmentId);
 const changed=createTranslationReviewUnit({...other.unit,source:other.unit.source+' Updated.'});
 assert.notEqual(changed.fingerprint,other.unit.fingerprint);
 assert.equal(verifyTranslationMemory(unit,memory,trust),true);
});
test('edited source, review note, version context, market, script or risk requires fresh review',()=>{
 const {unit,draft}=sample();const reviewers=[reviewer('language',unit),reviewer('payment',unit)],memory=signed(unit,draft,reviewers),trust=reviewers.map(r=>r.trust);
 for(const change of [{source:unit.source+' Updated.'},{reviewNote:'Updated safety note.'},{context:unit.context+' v2'},{market:'GB'},{languageTag:'ta-latn'},{risk:'legal'}]){
  const revised=createTranslationReviewUnit({...unit,...change});
  assert.notEqual(revised.fingerprint,unit.fingerprint);assert.equal(verifyTranslationMemory(revised,memory,trust),false);
 }
 assert.equal(verifyTranslationMemory({...unit,risk:'general',requiredRoles:['language']},memory,trust),false);
 const plan=createCheckoutTranslationReviewPlan('ta',{memory:[{...memory,fingerprint:'0'.repeat(64)}],trustedReviewers:trust});
 assert.equal(plan.pending.find(row=>row.unit.segmentId===unit.segmentId).reason,'source_or_context_changed');
});
test('text tampering, missing, altered or revoked signatures cannot be reused',()=>{
 const {unit,draft}=sample();const reviewers=[reviewer('language',unit),reviewer('payment',unit)],memory=signed(unit,draft,reviewers),trust=reviewers.map(r=>r.trust);
 for(const row of [
  {...memory,reviewedText:draft+' அ'}, {...memory,reviewedText:'English'}, {...memory,approved:true},
  {...memory,receipts:memory.receipts.slice(0,1)}, {...memory,receipts:[memory.receipts[0],memory.receipts[0]]},
  {...memory,receipts:[{...memory.receipts[0],signature:'A'.repeat(88)},memory.receipts[1]]}
 ])assert.equal(verifyTranslationMemory(unit,row,trust),false);
 for(const registry of [[],[trust[0]], [{...trust[0],active:false},trust[1]],[{...trust[0],markets:['GB']},trust[1]],
  [{...trust[0],languageTags:['hi-deva']},trust[1]],[{...trust[0],roles:['payment']},trust[1]],[trust[0],trust[0],trust[1]]])
  assert.equal(verifyTranslationMemory(unit,memory,registry),false);
 assert.throws(()=>createCheckoutTranslationReviewPlan('ta',{memory:[memory,memory],trustedReviewers:trust}),/Duplicate/);
 const rejected=createCheckoutTranslationReviewPlan('ta',{memory:[memory],trustedReviewers:[]});
 assert.equal(rejected.pending.find(row=>row.unit.segmentId===unit.segmentId).reason,'review_missing_or_invalid');
});
test('legal and veterinary units require qualified-role separation; one principal or key cannot satisfy both',()=>{
 for(const [risk,specialist] of [['legal','legal'],['veterinary','veterinary'],['payment','payment']]){
  const unit=createTranslationReviewUnit({market:'IN',languageTag:'ta-taml',namespace:'review.fixture',key:'example',source:'Synthetic review test only.',risk,context:'fixture-v1'});
  assert.deepEqual(requiredTranslationReviewRoles(risk),['language',specialist]);
  const text='தமிழ்';const language=reviewer('language',unit),expert=reviewer(specialist,unit);
  assert.equal(verifyTranslationMemory(unit,signed(unit,text,[language,expert]),[language.trust,expert.trust]),true);
  const samePerson=reviewer(specialist,unit,'second-id',language.trust.principalId);
  assert.equal(verifyTranslationMemory(unit,signed(unit,text,[language,samePerson]),[language.trust,samePerson.trust]),false);
  const pair=generateKeyPairSync('ed25519'),alias1=reviewer('language',unit,'first','person-1',pair),alias2=reviewer(specialist,unit,'second','person-2',pair);
  assert.equal(verifyTranslationMemory(unit,signed(unit,text,[alias1,alias2]),[alias1.trust,alias2.trust]),false);
 }
 assert.deepEqual(requiredTranslationReviewRoles('general'),['language']);assert.throws(()=>requiredTranslationReviewRoles('unknown'));
});
test('local CLI reads separate memory and operator trust file; no returned text or release approval',()=>{
 const {unit,draft}=sample();const reviewers=[reviewer('language',unit),reviewer('payment',unit)],memory=signed(unit,draft,reviewers);
 const dir=mkdtempSync(join(tmpdir(),'vetit-translation-')),mem=join(dir,'memory.json'),trust=join(dir,'trusted.json');
 try{
  writeFileSync(mem,JSON.stringify([memory]));writeFileSync(trust,JSON.stringify(reviewers.map(r=>r.trust)));
  const script='scripts/translation-review-memory.mjs';
  const response=JSON.parse(execFileSync(process.execPath,[script,'--plan','ta','--memory',mem,'--trusted',trust],{encoding:'utf8'}));
  assert.equal(response.counts.reusable,1);assert.equal(response.customerActivation,false);
  assert.doesNotMatch(JSON.stringify(response.reusable),/reviewedText|signature|reviewerId/);
  assert.notEqual(spawnSync(process.execPath,[script,'--plan','ta','--memory',mem]).status,0);
  assert.notEqual(spawnSync(process.execPath,[script,'--plan','ja']).status,0);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('legal source inventory blocks translation while the ten English policy drafts await approval',()=>{
 const inventory=translationReviewInventory();
 assert.equal(inventory.legalSources.length,10);
 assert.equal(inventory.checkout.length,21);
 assert.ok(inventory.legalSources.every(x=>x.status==='english_source_requires_approval'&&!x.translationReady&&x.sourceSha256.length===64));
 assert.deepEqual(inventory.legalSources.find(x=>x.id==='privacy').requiredRoles,['language','legal']);
 assert.deepEqual(inventory.legalSources.find(x=>x.id==='animal-care').requiredRoles,['language','legal','veterinary']);
 assert.deepEqual(inventory.legalSources.find(x=>x.id==='provider-terms').requiredRoles,['language','legal','veterinary']);
 assert.equal(inventory.customerActivation,false);
 assert.doesNotMatch(JSON.stringify(inventory),/paragraphs|reviewedText|BEGIN PUBLIC KEY/);
});
