import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sellerVerificationLabel} from '../src/lib/seller/verification-copy.js';
import {generateKeyPairSync,sign} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {INDIAN_LANGUAGE_CODES} from '../src/lib/i18n/locales.js';
import {selectableMarketLanguage,marketLanguageChoices} from '../src/lib/i18n/language-preference.js';
import {sellerCatalogueCopy} from '../src/lib/seller/catalogue-copy.js';
import {nativeShellCopy} from '../src/lib/i18n/native-shell.js';
import {workspaceCopy,recordedPaymentCopy} from '../src/lib/marketplace/workspace-copy.js';
import ts from 'typescript';
import {pairedDictionary,operationalInterfaceSources} from '../scripts/operational-interface-sources.mjs';
import {translationReviewPayload} from '../scripts/translation-review-memory.mjs';
import {interfaceSourceInventory,interfaceTranslationUnits,interfaceTranslationInventory,createInterfaceTranslationPlan} from '../scripts/interface-translation-review.mjs';

test('selected static UI dictionaries agree with real shared source and preserve explicit partial coverage',()=>{
 const source=interfaceSourceInventory(),inventory=interfaceTranslationInventory();
 assert.equal(source.length,26);
 assert.equal(inventory.sourceStrings,676);
 const get=(namespace,key)=>source.find(g=>g.namespace==='interface.'+namespace).entries.find(row=>row.key===key);
 assert.equal(get('native-shell','tabs.home').source,nativeShellCopy('en').tabs.home);
 assert.equal(get('buyer-workspace','ordersintro').source,workspaceCopy('en').ordersIntro);
 assert.equal(get('recorded-payment','captured').source,recordedPaymentCopy({state:'recorded',status:'captured'},'en').status);
 assert.equal(get('seller-catalogue','statuslabels.published').source,sellerCatalogueCopy('en').statusLabels.published);
 assert.equal(get('seller-catalogue','staleeditor').hindiDraft,null);
 assert.equal(get('seller-verification','rejected').source,sellerVerificationLabel('rejected'));
 assert.equal(get('seller-verification','rejected').hindiDraft,sellerVerificationLabel('rejected','hi'));
 assert.deepEqual(source.find(g=>g.namespace==='interface.seller-catalogue').deferred,['results']);
 assert.equal(inventory.completeInterfaceCoverage,false);
 assert.equal(inventory.customerActivation,false);
 assert.doesNotMatch(JSON.stringify(inventory),/hindiDraft|reviewedText|BEGIN PUBLIC KEY|sourceReviewFingerprint/);
});
test('all 22 India regional languages have contextual source units, Hindi fallbacks are missing not candidates',()=>{
 const codes=INDIAN_LANGUAGE_CODES.filter(code=>code!=='en');
 const inventory=interfaceTranslationInventory();
 assert.equal(inventory.languages.length,22);
 assert.deepEqual(inventory.languages.find(row=>row.language==='hi'),{language:'hi',total:676,drafts:559,missing:117});
 assert.ok(inventory.languages.filter(row=>row.language!=='hi').every(row=>row.drafts===0&&row.missing===676));
 const choices=marketLanguageChoices('IN');
 assert.deepEqual(choices.available.map(x=>x.code).sort(),['en','hi']);
 for(const code of codes){
  const rows=interfaceTranslationUnits(code);
  assert.equal(rows.length,676);
  assert.equal(new Set(rows.map(({unit})=>unit.segmentId)).size,676);
  assert.ok(rows.every(({unit})=>unit.market==='IN'&&unit.languageTag.startsWith(code+'-')&&unit.namespace.startsWith('interface.')&&unit.sourceSha256.length===64));
  assert.equal(rows.filter(row=>row.unit.requiredRoles.includes('payment')).length,105);
  assert.equal(rows.filter(row=>row.draft!==null).length,code==='hi'?559:0);
  assert.equal(selectableMarketLanguage(code),code==='hi'?'hi':null);
  const plan=createInterfaceTranslationPlan(code);
  assert.equal(plan.counts.pending,676);assert.equal(plan.counts.reusable,0);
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
 assert.deepEqual(plan.counts,{total:676,pending:675,reusable:1});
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
 assert.equal(plan.counts.total,676);assert.equal(plan.customerActivation,false);
 assert.notEqual(spawnSync(process.execPath,[script,'--plan','en']).status,0);
 assert.notEqual(spawnSync(process.execPath,[script,'--plan','ta','--memory','nonexistent.json']).status,0);
});

test('operational sources extend actual native and web surfaces without promoting English fallbacks',()=>{
 const groups=operationalInterfaceSources();
 const rows=groups.flatMap(g=>g.entries);
 assert.equal(groups.length,18);assert.equal(rows.length,489);
 assert.equal(rows.filter(row=>row.hindiDraft!==null).length,382);
 const get=(ns,key)=>groups.find(g=>g.namespace==='interface.'+ns).entries.find(e=>e.key===key);
 assert.equal(get('native-account','sections.profile').source,'Profile and sign-in');
 assert.equal(get('native-service-booking','signin').source,'Sign in to request an appointment or join the waiting list.');
 assert.equal(get('native-service-booking','sign-in').source,'Sign in');
 assert.equal(get('native-service-booking','success-wait').source,'Waiting-list entry verified. No appointment is booked yet.');
 assert.equal(get('web-account','title').source,'Your Vetit account');
 assert.equal(get('web-account','title').hindiDraft,null);
 assert.equal(get('web-moderation-queue','labels.veterinary').source,'Veterinary');
 const approval=groups.find(g=>g.namespace==='interface.web-moderation-panel').entries.find(e=>e.source==='Approve this item? It may become public.');
 assert.equal(approval.risk,'legal_veterinary');assert.ok(approval.contextSuffix.includes('inline source digest'));
 const deletion=get('shared-account-deletion','confirmation');
 assert.equal(deletion.source,'Type REQUEST DELETION to confirm.');
 assert.ok(deletion.reviewNote.includes('REQUEST DELETION'));
 const inventory=interfaceTranslationInventory();
 assert.equal(inventory.englishSourceApprovalRequired,312);
 assert.ok(inventory.surfaces.find(s=>s.namespace==='interface.web-moderation-queue').deferredDynamicKeys.length);
 assert.ok(inventory.surfaces.find(s=>s.namespace==='interface.web-appointments').deferredDynamicKeys.length);
});
test('literal reader rejects unexpected expressions, keys and duplicate properties without evaluating component code',()=>{
 const parse=source=>ts.createSourceFile('fixture.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const source=parse("const copy={en:{signin:'Sign in',signIn:'Sign in now'},hi:{signin:'साइन इन',signIn:'अभी साइन इन'}}; throw Error('must not execute');");
 const rows=pairedDictionary(source);
 assert.deepEqual(rows.map(r=>r.key),['signin','sign-in']);
 for(const bad of [
  "const copy={en:{a:loadSecret()},hi:{a:'हिंदी'}};",
  "const copy={en:{a:'One'},hi:{b:'हिंदी'}};",
  "const copy={en:{a:'One',a:'Duplicate'},hi:{a:'हिंदी'}};",
  "const copy={en:{...source},hi:{a:'हिंदी'}};",
  "const copy={en:{a:'One'},hi:{a:'हिंदी'},fr:{a:'French'}};",
 ])assert.throws(()=>pairedDictionary(parse(bad)));
});
test('legal-sensitive operational sources await English approval and cannot reuse even a synthetically signed translation',()=>{
 const units=interfaceTranslationUnits('ta');
 const deletion=units.find(row=>row.unit.namespace==='interface.shared-account-deletion'&&row.unit.key==='confirmation');
 const booking=units.find(row=>row.unit.namespace==='interface.native-service-booking'&&row.unit.key==='timely');
 const moderation=units.find(row=>row.unit.namespace==='interface.web-moderation-queue'&&row.unit.key==='labels.veterinary');
 for(const [row,roles] of [[deletion,['language','legal']],[booking,['language','legal','payment']],[moderation,['language','legal','veterinary']]]){
  assert.deepEqual(row.unit.requiredRoles,roles);assert.equal(row.englishSourceApprovalRequired,true);
 }
 const {unit}=booking;
 const text='தமிழ்';
 const reviewers=unit.requiredRoles.map(role=>reviewer(unit,role));
 const trustedReviewers=reviewers.map(r=>r.trust);
 const saved={segmentId:unit.segmentId,fingerprint:unit.fingerprint,reviewedText:text,receipts:reviewers.map(({key,trust})=>({reviewerId:trust.reviewerId,role:trust.roles[0],signature:sign(null,Buffer.from(translationReviewPayload(unit,text,trust.reviewerId,trust.roles[0])),key).toString('base64')}))};
 const plan=createInterfaceTranslationPlan('ta',{memory:[saved],trustedReviewers});
 assert.equal(plan.counts.reusable,0);
 assert.equal(plan.pending.find(row=>row.unit.segmentId===unit.segmentId).reason,'english_source_requires_approval');
 assert.equal(plan.pending.filter(row=>row.reason==='english_source_requires_approval').length,312);
 assert.equal(plan.customerActivation,false);
});

test('seller business verification is neutral for rejected records and delegates the actual outcome to review',()=>{
 for(const [status,label] of [['pending','Pending verification'],['verified','Verified business'],['rejected','Not verified — view application review'],['suspended','Verification suspended']]){
  assert.equal(sellerVerificationLabel(status),label);
  assert.equal(sellerVerificationLabel(status,'ta'),label);
  assert.notEqual(sellerVerificationLabel(status,'hi'),label);
 }
 for(const status of [undefined,null,'future','constructor','__proto__',{}]){
  assert.equal(sellerVerificationLabel(status),'Verification status unavailable');
 }
 const rejected=interfaceTranslationUnits('ta').find(row=>row.unit.namespace==='interface.seller-verification'&&row.unit.key==='rejected');
 assert.deepEqual(rejected.unit.requiredRoles,['language','legal']);
 assert.equal(rejected.englishSourceApprovalRequired,true);
 const sources=['src/pages/seller/index.astro','src/pages/seller/onboarding.astro','mobile/src/NativeSellerOnboarding.tsx'];
 for(const path of sources){
  const source=readFileSync(new URL('../'+path,import.meta.url),'utf8');
  assert.match(source,/sellerVerificationLabel\([^)]*verification(?:_status|Status)/);
  assert.match(source,path.endsWith('.astro')?/\/seller\/review\?kind=seller&subject=/ : /renderReview/);
  assert.doesNotMatch(source,/Verification rejected|verification_status\.replace/);
 }
});
