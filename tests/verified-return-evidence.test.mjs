import test from 'node:test';
import assert from 'node:assert/strict';
import {corroborationDigest,mapCorroboratedReturnInspection} from '../src/lib/payments/verified-return-evidence.server.js';
import {assessRoutineReturnPolicy,planRoutineReturnRefund} from '../src/lib/payments/return-automation.server.js';
import {createTestProductReturn} from '../src/lib/payments/test-product-return.server.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const ms=s=>Date.parse('2026-12-31T'+s+'Z');
function fixture(){
 const line={orderId:id(1),orderItemId:id(2),listingId:id(3),variantId:id(4),businessId:id(5),quantity:2,unitPriceMinor:1200,purchasedAtMs:ms('09:00:00')};
 const {orderId,orderItemId,listingId,variantId,businessId}=line;
 const scope={orderItemId,listingId,variantId,businessId};
 const claim={requestId:id(6),orderId,orderItemId,quantity:1,reason:'damaged',deliveredAtMs:ms('10:00:00'),requestedAtMs:ms('11:00:00')};
 const policy={...scope,snapshotState:'accepted_at_checkout',marketCode:'IN',currencyCode:'INR',revision:'RETURN-TEST',releaseId:id(7),scopeToken:'a'.repeat(64),disclosureDigest:'b'.repeat(64),
  acceptedAtMs:ms('08:59:00'),returnWindowMs:86400000,eligibleReasons:['damaged'],autoLimitMinor:5000,classification:'ordinary_nonregulated',categorySlug:'pet-toys',automationEnabled:true};
 const currentReview={...scope,policyRevision:policy.revision,releaseId:policy.releaseId,scopeToken:policy.scopeToken,disclosureDigest:policy.disclosureDigest,
  categorySlug:policy.categorySlug,classification:policy.classification,autoLimitMinor:5000,automationEnabled:true};
 const evidence={state:'recorded',evidenceId:id(8),orderId,orderItemId,requestId:claim.requestId,reportedReason:'damaged',quantityReceived:1,
  inspectionReference:'INS-TEST',inspectionPolicyReference:'PROC-TEST',inspectionDisposition:'do_not_restock',
  inspectedAt:'2026-12-31T12:00:00.000001Z',decisionPolicyReference:'DEC-TEST',outcome:'claim_corroborated',reviewedAt:'2026-12-31T12:01:00.000001Z'};
 const accountId='acc_Synthetic',providerOrderId='order_Synthetic';
 const binding={accountId,providerOrderId,orderId,orderItemId,requestId:claim.requestId,evidenceId:evidence.evidenceId,evidenceDigest:corroborationDigest(evidence),
  paymentInspectionId:id(9),policyRevision:policy.revision,releaseId:policy.releaseId,scopeToken:policy.scopeToken,disclosureDigest:policy.disclosureDigest};
 const risk={requestId:claim.requestId,state:'clear',checkedAtMs:ms('12:01:00.001'),validUntilMs:ms('12:05:00'),dailyRemainingMinor:2000};
 const payment={scopeVerified:true,currencyCode:'INR',merchandiseOnlyVerified:true,remainingMinor:2400,remainingDeliveredQuantity:2};
 return {line,claim,policy,currentReview,evidence,binding,risk,payment,accountId,providerOrderId,nowMs:ms('12:02:00')};
}
const plan=f=>planRoutineReturnRefund({...f,inspection:mapCorroboratedReturnInspection(f)});
test('synthetic exact independently identified inspection reaches advisory planner (hypothetical explicitly eligible reason only)',()=>{
 const f=fixture(),i=mapCorroboratedReturnInspection(f);
 assert.deepEqual(i,{inspectionId:id(9),requestId:id(6),orderItemId:id(2),quantityReceived:1,verified:true,verifiedReason:'damaged',
  disposition:'do_not_restock',recordedAtMs:ms('12:00:00.001')});
 assert.deepEqual(plan(f),{state:'routine_candidate',requestId:id(6),orderItemId:id(2),quantity:1,amountMinor:1200,
  policyRevision:'RETURN-TEST',inspectionId:id(9)});
 assert.doesNotMatch(JSON.stringify(i),/evidenceId|inspectionReference|policyReference|reviewer/);
});
test('the actual purchase policy must allow the reported reason; corroboration cannot expand it',()=>{
 const f=fixture();f.policy.eligibleReasons=['changed_mind'];
 assert.deepEqual(plan(f),{state:'manual_review',reason:'reason_not_approved_for_automation'});
});
test('purchase-policy triage distinguishes reasons, the exact return-window edge, and disabled automation',()=>{
 const gate=f=>assessRoutineReturnPolicy(f);
 for(const reason of ['damaged','wrong_item','not_as_described']){
  const f=fixture();f.policy.eligibleReasons=['changed_mind'];f.claim.reason=reason;
  assert.deepEqual(gate(f),{state:'manual_review',reason:'reason_not_approved_for_automation'});
 }
 const f=fixture();f.policy.eligibleReasons=['changed_mind'];f.claim.reason='changed_mind';
 f.policy.returnWindowMs=f.claim.requestedAtMs-f.claim.deliveredAtMs;
 assert.deepEqual(gate(f),{state:'policy_eligible'}); // exact boundary
 f.policy.returnWindowMs--;
 assert.deepEqual(gate(f),{state:'manual_review',reason:'return_window_requires_review'});
 assert.deepEqual(plan(f),gate(f)); // no source evidence or refund amount needed
 Object.assign(f.policy,{automationEnabled:false,eligibleReasons:[],autoLimitMinor:null,returnWindowMs:null});
 assert.deepEqual(gate(f),{state:'manual_review',reason:'purchase_policy_automation_disabled'});
 f.policy.eligibleReasons=['changed_mind'];
 assert.deepEqual(gate(f),{state:'manual_review',reason:'purchase_policy_unverified'});
});
test('a policy-eligible reason alone cannot yield a refund candidate',()=>{
 const f=fixture();
 assert.deepEqual(assessRoutineReturnPolicy(f),{state:'policy_eligible'});
 assert.deepEqual(planRoutineReturnRefund(f),{state:'manual_review',reason:'inspection_review_required'});
 f.currentReview.releaseId=id(99);
 assert.deepEqual(assessRoutineReturnPolicy(f),{state:'manual_review',reason:'current_policy_review_required'});
 f.currentReview.releaseId=f.policy.releaseId;f.claim.reason='other';
 assert.deepEqual(assessRoutineReturnPolicy(f),{state:'manual_review',reason:'claim_requires_review'});
});
test('change-of-mind requires a distinct condition proof under the exact protocol and never maps to restock',()=>{
 const f=fixture();f.claim.reason='changed_mind';f.policy.eligibleReasons=['changed_mind'];f.evidence.reportedReason='changed_mind';
 for(const disposition of ['stock_review_candidate','do_not_restock','specialist_review','routine_condition_confirmed']){
  f.evidence.inspectionDisposition=disposition;f.binding.evidenceDigest=corroborationDigest(f.evidence);
  assert.equal(mapCorroboratedReturnInspection(f),null);
 }
 f.evidence.inspectionPolicyReference='CM-CONDITION-TEST-V1';f.binding.evidenceDigest=corroborationDigest(f.evidence);
 assert.equal(mapCorroboratedReturnInspection(f)?.disposition,'do_not_restock');
 assert.equal(plan(f).state,'routine_candidate');
 f.policy.classification='sensitive_health';assert.equal(plan(f).reason,'sensitive_or_unclassified');
 f.policy.classification='ordinary_nonregulated';f.currentReview.releaseId=id(99);assert.equal(plan(f).reason,'current_policy_review_required');
 f.currentReview.releaseId=f.policy.releaseId;f.evidence.inspectionPolicyReference='UNAPPROVED-PROTOCOL';
 f.binding.evidenceDigest=corroborationDigest(f.evidence);assert.equal(mapCorroboratedReturnInspection(f),null);
});
test('manual, pending, specialty, mismatched or mutated receipts cannot be mapped',()=>{
 for(const patch of [
  {state:'pending'},{outcome:'manual_review'},{inspectionDisposition:'specialist_review'},
  {reportedReason:'changed_mind'},{reportedReason:'other'},{quantityReceived:2},
  {orderId:id(99)},{orderItemId:id(99)},{requestId:id(99)},{evidenceId:id(99)},
  {inspectionReference:'INS-ALTERED'},{inspectionPolicyReference:'PROC-ALTERED'},
  {decisionPolicyReference:'DEC-ALTERED'},{inspectionDisposition:'stock_review_candidate'},
  {inspectedAt:'2026-12-31T12:00:01Z'},{reviewedAt:'2026-12-31T12:01:00.000002Z'},
  {injected:true}
 ]){
  const f=fixture();Object.assign(f.evidence,patch);assert.equal(mapCorroboratedReturnInspection(f),null,JSON.stringify(patch));
 }
});
test('scope and accepted policy binding cannot be substituted or derived from marketplace evidence IDs',()=>{
 for(const patch of [
  {accountId:'acc_Other'},{providerOrderId:'order_Other'},{orderId:id(99)},{orderItemId:id(99)},{requestId:id(99)},
  {evidenceId:id(99)},{evidenceDigest:'0'.repeat(64)},{paymentInspectionId:id(8)},{paymentInspectionId:id(6)},
  {paymentInspectionId:id(1)},{paymentInspectionId:id(2)},{paymentInspectionId:'fake'},
  {policyRevision:'OTHER-REV'},{releaseId:id(99)},{scopeToken:'0'.repeat(64)},{disclosureDigest:'0'.repeat(64)},{approved:true}
 ]){
  const f=fixture();Object.assign(f.binding,patch);assert.equal(mapCorroboratedReturnInspection(f),null,JSON.stringify(patch));
 }
 for(const missing of ['evidence','binding','risk','policy']){const f=fixture();delete f[missing];assert.equal(mapCorroboratedReturnInspection(f),null);}
});
test('risk must follow corroboration, including microseconds; future receipts or requests after inspection fail',()=>{
 for(const mutate of [
  f=>f.risk.checkedAtMs=ms('12:01:00'),
  f=>f.nowMs=ms('12:01:00'),
  f=>f.claim.requestedAtMs=ms('12:00:00.001'),
  f=>f.claim.deliveredAtMs=ms('12:00:00')
 ]){const f=fixture();mutate(f);assert.equal(mapCorroboratedReturnInspection(f),null);}
 const f=fixture();f.risk.checkedAtMs=ms('12:01:00.001');assert.ok(mapCorroboratedReturnInspection(f));
});
test('current SKU, sensitive policy, risk, captured amount, quantity and budget continue to independently block eligibility',()=>{
 for(const [path,key,value,reason] of [
  ['currentReview','releaseId',id(99),'current_policy_review_required'],
  ['policy','classification','sensitive_health','sensitive_or_unclassified'],
  ['risk','state','uncertain','risk_review_required'],
  ['risk','validUntilMs',ms('12:01:00'),'risk_review_required'],
  ['payment','remainingDeliveredQuantity',0,'payment_or_quantity_review_required'],
  ['payment','scopeVerified',false,'payment_or_quantity_review_required'],
  ['payment','remainingMinor',1199,'refund_limit_or_budget'],
  ['risk','dailyRemainingMinor',1199,'refund_limit_or_budget']
 ]){const f=fixture();f[path][key]=value;assert.deepEqual(plan(f),{state:'manual_review',reason});}
});
test('corroborated mode is explicit disposable preview only and capacity cannot be enabled',async()=>{
 let connects=0;
 const cfg={enabled:true,databaseMode:'disposable-test',environment:'test',accountId:'acc_Test',pool:{connect:async()=>{connects++;throw Error('unexpected');}},
  readLockedRestockPolicy:async()=>null,readLockedAutomationEvidence:async()=>null,automationEvidenceMode:'corroborated-preview-rehearsal'};
 const adapter=createTestProductReturn(cfg);
 const x={providerOrderId:'order_Test',orderItemId:id(2),requestId:id(6)};
 assert.deepEqual(await adapter.holdRoutineCapacity(x),{state:'manual_review',reason:'routine_capacity_disabled'});
 await assert.rejects(()=>adapter.previewAutomatic({...x,corroboration:fixture().evidence}),/not confirmed/);
 for(const method of ['approve','inspect','complete'])await assert.rejects(()=>adapter[method](x),/not confirmed/);
 for(const patch of [{capacityMode:'synthetic-rehearsal'},{automationEvidenceMode:'unknown'},{environment:'live'},{databaseMode:'production'}])
  assert.throws(()=>createTestProductReturn({...cfg,...patch}),/not confirmed/);
 assert.equal(connects,0);
});
