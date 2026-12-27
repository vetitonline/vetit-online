import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {buildReturnPolicyManifest,returnPolicyManifestDigest,createTestReturnPolicyAcceptance,acceptedPoliciesForOrder,readPurchasedReturnPolicy} from '../src/lib/payments/return-policy-acceptance.server.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const checkout={state:'payable_reviewed',holdState:'active',marketCode:'IN',currency:'INR',holdAttempt:id(1),buyerId:id(2),checkoutDigest:'a'.repeat(64),expiresAtMs:9000,subtotalMinor:3000,deliveryMinor:400,taxMinor:100,totalMinor:3500};
const line={inventoryId:id(3),listingId:id(4),variantId:id(5),sellerId:id(6),quantity:2,unitMinor:1000};
const other={inventoryId:id(7),listingId:id(8),variantId:id(9),sellerId:id(10),quantity:1,unitMinor:1000};
const disclosureText='Synthetic only: example policy and product problem support.';
const policy=l=>({...l,state:'published_test_policy',marketCode:'IN',currencyCode:'INR',scopeToken:'b'.repeat(64),categorySlug:'pet-toys',releaseId:id(35),locale:'en-IN',approvalReference:'APPROVAL-TEST',title:'Synthetic product',sellerSku:'SYNTHETIC',policyRevision:'RETURN-TEST-1',
 policyReference:'TERMS-TEST',reviewReference:'REVIEW-TEST',releaseReference:'RELEASE-TEST',classification:'ordinary_nonregulated',changeMind:'window',windowDays:14,
 automationEnabled:true,autoLimitMinor:2000,disclosureText,disclosureDigest:createHash('sha256').update(disclosureText).digest('hex')});
const policies=[policy(line),policy(other)],lines=[line,other];
const manifest=buildReturnPolicyManifest(checkout,lines,policies),manifestDigest=returnPolicyManifestDigest(manifest);
const record={hold_attempt:checkout.holdAttempt,buyer_id:checkout.buyerId,checkout_digest:checkout.checkoutDigest,manifest_digest:manifestDigest,manifest,accepted_at_ms:'1000'};
const binding={hold_attempt:checkout.holdAttempt,buyer_id:checkout.buyerId,checkout_digest:checkout.checkoutDigest,policy_acceptance_digest:manifestDigest,bound_at_ms:'2000'};
const bought={orderId:id(11),orderItemId:id(12),listingId:line.listingId,variantId:line.variantId,businessId:line.sellerId,quantity:2,unitPriceMinor:1000,purchasedAtMs:2500};
const link={order_id:bought.orderId,order_item_id:bought.orderItemId,hold_attempt:checkout.holdAttempt,inventory_id:line.inventoryId,manifest_digest:manifestDigest};
const reader=(r=record,l=link)=>({query:async(sql)=>({rows:[sql.includes('order_return_policy_links')?l:r].filter(Boolean)})});
test('every line, buyer, charge review and exact released policy text is bound in a deterministic manifest',()=>{
 assert.equal(manifest.lines.length,2);
 assert.equal(returnPolicyManifestDigest(buildReturnPolicyManifest(checkout,[other,line],[policy(other),policy(line)])),manifestDigest);
 assert.notEqual(returnPolicyManifestDigest(buildReturnPolicyManifest({...checkout,buyerId:id(33)},lines,policies)),manifestDigest);
 for(const change of [{releaseId:id(36)},{approvalReference:'NEW-APPROVAL'},{releaseReference:'NEW-RELEASE'},{reviewReference:'NEW-REVIEW'},{scopeToken:'c'.repeat(64)},{windowDays:7},{autoLimitMinor:1000}]){
  assert.notEqual(returnPolicyManifestDigest(buildReturnPolicyManifest(checkout,lines,[{...policies[0],...change},policies[1]])),manifestDigest);
 }
 const text='Different disclosed text';
 assert.notEqual(returnPolicyManifestDigest(buildReturnPolicyManifest(checkout,lines,[{...policies[0],disclosureText:text,disclosureDigest:createHash('sha256').update(text).digest('hex')},policies[1]])),manifestDigest);
});
test('reject incomplete, duplicate, unreviewed, foreign, altered and unsuitable release data',()=>{
 for(const p of [[policies[0]],[policies[0],policies[0]],...[{state:'approved_candidate'},{reviewReference:null},{releaseReference:null},{scopeToken:'invalid'},{sellerId:id(31)},{variantId:id(32)},
 {disclosureText:'changed'},{categorySlug:'pet-health'},{marketCode:'GB'},{classification:'sensitive_health'},{autoLimitMinor:null},{windowDays:null}].map(p=>[{...policies[0],...p},policies[1]])])
  assert.throws(()=>buildReturnPolicyManifest(checkout,lines,p));
 assert.throws(()=>buildReturnPolicyManifest({...checkout,totalMinor:3000},lines,policies));
 assert.throws(()=>buildReturnPolicyManifest({...checkout,subtotalMinor:1000},lines,policies));
 assert.throws(()=>buildReturnPolicyManifest(checkout,[line,{...other,variantId:line.variantId}],policies));
 assert.throws(()=>createTestReturnPolicyAcceptance({enabled:true,environment:'live',databaseMode:'production'}));
});
test('paid order uses immutable accepted line set and rejects changed scope or corrupt history; old orders stay unverified',async()=>{
 assert.equal((await acceptedPoliciesForOrder(reader(),binding,checkout,lines)).manifestDigest,manifestDigest);
 assert.equal(await acceptedPoliciesForOrder(reader(),{...binding,policy_acceptance_digest:null},checkout,lines),null);
 await assert.rejects(acceptedPoliciesForOrder(reader({...record,manifest_digest:'d'.repeat(64)}),binding,checkout,lines));
 await assert.rejects(acceptedPoliciesForOrder(reader({...record,accepted_at_ms:'2001'}),binding,checkout,lines));
 await assert.rejects(acceptedPoliciesForOrder(reader(),binding,checkout,[{...line,quantity:1},other]));
 await assert.rejects(acceptedPoliciesForOrder(reader(),binding,{...checkout,checkoutDigest:'f'.repeat(64)},lines));
});
test('refund planner receives the historic purchase terms only from the exact immutable order line',async()=>{
 const p=await readPurchasedReturnPolicy(reader(),bought,line.inventoryId,binding);
 assert.equal(p.snapshotState,'accepted_at_checkout');assert.equal(p.acceptedAtMs,1000);assert.equal(p.returnWindowMs,14*86400000);
 assert.deepEqual(p.eligibleReasons,['changed_mind']);assert.equal(p.revision,policy(line).policyRevision);
 for(const bad of [{...bought,businessId:id(31)},{...bought,quantity:1},{...bought,purchasedAtMs:999}])
  assert.equal(await readPurchasedReturnPolicy(reader(),bad,line.inventoryId,binding),null);
 assert.equal(await readPurchasedReturnPolicy(reader(record,{...link,inventory_id:other.inventoryId}),bought,line.inventoryId,binding),null);
 assert.equal(await readPurchasedReturnPolicy(reader(),bought,line.inventoryId,{...binding,policy_acceptance_digest:null}),null);
});
test('scratch-only private append-only evidence; no refund, stock, or policy publication route',()=>{
 const sql=readFileSync(new URL('../docs/offline/payment-return-policy-acceptance.sql',import.meta.url),'utf8');
 assert.match(sql,/current_database\(\) <> 'vetit_payment_inbox_scratch'/);
 assert.match(sql,/acceptance must precede payment intent/);assert.match(sql,/Purchase return policy link is immutable/);
 assert.doesNotMatch(sql,/\b(insert into|update|delete from) public\.(orders|payments|inventory_levels)/i);
 const preview=readFileSync(new URL('../src/lib/payments/test-product-return.server.js',import.meta.url),'utf8');
 assert.match(preview,/readPurchasedReturnPolicy\(client,line,s.sku,s.b\)/);assert.doesNotMatch(preview,/policy:e.policy/);
});
