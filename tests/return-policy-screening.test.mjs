import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {returnCategorySignal,returnSafetyLane,returnSafetyCopy,returnSafetyEnabled,nativeReturnSafetyEnabled} from '../src/lib/commerce/return-policy-screening.js';
import {planRoutineReturnRefund} from '../src/lib/payments/return-automation.server.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const line={orderId:id(1),orderItemId:id(2),listingId:id(3),variantId:id(4),businessId:id(5),quantity:3,unitPriceMinor:1000,purchasedAtMs:1000};
const scope={orderItemId:line.orderItemId,listingId:line.listingId,variantId:line.variantId,businessId:line.businessId};
const claim={requestId:id(6),orderId:line.orderId,orderItemId:line.orderItemId,reason:'changed_mind',quantity:2,requestedAtMs:3000,deliveredAtMs:2000};
const policy={...scope,snapshotState:'accepted_at_checkout',marketCode:'IN',currencyCode:'INR',revision:'POLICY-V1',releaseId:id(21),scopeToken:'a'.repeat(64),disclosureDigest:'b'.repeat(64),acceptedAtMs:1000,returnWindowMs:2000,eligibleReasons:['changed_mind','damaged'],autoLimitMinor:2000,classification:'ordinary_nonregulated',categorySlug:'pet-toys',automationEnabled:true};
const currentReview={...scope,classification:'ordinary_nonregulated',categorySlug:'pet-toys',policyRevision:'POLICY-V1',releaseId:policy.releaseId,scopeToken:policy.scopeToken,disclosureDigest:policy.disclosureDigest,automationEnabled:true,autoLimitMinor:2000};
const inspection={inspectionId:id(7),requestId:claim.requestId,orderItemId:line.orderItemId,quantityReceived:2,verified:true,verifiedReason:'changed_mind',disposition:'stock_review_candidate',recordedAtMs:4000};
const risk={requestId:claim.requestId,state:'clear',checkedAtMs:4000,validUntilMs:5000,dailyRemainingMinor:2000};
const payment={scopeVerified:true,currencyCode:'INR',merchandiseOnlyVerified:true,remainingMinor:2000,remainingDeliveredQuantity:2};
const input={line,claim,policy,currentReview,inspection,risk,payment,nowMs:5000};
test('exact reviewed taxonomy risk hints, unknown or mixed categories fail closed, sensitive claims keep a problem review path',()=>{
 for(const slug of ['dog-food','kitty-food-unknown','pet-health','livestock-feed','live-animals','aquatic-water-care','pet-toys','pet-supplies','pet-bedding','farm-equipment'])
  assert.ok(['consumable','sensitive','ordinary_candidate','unclassified'].includes(returnCategorySignal(slug)));
 assert.equal(returnCategorySignal('dog-food'),'consumable');assert.equal(returnCategorySignal('livestock-supplements'),'consumable');
 assert.equal(returnCategorySignal('pet-health'),'sensitive');assert.equal(returnCategorySignal('medicines'),'sensitive');
 assert.equal(returnCategorySignal('pet-toys'),'ordinary_candidate');assert.equal(returnCategorySignal('pet-bedding'),'unclassified');assert.equal(returnCategorySignal('DOG-FOOD'),'unclassified');
 for(const slug of ['dog-food','medicines','pet-toys','unknown'])for(const reason of ['damaged','wrong_item','not_as_described','other'])assert.equal(returnSafetyLane(slug,reason).lane,'problem_review');
 assert.equal(returnSafetyLane('dog-food','changed_mind').lane,'special_handling');assert.equal(returnSafetyLane('pet-toys','changed_mind').lane,'sku_policy_review');assert.equal(returnSafetyLane(null,'changed_mind').lane,'policy_review');
 assert.match(returnSafetyCopy('en').rights,/Damaged, incorrect, or misdescribed/);assert.notEqual(returnSafetyCopy('en').pending,returnSafetyCopy('hi').pending);
});
test('category safety advisory is default-off and native requires a verified exact Test build',()=>{
 assert.equal(returnSafetyEnabled(TEST_SUPABASE_ORIGIN,'true'),true);
 for(const [origin,flag] of [[TEST_SUPABASE_ORIGIN,'false'],[TEST_SUPABASE_ORIGIN,undefined],['https://vetit.online','true']])assert.equal(returnSafetyEnabled(origin,flag),false);
 assert.equal(nativeReturnSafetyEnabled(TEST_SUPABASE_ORIGIN,'true','a'.repeat(40)),true);
 assert.equal(nativeReturnSafetyEnabled(TEST_SUPABASE_ORIGIN,'true',undefined),false);assert.equal(nativeReturnSafetyEnabled(TEST_SUPABASE_ORIGIN,'true','short'),false);
});
test('routine candidate requires accepted exact purchase policy, current SKU review, inspection, risk and available payment budget',()=>{
 const result=planRoutineReturnRefund(input);
 assert.deepEqual(result,{state:'routine_candidate',requestId:claim.requestId,orderItemId:line.orderItemId,quantity:2,amountMinor:2000,policyRevision:'POLICY-V1',inspectionId:inspection.inspectionId});
 for(const missing of ['line','claim','policy','currentReview','inspection','risk','payment','nowMs'])assert.equal(planRoutineReturnRefund({...input,[missing]:undefined}).state,'manual_review');
 for(const patch of [
  {policy:{...policy,acceptedAtMs:line.purchasedAtMs+1}},{policy:{...policy,snapshotState:'current_catalogue_only'}},{policy:{...policy,variantId:id(99)}},{policy:{...policy,automationEnabled:false}},
  {policy:{...policy,classification:'sealed_consumable'}},{policy:{...policy,categorySlug:'pet-health'}},{policy:{...policy,categorySlug:'unknown'}},
  {currentReview:{...currentReview,classification:'unknown'}},{currentReview:{...currentReview,categorySlug:'dog-food'}},{currentReview:{...currentReview,policyRevision:'POLICY-V2'}},{currentReview:{...currentReview,releaseId:id(22)}},{currentReview:{...currentReview,disclosureDigest:'c'.repeat(64)}},{currentReview:{...currentReview,automationEnabled:false}},
  {claim:{...claim,quantity:4}},{claim:{...claim,requestedAtMs:4001}},{claim:{...claim,reason:'wrong_item'}},{claim:{...claim,requestedAtMs:1999}},
  {inspection:{...inspection,verified:false}},{inspection:{...inspection,verifiedReason:'damaged'}},{inspection:{...inspection,quantityReceived:1}},{inspection:{...inspection,disposition:'specialist_review'}},
  {risk:{...risk,state:'unknown'}},{risk:{...risk,validUntilMs:4999}},{risk:{...risk,dailyRemainingMinor:1999}},
  {payment:{...payment,scopeVerified:false}},{payment:{...payment,merchandiseOnlyVerified:false}},{payment:{...payment,remainingMinor:1999}},{payment:{...payment,remainingDeliveredQuantity:1}},
  {policy:{...policy,autoLimitMinor:1999}},{currentReview:{...currentReview,autoLimitMinor:1999}}
 ])assert.equal(planRoutineReturnRefund({...input,...patch}).state,'manual_review',JSON.stringify(patch));
});
test('even expressly allowed remedy claims do not automate sensitive goods; ordinary verified defects may be candidates but never imply refund or restock',()=>{
 for(const categorySlug of ['dog-food','pet-health','live-animals','custom-unknown']){
  const got=planRoutineReturnRefund({...input,claim:{...claim,reason:'damaged'},inspection:{...inspection,verifiedReason:'damaged'},policy:{...policy,categorySlug},currentReview:{...currentReview,categorySlug}});
  assert.deepEqual(got,{state:'manual_review',reason:'sensitive_or_unclassified'});
 }
 const got=planRoutineReturnRefund({...input,claim:{...claim,reason:'damaged'},inspection:{...inspection,verifiedReason:'damaged',disposition:'do_not_restock'}});
 assert.equal(got.state,'routine_candidate');assert.equal(got.refunded,undefined);assert.equal(got.restock,undefined);
});
test('staff and customer surfaces share screening, with guarded staff-only category SQL and no policy or payment mutation',()=>{
 const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
 assert.match(read('src/pages/products/[id].astro'),/returnSafetyEnabled/);assert.match(read('mobile/App.tsx'),/nativeReturnSafetyEnabled/);
 assert.match(read('src/pages/admin/return-requests.astro'),/returnSafetyLane\(row.currentCategorySlug,row.reason\)/);
 const sql=read('supabase/test-project/customer-return-safety.proposal.sql');
 assert.match(sql,/Disposable loopback marketplace database required/);assert.match(sql,/vetit_return_intake.staff\(\)/);assert.match(sql,/l.business_id=i.business_id/);
 assert.doesNotMatch(sql,/\b(update|insert into|delete from) public\.(orders|payments|inventory_levels|fulfilments)\b/i);
});
