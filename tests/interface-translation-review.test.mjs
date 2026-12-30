import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {INDIAN_LANGUAGE_CODES} from '../src/lib/i18n/locales.js';
import {selectableMarketLanguage,marketLanguageChoices} from '../src/lib/i18n/language-preference.js';
import {sellerCatalogueCopy} from '../src/lib/seller/catalogue-copy.js';
import {nativeShellCopy} from '../src/lib/i18n/native-shell.js';
import {workspaceCopy,recordedPaymentCopy} from '../src/lib/marketplace/workspace-copy.js';
import {translationReviewPayload} from '../scripts/translation-review-memory.mjs';
import {interfaceSourceInventory,interfaceTranslationUnits,interfaceTranslationInventory,createInterfaceTranslationPlan} from '../scripts/interface-translation-review.mjs';

test('selected static UI dictionaries agree with real shared source and preserve explicit partial coverage',()=>{
 const source=interfaceSourceInventory(),inventory=interfaceTranslationInventory();
 assert.equal(source.length,7);
 assert.equal(inventory.sourceStrings,182);
 const get=(namespace,key)=>source.find(g=>g.namespace==='interface.'+namespace).entries.find(row=>row.key===key);
 assert.equal(get('native-shell','tabs.home').source,nativeShellCopy('en').tabs.home);
 assert.equal(get('buyer-workspace','ordersintro').source,workspaceCopy('en').ordersIntro);
 assert.equal(get('recorded-payment','captured').source,recordedPaymentCopy({state:'recorded',status:'captured'},'en').status);
 assert.equal(get('seller-catalogue','statuslabels.published').source,sellerCatalogueCopy('en').statusLabels.published);
 assert.equal(get('seller-catalogue','staleeditor').hindiDraft,null);
 assert.deepEqual(source.find(g=>g.namespace==='interface.seller-catalogue').deferred,['results']);
 assert.equal(inventory.completeInterfaceCoverage,false);
 assert.equal(inventory.customerActivation,false);
 assert.doesNotMatch(JSON.stringify(inventory),/hindiDraft|reviewedText|BEGIN PUBLIC KEY|sourceReviewFingerprint/);
});
test('all 22 India regional languages have contextual source units, Hindi fallbacks are missing not candidates',()=>{
 const codes=INDIAN_LANGUAGE_CODES.filter(code=>code!=='en');
 const inventory=interfaceTranslationInventory();
 assert.equal(inventory.languages.length,22);
 assert.deepEqual(inventory.languages.find(row=>row.language==='hi'),{language:'hi',total:182,drafts:172,missing:10});
 assert.ok(inventory.languages.filter(row=>row.language!=='hi').every(row=>row.drafts===0&&row.missing===182));
 const choices=marketLanguageChoices('IN');
 assert.deepEqual(choices.available.map(x=>x.code).sort(),['en','hi']);
 for(const code of codes){
  const rows=interfaceTranslationUnits(code);
  assert.equal(rows.length,182);
  assert.equal(new Set(rows.map(({unit})=>unit.segmentId)).size,182);
  assert.ok(rows.every(({unit})=>unit.market==='IN'&&unit.languageTag.startsWith(code+'-')&&unit.namespace.startsWith('interface.')&&unit.sourceSha256.length===64));
  assert.equal(rows.filter(row=>row.unit.requiredRoles.includes('payment')).length,35);
  assert.equal(rows.filter(row=>row.draft!==null).length,code==='hi'?172:0);
  assert.equal(selectableMarketLanguage(code),code==='hi'?'hi':null);
  const plan=createInterfaceTranslationPlan(code);
  assert.equal(plan.counts.pending,182);assert.equal(plan.counts.reusable,0);
  assert.equal(plan.customerActivation,false);assert.equal(plan.completeInterfaceCoverage,false);
 }
 for(const code of ['en','ja','ta-taml','invalid'])assert.throws(()=>createInterfaceTranslationPlan(code));
});
test('payment-sensitive source uses independent payment review; ordinary navigation uses language review',()=>{
 const rows=interfaceTranslationUnits('ta');
 const get=(ns,key)=>rows.find(row=>row.unit.namespace==='interface.'+ns&&row.unit.key===key).unit;
 assert.deepEqual(get('native-shell','tabs.home').requiredRoles,['language']);
 assert.deepEqual(get('buyer-workspace','checkout').requiredRoles,['language','payment']);
 assert.deepEqual(get('order-status','refunded').requiredRoles,['language','payment']);
 assert.deepEqual(get('seller-catalogue','price').requiredRoles,['language','payment']);
 assert.ok(get('recorded-payment','captured').reviewNote.includes('settlement'));
});
function reviewer(unit,role){
 const pair=generateKeyPairSync('ed25519');
 return {key:pair.privateKey,trust:{reviewerId:'synthetic-'+role,principalId:'synthetic-'+role,active:true,roles:[role],markets:['IN'],languageTags:[unit.languageTag],publicKey:pair.publicKey.export({type:'spki',format:'pem'}).toString()}};
}
test('only exact signed, independently reviewed interface segments are reusable; no activation',()=>{
 const {unit}=interfaceTranslationUnits('ta').find(row=>row.unit.namespace==='interface.recorded-payment'&&row.unit.key==='captured');
 const text='தமிழ்'; // synthetic test text, not a real translation
 const reviewers=unit.requiredRoles.map(role=>reviewer(unit,role));
 const trustedReviewers=reviewers.map(r=>r.trust);
 const receipts=reviewers.map(({key,trust})=>({reviewerId:trust.reviewerId,role:trust.roles[0],signature:sign(null,Buffer.from(translationReviewPayload(unit,text,trust.reviewerId,trust.roles[0])),key).toString('base64')}));
 const saved={segmentId:unit.segmentId,fingerprint:unit.fingerprint,reviewedText:text,receipts};
 const plan=createInterfaceTranslationPlan('ta',{memory:[saved],trustedReviewers});
 assert.deepEqual(plan.counts,{total:182,pending:181,reusable:1});
 assert.deepEqual(plan.reusable,[{segmentId:unit.segmentId,fingerprint:unit.fingerprint}]);
 assert.equal(plan.customerActivation,false);assert.doesNotMatch(JSON.stringify(plan),/reviewedText|signature|synthetic-payment|BEGIN PUBLIC KEY/);
 for(const row of [{...saved,reviewedText:'தமிழ் changed'},{...saved,receipts:receipts.slice(0,1)},{...saved,fingerprint:'0'.repeat(64)}]){
  const rejected=createInterfaceTranslationPlan('ta',{memory:[row],trustedReviewers});
  assert.equal(rejected.counts.reusable,0);
 }
 assert.equal(createInterfaceTranslationPlan('ta',{memory:[saved],trustedReviewers:[]}).counts.reusable,0);
 assert.throws(()=>createInterfaceTranslationPlan('ta',{memory:[saved,saved],trustedReviewers}),/duplicate/);
});
test('offline CLI returns inventory and review plan without changing the release gate',()=>{
 const script='scripts/interface-translation-review.mjs';
 const inventory=JSON.parse(execFileSync(process.execPath,[script,'--inventory'],{encoding:'utf8'}));
 assert.equal(inventory.completeInterfaceCoverage,false);
 const plan=JSON.parse(execFileSync(process.execPath,[script,'--plan','hi'],{encoding:'utf8'}));
 assert.equal(plan.counts.total,182);assert.equal(plan.customerActivation,false);
 assert.notEqual(spawnSync(process.execPath,[script,'--plan','en']).status,0);
 assert.notEqual(spawnSync(process.execPath,[script,'--plan','ta','--memory','nonexistent.json']).status,0);
});
