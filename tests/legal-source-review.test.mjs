import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {englishLegalSourceReviewPacket,LEGAL_SOURCE_DECISIONS} from '../scripts/legal-source-review.mjs';
import {translationReviewInventory} from '../scripts/translation-review-memory.mjs';
import {LEGAL_PREVIEW_REVISION,legalPreviewDocuments} from '../src/lib/legal/policy-preview.js';

const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('English source packet contains every actual draft, deduplicated decision groups and present source markers',()=>{
 const packet=englishLegalSourceReviewPacket();
 assert.equal(packet.sourceRevision,LEGAL_PREVIEW_REVISION);
 assert.deepEqual(packet.documents.map(row=>row.id),legalPreviewDocuments.map(row=>row.id));
 assert.deepEqual(packet.summary,{documents:10,ownerDecisionGroups:11,sourceEvidenceChecks:33,sourceMarkersPresent:33,translationReady:0});
 assert.deepEqual(packet.decisions.map(row=>row.id),Object.keys(LEGAL_SOURCE_DECISIONS));
 for(const doc of packet.documents){
  assert.equal(doc.status,'english_source_requires_approval');assert.equal(doc.translationReady,false);
  assert.match(doc.sourceSha256,/^[a-f0-9]{64}$/);assert.match(doc.evidenceSha256,/^[a-f0-9]{64}$/);assert.match(doc.reviewFingerprint,/^[a-f0-9]{64}$/);
  assert.ok(doc.evidence.every(row=>row.status==='repository_marker_present_not_live_verified'));
  assert.ok(doc.decisionIds.every(id=>packet.decisions.find(d=>d.id===id).documents.includes(doc.id)));
  assert.deepEqual(doc.paragraphs,legalPreviewDocuments.find(row=>row.id===doc.id).paragraphs);
 }
 assert.equal(packet.publicationEnabled,false);assert.equal(packet.customerActivation,false);
 assert.ok(packet.decisions.every(row=>row.status==='not_confirmed_in_review_packet'&&row.documents.length));
 assert.deepEqual(packet.documents.find(row=>row.id==='animal-care').specialistRoles,['legal','veterinary']);
 assert.deepEqual(packet.documents.find(row=>row.id==='provider-terms').specialistRoles,['legal','veterinary']);
});
test('the English source notes distinguish request records and Test review from actual operational outcomes',()=>{
 const docs=englishLegalSourceReviewPacket().documents;
 const doc=id=>docs.find(row=>row.id===id);
 assert.match(doc('account-deletion').paragraphs.join(' '),/does not itself delete an account or personal data/);
 assert.match(doc('account-deletion').requiredBeforePublication.join(' '),/actual controlled deletion or anonymisation/);
 assert.match(doc('support').requiredBeforePublication.join(' '),/separately gated Test complaint intake/);
 assert.match(doc('returns-refunds').requiredBeforePublication.join(' '),/none by itself confirms a refund/);
 assert.match(doc('appointments').requiredBeforePublication.join(' '),/not independent evidence of settlement/);
 assert.match(doc('terms').requiredBeforePublication.join(' '),/not acceptance of these marketplace terms/);
});
test('missing or changed operational evidence invalidates only affected source review fingerprints',()=>{
 const first=englishLegalSourceReviewPacket();
 const target='src/lib/seller/fulfilment-actions.js';
 const missing=englishLegalSourceReviewPacket({readSource(path){if(path===target)throw Error('missing');return source(path);}});
 const changed=englishLegalSourceReviewPacket({readSource(path){if(path===target)return 'source marker no longer present';return source(path);}});
 const revised=englishLegalSourceReviewPacket({readSource(path){const text=source(path);return path===target?text+'\n// revised evidence':text;}});
 for(const after of [missing,changed,revised]){
  for(const doc of first.documents){
   const next=after.documents.find(row=>row.id===doc.id);
   assert.equal(next.sourceSha256,doc.sourceSha256);
   assert.equal(next.reviewFingerprint!==doc.reviewFingerprint,doc.evidence.some(row=>row.path===target));
  }
  assert.equal(after.publicationEnabled,false);assert.equal(after.summary.translationReady,0);
 }
 assert.ok(missing.documents.find(row=>row.id==='delivery').evidence.some(row=>row.path===target&&row.status==='source_unavailable'));
 assert.ok(changed.documents.find(row=>row.id==='delivery').evidence.some(row=>row.path===target&&row.status==='source_marker_changed'));
});
test('translation inventory uses the exact same draft and evidence fingerprints without exposing legal text',()=>{
 const packet=englishLegalSourceReviewPacket(),inventory=translationReviewInventory();
 for(const doc of packet.documents){
  const row=inventory.legalSources.find(item=>item.id===doc.id);
  assert.equal(row.sourceSha256,doc.sourceSha256);assert.equal(row.sourceReviewFingerprint,doc.reviewFingerprint);
  assert.deepEqual(row.requiredRoles,['language',...doc.specialistRoles]);
  assert.equal(row.translationReady,false);assert.equal(row.sourceMarkersPresent,doc.evidence.length);
  assert.equal(row.paragraphs,undefined);assert.equal(row.requiredBeforePublication,undefined);
 }
});
test('local CLI emits an internal source packet only and accepts no external input',()=>{
 const script='scripts/legal-source-review.mjs';
 const packet=JSON.parse(execFileSync(process.execPath,[script],{encoding:'utf8'}));
 assert.equal(packet.summary.documents,10);assert.equal(packet.publicationEnabled,false);
 assert.notEqual(spawnSync(process.execPath,[script,'--approve']).status,0);
});
