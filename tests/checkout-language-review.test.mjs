import test from 'node:test';import assert from 'node:assert/strict';
import {CHECKOUT_LANGUAGE_CODES,resolveCheckoutUiLocale} from '../src/lib/i18n/checkout-locales.js';
import {checkoutLanguageReview} from '../src/lib/i18n/checkout-language-review.js';
import {RECOVERY_DRAFT_KEYS,recoveryDrafts} from '../src/lib/i18n/checkout-recovery-drafts.js';
import {checkoutStatusPanelModel} from '../src/lib/commerce/checkout-status-panel.js';
import {payablePolicyPanelModel} from '../src/lib/commerce/payable-policy-panel.js';
test('all 22 scheduled languages plus English explicitly tracked per surface; draft is not approved',()=>{
 const rows=checkoutLanguageReview();assert.equal(rows.length,23);assert.deepEqual(rows.map(x=>x.code),CHECKOUT_LANGUAGE_CODES);assert.equal(new Set(rows.map(x=>x.code)).size,23);
 assert.equal(rows.filter(x=>x.recovery==='existing_copy').length,2);assert.equal(rows.filter(x=>x.recovery==='draft_needs_review').length,15);assert.equal(rows.filter(x=>x.recovery==='missing').length,6);
 assert.equal(rows.filter(x=>x.consent==='missing').length,21);assert.ok(rows.every(x=>x.legalDisclosure==='separate_release_review_required'));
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

import {createCheckoutLanguagePacket} from '../scripts/export-checkout-language-review.mjs';
import {createHash} from 'node:crypto';
test('review packets enumerate exact current copy, script, source hashes and absent drafts without exposing policy text',()=>{
 for(const code of CHECKOUT_LANGUAGE_CODES){
  const packet=createCheckoutLanguagePacket(code);
  assert.equal(packet.language,code);assert.equal(packet.scriptSelectionNeedsReview,true);
  assert.equal(packet.recovery.entries.length,12);assert.ok(packet.consent.entries.length>20);
  for(const surface of [packet.recovery,packet.consent]){
   for(const entry of surface.entries)assert.equal(entry.sourceSha256,createHash('sha256').update(entry.source).digest('hex'));
   assert.match(surface.sourceSha256,/^[a-f0-9]{64}$/);
  }
  assert.ok(packet.consent.entries.every(x=>x.draft===null));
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
