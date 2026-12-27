import test from 'node:test';import assert from 'node:assert/strict';
import {CHECKOUT_LANGUAGE_CODES,resolveCheckoutUiLocale} from '../src/lib/i18n/checkout-locales.js';
import {checkoutLanguageReview} from '../src/lib/i18n/checkout-language-review.js';
import {RECOVERY_DRAFT_KEYS,recoveryDrafts} from '../src/lib/i18n/checkout-recovery-drafts.js';
import {checkoutStatusPanelModel} from '../src/lib/commerce/checkout-status-panel.js';
import {payablePolicyPanelModel} from '../src/lib/commerce/payable-policy-panel.js';
test('all 22 scheduled languages plus English explicitly tracked per surface; draft is not approved',()=>{
 const rows=checkoutLanguageReview();assert.equal(rows.length,23);assert.deepEqual(rows.map(x=>x.code),CHECKOUT_LANGUAGE_CODES);assert.equal(new Set(rows.map(x=>x.code)).size,23);
 assert.equal(rows.filter(x=>x.recovery==='existing_copy').length,2);assert.equal(rows.filter(x=>x.recovery==='draft_needs_review').length,15);assert.equal(rows.filter(x=>x.recovery==='missing').length,6);
 assert.equal(rows.filter(x=>x.consent==='draft_needs_review').length,15);assert.equal(rows.filter(x=>x.consent==='missing').length,6);assert.ok(rows.every(x=>x.legalDisclosure==='separate_release_review_required'));
});
test('fifteen complete translation candidates retain every status and the warning; reviewed activation remains separate',()=>{
 for(const [tag,copy] of Object.entries(recoveryDrafts)){
  assert.deepEqual(Object.keys(copy),RECOVERY_DRAFT_KEYS);assert.ok(Object.values(copy).every(x=>typeof x==='string'&&x.trim()&&/[^\x00-\x7F]/.test(x)));
  assert.ok(CHECKOUT_LANGUAGE_CODES.includes(tag.split('-')[0]));
  assert.equal(resolveCheckoutUiLocale(tag,'recovery').language,'en');
  assert.equal(resolveCheckoutUiLocale(tag,'consent').language,'en');
 }
});
test('shared panels use region-aware Hindi and clearly announce English fallback for every unavailable language',()=>{
 for(const code of CHECKOUT_LANGUAGE_CODES){
  const expected=code==='hi'?'hi':'en';
  for(const model of [checkoutStatusPanelModel({phase:'recovery_required'},code),payablePolicyPanelModel(undefined,code)]){
   assert.equal(model.language,expected);assert.equal(model.direction,'ltr');
   assert.equal(!!model.fallbackNotice,!['en','hi'].includes(code));
  }
 }
 assert.equal(checkoutStatusPanelModel({phase:'idle'},'hi-IN').language,'hi');
 assert.equal(payablePolicyPanelModel(undefined,'hi-IN').language,'hi');
 for(const tag of ['pa-PK','ur-Arab-IN','ks-Deva-IN','ta-IN','invalid','zh-Hant']){
  const model=checkoutStatusPanelModel({phase:'not_recorded'},tag);assert.equal(model.language,'en');assert.equal(model.direction,'ltr');assert.ok(model.fallbackNotice);assert.match(model.status,/does not confirm/);
 }
});

import {createCheckoutLanguagePacket,buildTranslationReviewSurface} from '../scripts/export-checkout-language-review.mjs';
import {createHash} from 'node:crypto';
test('review packets enumerate exact current copy, script, source hashes and absent drafts without exposing policy text',()=>{
 for(const code of CHECKOUT_LANGUAGE_CODES){
  const packet=createCheckoutLanguagePacket(code);
  assert.equal(packet.version,2);assert.equal(packet.language,code);assert.equal(packet.scriptSelectionNeedsReview,true);
  assert.equal(packet.recovery.entries.length,12);assert.ok(packet.consent.entries.length>20);
  for(const surface of [packet.recovery,packet.consent,packet.admission,packet.preparation]){
   for(const entry of surface.entries)assert.equal(entry.sourceSha256,createHash('sha256').update(entry.source).digest('hex'));
   assert.match(surface.sourceSha256,/^[a-f0-9]{64}$/);
  }
  assert.equal(packet.admission.entries.length,7);assert.equal(packet.preparation.entries.length,10);
  const stageStatus=['en','hi'].includes(code)?'existing_copy':['ta','te','ml','kn','bn','mr','gu','ur','pa','ne','as','or','mai','sa','sd'].includes(code)?'draft_needs_review':'missing';
  assert.equal(packet.admission.status,stageStatus);assert.equal(packet.preparation.status,stageStatus);
  assert.ok([...packet.admission.entries,...packet.preparation.entries].every(x=>(x.draft!==null)===(stageStatus==='draft_needs_review')));
  assert.equal(packet.consent.entries.length,23);assert.equal(packet.consent.entries.every(x=>x.draft!==null),packet.consent.status==='draft_needs_review');
  assert.equal(packet.recovery.entries.every(x=>x.draft!==null),packet.recovery.status==='draft_needs_review');
  assert.equal(packet.recovery.entries.find(x=>x.key==='not_recorded').reviewNote,'Must not imply no money was taken.');
  assert.equal(packet.direction,['ks','sd','ur'].includes(code)?'rtl':'ltr');
 }
 assert.throws(()=>createCheckoutLanguagePacket('invalid'));
 assert.equal(createCheckoutLanguagePacket('sat').suggestedScriptTag,'sat-olck');
 assert.equal(createCheckoutLanguagePacket('mni').suggestedScriptTag,'mni-mtei');
 assert.equal(createCheckoutLanguagePacket('sd').recovery.status,'draft_needs_review');
 assert.equal(createCheckoutLanguagePacket('brx').recovery.entries.every(x=>x.draft===null),true);
});

import {consentDrafts,CONSENT_DRAFT_KEYS,CONSENT_DRAFT_SOURCE_SHA256} from '../src/lib/i18n/checkout-consent-drafts.js';
import {checkoutConsentSourceCopy} from '../src/lib/commerce/payable-policy-panel.js';
test('fifteen consent drafts cover every source key and never activate in the customer UI',()=>{
 assert.equal(Object.keys(consentDrafts).length,15);
 for(const [tag,copy] of Object.entries(consentDrafts)){
  assert.deepEqual(Object.keys(copy),CONSENT_DRAFT_KEYS);
  assert.ok(Object.values(copy).every(x=>typeof x==='string'&&x.trim()));
  assert.equal(resolveCheckoutUiLocale(tag,'consent').language,'en');
  const packet=createCheckoutLanguagePacket(tag.split('-')[0]);assert.equal(packet.consent.status,'draft_needs_review');assert.equal(packet.consent.sourceSha256,CONSENT_DRAFT_SOURCE_SHA256);
  assert.equal(packet.consent.entries.find(x=>x.key==='sku').draft,'SKU');
 }
});
test('source or key changes invalidate old draft rather than presenting it as ready for current review',()=>{
 const source=checkoutConsentSourceCopy(),candidate=consentDrafts.ta;
 const valid=buildTranslationReviewSurface(source,candidate,'draft_needs_review',CONSENT_DRAFT_SOURCE_SHA256);
 assert.equal(valid.status,'draft_needs_review');
 for(const invalid of [
  buildTranslationReviewSurface({...source,total:'Changed source'},candidate,'draft_needs_review',CONSENT_DRAFT_SOURCE_SHA256),
  buildTranslationReviewSurface(source,{...candidate,total:''},'draft_needs_review',CONSENT_DRAFT_SOURCE_SHA256),
  buildTranslationReviewSurface(source,{...candidate,extra:'extra'},'draft_needs_review',CONSENT_DRAFT_SOURCE_SHA256)]){
  assert.equal(invalid.status,'draft_stale');assert.ok(invalid.entries.every(x=>x.draft===null));
 }
});

import {guardedCheckoutAdmissionModel,checkoutAdmissionSourceCopy} from '../src/lib/commerce/guarded-checkout-context.js';
import {guardedCheckoutFlowModel,checkoutPreparationSourceCopy} from '../src/lib/commerce/guarded-checkout-flow.js';
test('new checkout stages declare actual copy and explicit English fallback for all unreviewed languages',()=>{
 assert.equal(Object.keys(checkoutAdmissionSourceCopy()).length,7);
 assert.equal(Object.keys(checkoutPreparationSourceCopy()).length,10);
 for(const code of CHECKOUT_LANGUAGE_CODES){
  const expected=code==='hi'?'hi':'en';
  for(const view of [guardedCheckoutAdmissionModel('checking',code),guardedCheckoutFlowModel({phase:'preparing'},code)]){
   assert.equal(view.language,expected);assert.equal(view.direction,'ltr');assert.equal(Boolean(view.fallbackNotice),!['en','hi'].includes(code));assert.ok(view.busy);
  }
 }
 assert.equal(guardedCheckoutAdmissionModel('idle','hi-IN').fallbackNotice,null);
 assert.match(guardedCheckoutFlowModel({phase:'expired'},'ur-Arab-IN').fallbackNotice,/English/);
});

import {admissionDrafts,preparationDrafts,ADMISSION_DRAFT_KEYS,PREPARATION_DRAFT_KEYS,ADMISSION_DRAFT_SOURCE_SHA256,PREPARATION_DRAFT_SOURCE_SHA256} from '../src/lib/i18n/checkout-stage-drafts.js';
test('fifteen stage draft pairs are complete, pinned, script-specific and unavailable to runtime',()=>{
 const tags=['ta','te','ml','kn','bn','mr','gu','ur-arab','pa','ne','as','or','mai','sa','sd-arab'];
 assert.deepEqual(Object.keys(admissionDrafts),tags);assert.deepEqual(Object.keys(preparationDrafts),tags);
 const scripts={ta:'Tamil',te:'Telugu',ml:'Malayalam',kn:'Kannada',bn:'Bengali',mr:'Devanagari',gu:'Gujarati',ur:'Arabic',pa:'Gurmukhi',ne:'Devanagari',as:'Bengali',or:'Oriya',mai:'Devanagari',sa:'Devanagari',sd:'Arabic'};
 for(const tag of tags){
  const code=tag.split('-')[0],packet=createCheckoutLanguagePacket(code);
  for(const [surface,drafts,keys,hash,source] of [
   ['admission',admissionDrafts,ADMISSION_DRAFT_KEYS,ADMISSION_DRAFT_SOURCE_SHA256,checkoutAdmissionSourceCopy()],
   ['preparation',preparationDrafts,PREPARATION_DRAFT_KEYS,PREPARATION_DRAFT_SOURCE_SHA256,checkoutPreparationSourceCopy()]
  ]){
   assert.deepEqual(Object.keys(drafts[tag]),keys);assert.ok(Object.isFrozen(drafts[tag]));
   assert.ok(Object.values(drafts[tag]).every(x=>typeof x==='string'&&x.trim()&&/[^\x00-\x7F]/.test(x)));
   const script=new RegExp('\\p{Script='+scripts[code]+'}','u');assert.ok(Object.values(drafts[tag]).every(x=>script.test(x)),tag+' '+surface+' script');
   assert.equal(packet[surface].status,'draft_needs_review');assert.equal(packet[surface].draftSourceSha256,hash);
   assert.equal(packet[surface].sourceSha256,hash);
   assert.deepEqual(Object.fromEntries(packet[surface].entries.map(x=>[x.key,x.draft])),drafts[tag]);
   assert.equal(resolveCheckoutUiLocale(tag,surface).language,'en');
   const changed={...source,[keys[0]]:'Changed source'};
   const stale=buildTranslationReviewSurface(changed,drafts[tag],'draft_needs_review',hash);
   assert.equal(stale.status,'draft_stale');assert.ok(stale.entries.every(x=>x.draft===null));
  }
 }
 const rows=checkoutLanguageReview();
 for(const stage of ['admission','preparation']){
  assert.equal(rows.filter(x=>x[stage]==='existing_copy').length,2);
  assert.equal(rows.filter(x=>x[stage]==='draft_needs_review').length,15);
  assert.equal(rows.filter(x=>x[stage]==='missing').length,6);
 }
 const sd=createCheckoutLanguagePacket('sd');assert.equal(sd.direction,'rtl');assert.equal(sd.suggestedScriptTag,'sd-arab');
 const ur=createCheckoutLanguagePacket('ur');assert.equal(ur.direction,'rtl');assert.equal(ur.suggestedScriptTag,'ur-arab');
 assert.match(ur.admission.entries.find(x=>x.key==='verified').reviewNote,/not an order or payment confirmation/);
 assert.match(ur.preparation.entries.find(x=>x.key==='prepared').reviewNote,/explicit acceptance/);
});
