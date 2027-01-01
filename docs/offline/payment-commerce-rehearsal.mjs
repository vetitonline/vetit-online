// Real PostgreSQL combined adapter rehearsal. No reset, no remote endpoint,
// no actual provider calls. Only a fresh dedicated local PostgreSQL 15+ DB.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createHash,createHmac,randomUUID} from 'node:crypto';
import {createPostgresTestPaymentInbox} from '../../src/lib/payments/payment-inbox-postgres.server.js';
import {acceptRazorpayTestEvent} from '../../src/lib/payments/webhook-intake.server.js';
import {assessRecordedRazorpayEvent} from '../../src/lib/payments/payment-event-worker.server.js';
import {createRefundedHoldResolution} from '../../src/lib/payments/refunded-hold-resolution.server.js';
import {createExpiredCaptureRecovery} from '../../src/lib/payments/expired-capture-recovery.server.js';
import {createTestUnconfirmedOrderRecovery} from '../../src/lib/payments/unconfirmed-order-recovery.server.js';
import {testOrderReceipt} from '../../src/lib/payments/order-receipt.server.js';
import {createTestCheckoutAttemptStatus} from '../../src/lib/payments/checkout-attempt-status.server.js';
import {createSyntheticTestOrderOrchestrator} from '../../src/lib/payments/synthetic-test-order-orchestrator.server.js';
import {createTestPaymentExpiry} from '../../src/lib/payments/payment-aware-expiry.server.js';
import {createTestReturnPolicyAcceptance} from '../../src/lib/payments/return-policy-acceptance.server.js';
import {createTestCheckoutBinding} from '../../src/lib/payments/payment-checkout-binding.server.js';
import {createPaidTestOrder} from '../../src/lib/payments/paid-test-order.server.js';
import {createTestRefundLedger} from '../../src/lib/payments/test-refund-ledger.server.js';
import {createTestCancellation} from '../../src/lib/payments/test-cancellation.server.js';
import {createTestProductReturn,routineReturnMarketDay} from '../../src/lib/payments/test-product-return.server.js';
import {createTestPayableChargeAuthority} from '../../src/lib/commerce/payable-charge-authority.server.js';
import {createTestPayableCheckoutHost} from '../../src/lib/payments/payable-checkout-host.server.js';
import {requestPreparedPayableContext} from '../../src/lib/commerce/payable-prepare-client.js';
import {TEST_SUPABASE_ORIGIN} from '../../src/lib/supabase/test-endpoints.js';
import {createLockedReturnPolicyRegistryReader} from '../../src/lib/payments/return-policy-registry-reader.server.js';
import {readReview,readCatalogue,createLockedCheckout} from './payment-commerce-readers.mjs';
import {rehearseReturnEvidenceBinding} from './payment-return-evidence-binding-rehearsal.mjs';

const names=['payment-commerce-baseline.sql','authoritative-inventory.sql','authoritative-reservations.sql','payment-event-inbox.sql',
 'payment-checkout-bindings.sql','payment-order-receipts.sql','payment-aware-expiry.sql','payment-return-policy-acceptance.sql','payment-charge-authority.sql','payment-order-observation.sql','payment-refund-ledger.sql','payment-cancellation-ledger.sql','payment-return-ledger.sql','payment-recovery-capture.sql','payment-recovery-resolution.sql','payment-notification-auth-baseline.sql','payment-return-policy-registry-baseline.sql','payment-return-capacity-budget.sql','payment-return-evidence-bindings.sql','../../supabase/test-project/product-return-policies.proposal.sql','../../supabase/test-project/product-return-policy-releases.proposal.sql','../../supabase/test-project/customer-payment-notifications.proposal.sql'];
const sql=names.map(name=>readFileSync(new URL(name,import.meta.url),'utf8'));
for(const [i,name] of names.entries()){
 if(name.startsWith('payment-')||name.endsWith('customer-payment-notifications.proposal.sql'))assert.ok(sql[i].indexOf("current_database() <> 'vetit_payment_inbox_scratch'")>=0);
 assert.ok(!/^\s*\\/m.test(sql[i]),'Unexpanded psql directive');
 assert.ok(!/\b(?:drop\s+(?:schema|table|database)|truncate\s+table)\b/i.test(sql[i]),'Destructive fixture not permitted');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const args=process.argv.slice(2);
 if(args.length===1&&args[0]==='--check-fixtures')console.log('Combined fixture order and guards checked; no SQL executed.');
 else if(args.length)throw Error('Usage: node docs/offline/payment-commerce-rehearsal.mjs [--check-fixtures]');
 else await run();
}
// Reuse the exact full checkout/capture adapters and fixture installation in a
// fresh, separate loopback payment cluster; skip unrelated financial scenarios.
export async function runPairedPaidOrderRehearsal(verify){
 if(process.env.VETIT_FULL_PAID_RETURN_TESTS!=='1'||typeof verify!=='function')throw Error('Paired paid-order rehearsal disabled');
 return run(verify);
}
async function run(verifyPaired){
 const password=process.env.VETIT_PAYMENT_SCRATCH_PASSWORD;
 if(!password)throw Error('Set the dedicated disposable local password');
 const {default:pg}=await import('pg');
 const pool=new pg.Pool({host:'127.0.0.1',port:53672,user:'vetit_test',password,database:'vetit_payment_inbox_scratch',
  max:6,connectionTimeoutMillis:3000,statement_timeout:10000,application_name:'vetit_combined_scratch'});
 const accountId='acc_CombinedTest',scope={provider:'razorpay',environment:'test',accountId};
 const secret=Buffer.alloc(32,7),webhookSecret='synthetic-combined-webhook-secret';
 const cfg={enabled:true,databaseMode:'disposable-test',environment:'test',accountId,pool};
 // Only synthetic rates in this rehearsal. A real approved calculator must be configured separately.
 let chargeCalls=0;const calculate=async request=>{chargeCalls++;assert.equal(request.buyerId,undefined);assert.equal(request.holdAttempt,undefined);assert.doesNotMatch(JSON.stringify(request),/Synthetic Buyer|Synthetic Test Street/);
  return {state:'charges_reviewed',environment:'test',marketCode:'IN',currency:'INR',requestDigest:request.requestDigest,quoteId:'Synthetic-'+request.requestDigest,policyVersion:'synthetic-v1',expiresAtMs:request.holdExpiresAtMs-1000,
   delivery:request.sellerIds.map(sellerId=>({sellerId,serviceable:true,amountBasis:'all_in',amountMinor:4000})),tax:request.lines.map(l=>({inventoryId:l.inventoryId,treatment:'additional',additionalTaxMinor:1000}))};};
 const chargeAuthority=createTestPayableChargeAuthority({...cfg,secret,calculate});
 const payments=new Map(),refunds=new Map(),providerOrders=new Map();
 const lookup={orderByReceipt:async receipt=>providerOrders.get(receipt)??{state:'not_observed'},payment:async id=>payments.get(id),refund:async(paymentId,id)=>{const r=refunds.get(id);assert.equal(r?.paymentId,paymentId);return r;}};
 const inbox=createPostgresTestPaymentInbox(cfg);
 const attemptStatus=createTestCheckoutAttemptStatus(cfg);
 const status=async(f,state)=>assert.deepEqual(await attemptStatus.read({holdAttempt:f.holdAttempt,buyerId:f.buyerId}),{apiVersion:1,holdAttempt:f.holdAttempt,state});
 const unknownRecovery=createTestUnconfirmedOrderRecovery({...cfg,lookup});
 const recovery=createExpiredCaptureRecovery({...cfg,lookup});
 const resolution=createRefundedHoldResolution({...cfg,lookup});
 const expiry=createTestPaymentExpiry({...cfg,readLockedCheckout:createLockedCheckout(secret)});
 const binding=createTestCheckoutBinding({...cfg,readLockedCheckout:createLockedCheckout(secret),lookup});
 // Real candidate/release registry; all rows and policy text remain synthetic.
 const readPublished=createLockedReturnPolicyRegistryReader({readLockedCatalogue:readCatalogue});
 const policyAcceptance=createTestReturnPolicyAcceptance({...cfg,readLockedCheckout:createLockedCheckout(secret),readLockedPublishedPolicies:readPublished});
 const policyExpiry=createTestPaymentExpiry({...cfg,readLockedCheckout:createLockedCheckout(secret),returnPolicyAcceptance:policyAcceptance});
 const policyBinding=createTestCheckoutBinding({...cfg,readLockedCheckout:createLockedCheckout(secret),lookup,returnPolicyAcceptance:policyAcceptance});
 const order=createPaidTestOrder({...cfg,secret,lookup,readLockedReview:readReview,readLockedCatalogue:readCatalogue});
 const refundLedger=createTestRefundLedger({...cfg,lookup});
 const cancellation=createTestCancellation(cfg);
 const returns=createTestProductReturn({...cfg,readLockedRestockPolicy:async()=>({classification:'sealed_nonregulated_goods',restockAllowed:true,revision:'synthetic-v1'})});
 const q=(sql,params=[])=>pool.query(sql,params);
 const row=async(sql,params=[])=> (await q(sql,params)).rows[0];
 async function deliver(event,payload,eventId){
  const rawBody=Buffer.from(JSON.stringify({entity:'event',account_id:accountId,event,created_at:Math.floor(Date.now()/1000),payload}));
  const delivery={rawBody,eventId,signature:createHmac('sha256',webhookSecret).update(rawBody).digest('hex')};
  await acceptRazorpayTestEvent({configuration:{environment:'test',accountId,secret:webhookSecret},delivery,inbox});
  const claim=await inbox.claim();assert.ok(claim);
  const result=await assessRecordedRazorpayEvent({event:claim.event,readOrder:binding.readOrder,readRefund:refundLedger.readRefund,lookup});
  await inbox.finish(claim,result);return {result,digest:claim.event.bodyDigest};
 }
 const category=randomUUID(),sensitiveCategory=randomUUID(),actor=randomUUID(),policyReviewer=randomUUID();
 async function as(role,uid,fn,commit=false){
  assert.ok(['anon','authenticated','service_role','vetit_payment_notifier'].includes(role));
  const c=await pool.connect();
  try{await c.query('begin');await c.query('set local role '+role);await c.query("select set_config('request.jwt.claim.sub',$1,true)",[uid??'']);const result=await fn(c);await c.query(commit?'commit':'rollback');return result;}
  catch(e){await c.query('rollback');throw e;}finally{c.release();}
 }
 const noticeRpc=(uid,name,args=[],role='authenticated',commit=false)=>as(role,uid,async c=>(await c.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') result',args)).rows[0].result,commit);
 const registry=(uid,name,args=[])=>as('authenticated',uid,async c=>{
  await c.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({app_metadata:{vetit_admin:true,vetit_policy_release:uid===policyReviewer}})]);
  return (await c.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') result',args)).rows[0].result;
 },true);
 const command=(uid,x)=>registry(uid,'vetit_return_release_command',[JSON.stringify({...x,expectedActor:uid,confirmed:true})]);
 async function candidate(variantId,sensitive){
  const w=await registry(actor,'vetit_return_policy_workspace',[variantId]);
  assert.equal(w.state,'available');
  const revisionId=randomUUID(),scopeToken=w.scopeToken;
  assert.equal((await registry(actor,'vetit_save_return_policy_draft',[variantId,null,revisionId,scopeToken,sensitive?'sensitive_health':'ordinary_nonregulated',sensitive?'support_review':'window',sensitive?null:1,!sensitive,sensitive?null:100000,'TEST-POLICY-DOC',actor])).state,'saved');
  assert.equal((await registry(policyReviewer,'vetit_review_return_policy',[variantId,revisionId,scopeToken,'approved_candidate','TEST-REVIEW-DOC',policyReviewer])).state,'reviewed');
  return {variantId,revisionId,scopeToken,policyRevision:'RETURN-'+revisionId.toUpperCase()};
 }
 async function stageRelease(policy,disclosureText){
  const releaseId=randomUUID(),disclosureDigest=createHash('sha256').update(disclosureText).digest('hex');
  const {variantId,revisionId,scopeToken}=policy;
  assert.equal((await command(actor,{action:'stage',variantId,revisionId,scopeToken,releaseId,expectedReleaseId:policy.releaseId??null,
   reference:'TEST-RELEASE-DOC',locale:'en-IN',disclosureText})).state,'staged');
  return {...policy,releaseId,disclosureText,disclosureDigest};
 }
 async function approveRelease(p){
  const {variantId,revisionId,scopeToken,releaseId,disclosureDigest}=p;
  assert.equal((await command(policyReviewer,{action:'release',variantId,revisionId,scopeToken,releaseId,disclosureDigest,reference:'TEST-APPROVAL-DOC'})).state,'released');
  return p;
 }
 async function withdrawRelease(p){
  const {variantId,releaseId,disclosureDigest}=p;
  assert.equal((await command(policyReviewer,{action:'withdraw',variantId,releaseId,disclosureDigest,reference:'TEST-WITHDRAW-DOC'})).state,'withdrawn');
 }
 const notices=(uid,args=[])=>noticeRpc(uid,'vetit_my_payment_notifications',args);
 const notice=(uid,source,orderId,referenceId)=>noticeRpc(uid,'vetit_my_payment_notification',[source,orderId,referenceId]);
 const mark=(uid,source,orderId,referenceId)=>noticeRpc(uid,'vetit_mark_payment_notification_read',[source,orderId,referenceId],'authenticated',true);
 const missing={state:'not_found'};
 const assertNotice= (r,source,orderId,referenceId,status,amountMinor)=>{
  assert.deepEqual(Object.keys(r).sort(),['amountMinor','createdAt','currency','orderId','readAt','referenceId','source','status']);
  assert.deepEqual({...r,createdAt:undefined,readAt:undefined},{source,orderId,referenceId,status,amountMinor,currency:'INR',createdAt:undefined,readAt:undefined});
  assert.ok(Number.isFinite(Date.parse(r.createdAt)));
 };

 async function seed(suffix,mode='capture',expirySeconds=null,policyMode='legacy',pairedScope){
  // Explicit identities only in the opt-in paired test, never a provider/client input.
  if(pairedScope&&(!verifyPaired||Object.keys(pairedScope).sort().join(',')!=='buyerId,listingId,sellerId,variantId'||
   Object.values(pairedScope).some(v=>typeof v!=='string'||!(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/).test(v))))throw Error('Invalid paired fixture scope');
  const {buyerId=randomUUID(),sellerId=randomUUID(),listingId=randomUUID(),variantId=randomUUID()}=pairedScope??{};
  const addressId=randomUUID(),holdAttempt=randomUUID(),sku=randomUUID();
  const providerOrderId='order_'+suffix,paymentId='pay_'+suffix,revision='2026-12-22T10:00:00.123456Z';
  await q('insert into public.profiles values($1)',[buyerId]);
  await q("insert into public.businesses values($1,true,null,'verified')",[sellerId]);
  await q("insert into public.listings values($1,$2,'Synthetic product','product','published',null,$3)",[listingId,sellerId,policyMode==='sensitive'?sensitiveCategory:category]);
  await q("insert into public.listing_markets values($1,'IN','available','approved')",[listingId]);
  await q("insert into public.product_variants values($1,$2,true,'SYNTHETIC')",[variantId,listingId]);
  await q('insert into public.inventory_levels(id,business_id,product_variant_id,quantity_on_hand,quantity_reserved) values($1,$2,$3,10,0)',[sku,sellerId,variantId]);
  await q("insert into public.listing_prices(listing_id,product_variant_id,market_code,currency_code,status,valid_from,amount_minor) values($1,$2,'IN','INR','active',now()-interval '1 day',50000)",[listingId,variantId]);
  await q("insert into public.addresses(id,profile_id,updated_at,recipient_name,address_line1,city,state_region,postal_code,country_code) values($1,$2,$3,'Synthetic Buyer','Synthetic Test Street','Chennai','Tamil Nadu','600001','IN')",[addressId,buyerId,revision]);
  const acceptedQuote={[sku]:{listing:listingId,variant:variantId,seller:sellerId,qty:2,unitPaise:50000}};
  let h=await row('select vetit_stock.reserve_authoritative($1,$2,$3) as expires_at',[holdAttempt,buyerId,JSON.stringify(acceptedQuote)]);
  if(expirySeconds!==null)h=await row("update vetit_stock.authoritative_holds set expires_at=clock_timestamp()+($2::int*interval '1 second') where attempt=$1 returning expires_at",[holdAttempt,expirySeconds]);
  if(mode==='unpaid')return{buyerId,providerOrderId,paymentId,sku,sellerId,holdAttempt,expiresAtMs:h.expires_at.getTime()};
  const expiresAtMs=h.expires_at.getTime(),chargeKey={holdAttempt,buyerId,selection:{id:addressId,revision}};
  const apiOrigin='http://127.0.0.1',{handle:handler}=createTestPayableCheckoutHost({...cfg,supabaseUrl:TEST_SUPABASE_ORIGIN,apiOrigin,secret,calculatorMode:'synthetic-test',calculate,
   verifyRequest:async request=>request.headers.get('cookie')==='synthetic-session=verified'||request.headers.get('authorization')==='Bearer a.b.c'?{state:'authenticated',user:{id:buyerId,is_anonymous:false}}:{state:'unauthenticated'}});
  const prepareCommand={action:'prepare',holdAttempt,selection:chargeKey.selection};
  async function consent(command,expected=buyerId){const path=command.action==='prepare'?'/api/checkout/payable-prepare':'/api/checkout/payable-policy';
   const res=await handler(new Request(apiOrigin+path,{method:'POST',headers:{origin:apiOrigin,cookie:'synthetic-session=verified','content-type':'application/json','x-vetit-expected-user':expected},body:JSON.stringify(command)}));return {status:res.status,body:await res.json()};}
  const beforeCalls=chargeCalls;
  await assert.rejects(chargeAuthority.review({...chargeKey,buyerId:actor}));
  assert.equal(chargeCalls,beforeCalls);
  if(policyMode!=='legacy'){
   assert.equal((await consent(prepareCommand,actor)).status,401);assert.equal(chargeCalls,beforeCalls);
   // The real route records charges, but cannot admit the context without an approved release.
   assert.equal((await consent(prepareCommand)).status,503);assert.equal(chargeCalls,beforeCalls+1);
  }
  const pair=suffix==='Cancel'?await Promise.all([chargeAuthority.review(chargeKey),chargeAuthority.review(chargeKey)]):[await chargeAuthority.review(chargeKey)];
  const payable=pair[0];assert.equal(payable.totalMinor,105000);assert.deepEqual(pair,pair.map(()=>payable));
  const afterCalls=chargeCalls;assert.ok(afterCalls>=beforeCalls+1&&afterCalls<=beforeCalls+pair.length);
  assert.deepEqual(await chargeAuthority.review(chargeKey),payable);assert.equal(chargeCalls,afterCalls);
  assert.equal((await row('select count(*)::int n from vetit_stock.reviewed_checkouts where attempt=$1',[holdAttempt])).n,1);
  if(suffix==='Cancel'){
   await assert.rejects(q('update vetit_stock.reviewed_checkouts set charges=charges where attempt=$1',[holdAttempt]),/immutable/);
   await assert.rejects(q('delete from vetit_stock.reviewed_checkouts where attempt=$1',[holdAttempt]),/immutable/);
   await assert.rejects(chargeAuthority.review({...chargeKey,selection:{id:addressId,revision:'2026-12-22T10:00:00.123457Z'}}));
   await assert.rejects(as('authenticated',buyerId,c=>c.query('select * from vetit_stock.reviewed_checkouts')),e=>e.code==='42501');
  }
  if(mode==='no_intent'){
   await assert.rejects(binding.bind({holdAttempt,buyerId,providerOrder:{...scope,id:providerOrderId,status:'created',currency:'INR',amountMinor:105000,paidMinor:0,dueMinor:105000,attempts:0,receipt:testOrderReceipt(holdAttempt)}}),/Checkout binding unavailable/);
   await q('select vetit_stock.release_authoritative($1,$2)',[holdAttempt,buyerId]);
   return{buyerId,providerOrderId,paymentId,sku,sellerId,holdAttempt,expiresAtMs};
  }
  let acceptance=null,policy=null;
  const intentWorker=policyMode==='legacy'?expiry:policyExpiry,binder=policyMode==='legacy'?binding:policyBinding;
  if(policyMode!=='legacy'){
   const sensitive=policyMode==='sensitive';
   const disclosureText=sensitive?'Synthetic only: sensitive goods require specialist review.':'Synthetic only: change of mind, one day from delivery; product problems go to support.';
   policy=await candidate(variantId,sensitive);
   await assert.rejects(policyAcceptance.review({holdAttempt,buyerId}));
   policy=await stageRelease(policy,disclosureText);
   await assert.rejects(policyAcceptance.review({holdAttempt,buyerId}));
   await approveRelease(policy);
   assert.equal((await policyExpiry.prepareIntent({holdAttempt,buyerId})).reason,'return_policy_review_unavailable');
   // Shared native/browser preparation client traverses the real disposable route.
   const prepared=await requestPreparedPayableContext(prepareCommand,{enabled:true,baseUrl:apiOrigin,testApiOrigin:apiOrigin,expectedUserId:buyerId,accessToken:'a.b.c',fetchImpl:(url,init)=>handler(new Request(url,init))});
   assert.equal(prepared.holdAttempt,holdAttempt);assert.equal(prepared.expectedUserId,buyerId);assert.match(prepared.contextRevision,/^[a-f0-9]{64}$/);
   assert.equal(prepared.expiresAtMs,payable.expiresAtMs);assert.equal(chargeCalls,afterCalls);
   const reviewCommand={action:'review',holdAttempt};
   assert.equal((await consent(reviewCommand,actor)).status,401);
   const {body:shown}=await consent(reviewCommand);assert.equal(shown.state,'review_required');assert.equal(shown.lines[0].disclosureText,disclosureText);
   assert.equal(shown.totalMinor,105000);assert.equal(shown.manifestDigest,prepared.contextRevision);assert.equal(shown.lines[0].inventoryId,undefined);assert.equal(shown.lines[0].sellerId,undefined);
   await assert.rejects(policyAcceptance.review({holdAttempt,buyerId:actor}));
   const acceptInput={holdAttempt,buyerId,accepted:true,checkoutDigest:shown.checkoutDigest,manifestDigest:shown.manifestDigest};
   assert.equal((await policyAcceptance.accept({...acceptInput,manifestDigest:'f'.repeat(64)})).state,'review_changed');
   policy=await stageRelease(policy,disclosureText+' Synthetic revision two.');
   await assert.rejects(policyAcceptance.review({holdAttempt,buyerId})); // never fall back
   await approveRelease(policy);
   assert.equal((await policyAcceptance.accept(acceptInput)).state,'review_changed');
   // Accept the newly displayed release, with idempotent duplicate submissions.
   assert.equal((await consent({action:'accept',holdAttempt,accepted:true,checkoutDigest:shown.checkoutDigest,manifestDigest:shown.manifestDigest})).status,409);
   const {body:refreshed}=await consent(reviewCommand);
   const input={...acceptInput,manifestDigest:refreshed.manifestDigest};
   const acceptCommand={action:'accept',holdAttempt,accepted:true,checkoutDigest:input.checkoutDigest,manifestDigest:input.manifestDigest};
   const results=await Promise.all([consent(acceptCommand),consent(acceptCommand)]);
   assert.deepEqual(results.map(x=>x.status),[200,200]);
   const pair=results.map(x=>x.body);assert.deepEqual(pair.map(x=>x.state),['already_accepted','already_accepted']);
   assert.equal(pair[0].acceptedAtMs,pair[1].acceptedAtMs);acceptance=pair[0];
   await assert.rejects(q("update vetit_payments.return_policy_acceptances set accepted_at_ms=0 where hold_attempt=$1",[holdAttempt]),/immutable/);
   if(policyMode==='stale'){
    // Immutable supersession after acceptance must never produce an intent.
    await approveRelease(await stageRelease(policy,disclosureText+' Synthetic revision three.'));
    assert.equal((await policyExpiry.prepareIntent({holdAttempt,buyerId})).reason,'return_policy_review_unavailable');
    assert.equal((await policyAcceptance.review({holdAttempt,buyerId})).state,'new_checkout_required');
    await q('select vetit_stock.release_authoritative($1,$2)',[holdAttempt,buyerId]);
    return {sku,holdAttempt,buyerId};
   }
  }
  if(policyMode==='legacy'){
   assert.deepEqual(await intentWorker.prepareIntent({holdAttempt,buyerId}),{state:'intent_recorded',receipt:testOrderReceipt(holdAttempt)});
   assert.equal((await intentWorker.prepareIntent({holdAttempt,buyerId})).state,'recovery_only');
  }else{
   let creates=0;
   const orchestrator=createSyntheticTestOrderOrchestrator({...cfg,providerMode:'synthetic-test',intents:policyExpiry,binding:policyBinding,lookup,createOrder:async request=>{
    creates++;assert.deepEqual(request,{receipt:testOrderReceipt(holdAttempt),currency:'INR',amountMinor:105000});
    providerOrders.set(request.receipt,{state:'candidate',order:{...scope,id:providerOrderId,status:'created',currency:'INR',amountMinor:request.amountMinor,paidMinor:0,dueMinor:request.amountMinor,attempts:0,receipt:request.receipt}});
    return {id:providerOrderId};
   }});
   const key={holdAttempt,buyerId,checkoutDigest:acceptance.checkoutDigest,manifestDigest:acceptance.manifestDigest};
   assert.equal((await orchestrator.start({...key,manifestDigest:'0'.repeat(64)})).state,'unavailable');
   assert.equal(creates,0);
   const results=await Promise.all([orchestrator.start(key),orchestrator.start(key)]);
   assert.deepEqual(results.map(x=>x.state).sort(),['bound_test_order','recovery_required']);
   assert.equal(creates,1);
   assert.equal((await orchestrator.start(key)).state,'recovery_required');
   assert.equal(creates,1);
  }
  const fixture={buyerId,providerOrderId,paymentId,sku,sellerId,listingId,variantId,holdAttempt,expiresAtMs,policy,acceptance};
  if(mode==='intent')return fixture;
  if(policyMode==='legacy')assert.equal((await binder.bind({holdAttempt,buyerId,providerOrder:{...scope,id:providerOrderId,status:'created',currency:'INR',amountMinor:105000,paidMinor:0,dueMinor:105000,attempts:0,receipt:testOrderReceipt(holdAttempt)}})).state,'bound');
  if(mode==='bound')return fixture;
  payments.set(paymentId,{...scope,id:paymentId,orderId:providerOrderId,currency:'INR',status:'captured',captured:true,amountMinor:105000,amountRefundedMinor:0});
  const captured=await deliver('payment.captured',{payment:{entity:{entity:'payment',id:paymentId,order_id:providerOrderId,amount:105000,currency:'INR',status:'captured',captured:true}}},'evt_capture_'+suffix);
  assert.equal(captured.result.decision,'capture_candidate');assert.equal((await binding.recordCapture(captured.digest)).state,'capture_recorded_pending_order');
  return fixture;
 }
 async function recordRefund(s,requestId,reason,amount,suffix){
  assert.equal((await refundLedger.reserve({providerOrderId:s.providerOrderId,requestId,reason,amountMinor:amount})).state,'reserved');
  assert.ok(!(await notices(s.buyerId)).rows.some(r=>r.source==='refund'&&r.referenceId===requestId));
  const id='rfnd_'+suffix;refunds.set(id,{...scope,id,paymentId:s.paymentId,currency:'INR',amountMinor:amount,status:'processed'});
  assert.equal((await refundLedger.bindProviderRefund({requestId,providerRefundId:id})).state,'bound');
  assert.ok(!(await notices(s.buyerId)).rows.some(r=>r.source==='refund'&&r.referenceId===requestId));
  const e=await deliver('refund.processed',{refund:{entity:{entity:'refund',id,payment_id:s.paymentId,amount,currency:'INR',status:'processed'}}},'evt_refund_'+suffix);
  assert.equal(e.result.decision,'refund_candidate');
  assert.ok(!(await notices(s.buyerId)).rows.some(r=>r.source==='refund'&&r.referenceId===requestId));
  const p=payments.get(s.paymentId);p.amountRefundedMinor+=amount;if(p.amountRefundedMinor===p.amountMinor)p.status='refunded';
  return refundLedger.recordRefund(e.digest);
 }
 const stock=async sku=>row('select quantity_on_hand,quantity_reserved from public.inventory_levels where id=$1',[sku]);
 let locker,waiting=[];
 try{
  const identity=await row("select current_database() name,host(inet_server_addr()) address,current_setting('server_version_num')::int version");
  assert.equal(identity.name,'vetit_payment_inbox_scratch');assert.equal(identity.address,'127.0.0.1');assert.ok(identity.version>=150000,'PostgreSQL 15+ required');
  const existing=await row("select count(*)::int n from pg_namespace where nspname in ('vetit_stock','vetit_payments')");
  const tables=await row("select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p','v','m','f','S')");
  if(existing.n||tables.n)throw Error('Fresh local scratch database required; no reset performed');
  for(const fixture of sql)await q(fixture);
  await q('alter table vetit_stock.authoritative_holds add foreign key(consumed_order_id) references public.orders(id)');
  await q("insert into public.markets values('IN','INR','active')");
  await q("insert into public.categories(id,kind,moderation_status,slug) values($1,'product','active','pet-toys'),($2,'product','active','pet-health')",[category,sensitiveCategory]);await q('insert into public.profiles values($1),($2)',[actor,policyReviewer]);
  if(verifyPaired){
   // The verifier receives only isolated server-side adapters and the seed
   // function. No provider calls or money/stock return operation is permitted.
   await verifyPaired({cfg,q,row,seed,order,readPublished,withdrawRelease,stock});
   return;
  }
  const a=await seed('Cancel');
  await status(a,'confirmation_pending');
  assert.deepEqual(await attemptStatus.read({holdAttempt:a.holdAttempt,buyerId:actor}),{state:'not_found'});
  assert.deepEqual((await notices(a.buyerId)).rows,[]); // capture without a confirmed order
  // Prove two independent pooled sessions wait for the capture row, then converge.
  locker=await pool.connect();await locker.query('begin');
  await locker.query('select * from vetit_payments.capture_evidence where provider_order_id=$1 for update',[a.providerOrderId]);
  waiting=[order.confirm(a.providerOrderId),order.confirm(a.providerOrderId)];
  // Attach rejection handlers immediately; a timeout must not become unhandled.
  const both=Promise.all(waiting);both.catch(()=>{});
  const deadline=Date.now()+3000;
  while((await row("select count(*)::int n from pg_stat_activity where application_name='vetit_combined_scratch' and wait_event_type='Lock'")).n<2){
   if(Date.now()>deadline)throw Error('Expected independent order sessions to wait on capture row');
   await new Promise(resolve=>setTimeout(resolve,25));
  }
  await locker.query('commit');locker.release();locker=null;
  const results=await both;waiting=[];
  assert.deepEqual(results.map(x=>x.state).sort(),['already_confirmed','confirmed_test_order']);assert.equal(results[0].orderId,results[1].orderId);
  const orderId=results[0].orderId;
  await status(a,'order_recorded');
  const captureNotices=(await notices(a.buyerId)).rows;assert.equal(captureNotices.length,1);assertNotice(captureNotices[0],'payment',orderId,orderId,'capture_recorded',105000);
  assert.equal((await row('select count(*)::int n from public.fulfilment_items fi join public.fulfilments f on f.id=fi.fulfilment_id where f.order_id=$1',[orderId])).n,1);
  assert.deepEqual(await stock(a.sku),{quantity_on_hand:8,quantity_reserved:0});
  const requestId=randomUUID(),cancelKey={providerOrderId:a.providerOrderId,requestId};
  assert.equal((await cancellation.freeze({...cancelKey,actorId:actor})).state,'cancelled_awaiting_refund');
  assert.equal((await recordRefund(a,requestId,'customer_cancellation',105000,'Cancel')).state,'full_refund_recorded');
  const full=(await notices(a.buyerId)).rows;
  assert.equal(full.length,2);
  const fullRefund=full.find(r=>r.source==='refund');assertNotice(fullRefund,'refund',orderId,requestId,'refund_processed',105000);
  assertNotice(full.find(r=>r.source==='payment'),'payment',orderId,orderId,'capture_recorded',105000);
  assert.equal(fullRefund.readAt,null);
  const cursor=full[0],behind=await notices(a.buyerId,[cursor.createdAt,cursor.source,cursor.orderId,cursor.referenceId]);
  assert.deepEqual(behind.rows,full.slice(1));
  const prior=await row("select (select count(*)::int from vetit_payments.refund_requests) refund_count,(select count(*)::int from public.payments) payment_count,(select count(*)::int from public.inventory_movements) stock_count");
  const [firstMark,secondMark]=await Promise.all([mark(a.buyerId,'refund',orderId,requestId),mark(a.buyerId,'refund',orderId,requestId)]);
  assert.equal(firstMark.state,'read');assert.ok(firstMark.item.readAt);assert.deepEqual(firstMark,secondMark);assert.deepEqual((await notice(a.buyerId,'refund',orderId,requestId)).item,firstMark.item);
  assert.equal((await notice(a.buyerId,'payment',orderId,orderId)).item.readAt,null);
  assert.deepEqual(await mark(a.buyerId,'refund',orderId,requestId),firstMark);
  assert.deepEqual(await row("select (select count(*)::int from vetit_payments.refund_requests) refund_count,(select count(*)::int from public.payments) payment_count,(select count(*)::int from public.inventory_movements) stock_count"),prior);
  assert.equal((await cancellation.restore(cancelKey)).state,'cancelled_refunded_stock_restored');
  assert.equal((await cancellation.restore(cancelKey)).state,'already_restored');assert.deepEqual(await stock(a.sku),{quantity_on_hand:10,quantity_reserved:0});
  const b=await seed('Return','capture',null,'ordinary'),placed=await order.confirm(b.providerOrderId);
  assert.equal(placed.state,'confirmed_test_order');
  // Synthetic delivery observation, not the actual seller endpoint.
  await q("update public.fulfilments set status='delivered',carrier='Synthetic carrier',tracking_reference='SYNTHETIC',shipped_at=now(),delivered_at=now() where order_id=$1",[placed.orderId]);
  const item=await row('select id from public.order_items where order_id=$1',[placed.orderId]);
  const key={providerOrderId:b.providerOrderId,orderItemId:item.id,requestId:randomUUID()};
  const linked=await row(`select l.order_id,l.inventory_id,a.manifest_digest,a.accepted_at_ms,a.manifest from vetit_payments.order_return_policy_links l
   join vetit_payments.return_policy_acceptances a using(hold_attempt,manifest_digest) where l.order_item_id=$1`,[item.id]);
  assert.equal(linked.order_id,placed.orderId);assert.equal(linked.inventory_id,b.sku);assert.equal(linked.manifest_digest,b.acceptance.manifestDigest);
  assert.equal(Number(linked.accepted_at_ms),b.acceptance.acceptedAtMs);assert.equal(linked.manifest.lines[0].disclosureText,b.policy.disclosureText);
  assert.equal((await order.confirm(b.providerOrderId)).state,'already_confirmed');
  await assert.rejects(q('delete from vetit_payments.order_return_policy_links where order_item_id=$1',[item.id]),/immutable/);
  // Fixture-only evidence identities are stable for the synthetic request,
  // never actual staff inspection evidence or a provider approval.
  const syntheticInspections=new Map();
  const readLockedAutomationEvidence=async(client,x)=>{
   const {rows:[delivery]}=await client.query("select delivered_at from public.fulfilments where order_id=$1 and status='delivered'",[x.orderId]);
   const deliveredAtMs=new Date(delivery?.delivered_at).getTime();
   if(!syntheticInspections.has(x.requestId))syntheticInspections.set(x.requestId,randomUUID());
   const scope={orderItemId:x.orderItemId,listingId:x.listingId,variantId:x.variantId,businessId:x.businessId};
   const {rows:[inventory]}=await client.query('select id from public.inventory_levels where product_variant_id=$1 and business_id=$2 and stock_location is null',[x.variantId,x.businessId]);
   const [p]=inventory?await readPublished(client,[{inventoryId:inventory.id,listingId:x.listingId,variantId:x.variantId,sellerId:x.businessId,unitMinor:x.unitPriceMinor}]):[];
   return {claim:{requestId:x.requestId,orderId:x.orderId,orderItemId:x.orderItemId,reason:'changed_mind',quantity:1,deliveredAtMs,requestedAtMs:deliveredAtMs},
    // Deliberately untrusted historical policy: preview must IGNORE it and use
    // the immutable accepted order link instead. Only current review is read here.
    policy:{...scope,revision:'FORGED-POLICY',automationEnabled:false},
    currentReview:p&&{...scope,categorySlug:p.categorySlug,classification:p.classification,policyRevision:p.policyRevision,releaseId:p.releaseId,scopeToken:p.scopeToken,disclosureDigest:p.disclosureDigest,automationEnabled:p.automationEnabled,autoLimitMinor:p.autoLimitMinor},
    inspection:{inspectionId:syntheticInspections.get(x.requestId),requestId:x.requestId,orderItemId:x.orderItemId,quantityReceived:1,verified:true,verifiedReason:'changed_mind',disposition:'stock_review_candidate',recordedAtMs:x.nowMs},
    risk:{requestId:x.requestId,state:'clear',checkedAtMs:x.nowMs,validUntilMs:x.nowMs+60000,dailyRemainingMinor:100000},merchandiseOnlyVerified:true};
  };
  const automaticReturns=createTestProductReturn({...cfg,readLockedRestockPolicy:async()=>null,readLockedAutomationEvidence});
  const capacityReturns=createTestProductReturn({...cfg,readLockedRestockPolicy:async()=>null,readLockedAutomationEvidence,capacityMode:'synthetic-rehearsal'});
  const corroboratedPreview=createTestProductReturn({...cfg,readLockedRestockPolicy:async()=>null,readLockedAutomationEvidence,automationEvidenceMode:'corroborated-preview-rehearsal'});
  const capacityOther=await seed('ReturnCapacityOther','capture',null,'ordinary'),capacityOrder=await order.confirm(capacityOther.providerOrderId);
  assert.equal(capacityOrder.state,'confirmed_test_order');
  await q("update public.fulfilments set status='delivered',carrier='Synthetic carrier',tracking_reference='SYNTHETIC',shipped_at=now(),delivered_at=now() where order_id=$1",[capacityOrder.orderId]);
  const capacityItem=await row('select id from public.order_items where order_id=$1',[capacityOrder.orderId]);
  const otherKey={providerOrderId:capacityOther.providerOrderId,orderItemId:capacityItem.id,requestId:randomUUID()};
  const counts=()=>row("select (select count(*)::int from vetit_payments.return_requests) returns,(select count(*)::int from vetit_payments.refund_requests) refunds,(select count(*)::int from public.inventory_movements) moves");
  const countsBefore=await counts();
  assert.equal((await automaticReturns.previewAutomatic(key)).policyRevision,b.policy.policyRevision);
  // The historical synthetic inspection is not a mapped staff receipt. The
  // corroborated mode must not silently fall back to it or hold money/capacity.
  assert.equal((await corroboratedPreview.previewAutomatic(key)).reason,'inspection_review_required');
  assert.equal((await corroboratedPreview.holdRoutineCapacity(key)).reason,'routine_capacity_disabled');
  // A current marketplace authorization is mandatory in the new mode. The
  // earlier synthetic inspection would otherwise be eligible for changed mind.
  let marketplaceReads=0;
  const noMarketplaceAuthorization=createTestProductReturn({...cfg,readLockedRestockPolicy:async()=>null,readLockedAutomationEvidence,
   automationEvidenceMode:'authorized-marketplace-preview-rehearsal',readLockedAuthorizedMarketplaceEvidence:async()=>{marketplaceReads++;return null;}});
  assert.equal((await noMarketplaceAuthorization.previewAutomatic(key)).reason,'inspection_review_required');
  assert.equal(marketplaceReads,1);
  // The exact immutable accepted policy has no authority for problem-reason
  // automation. It must go to staff without even invoking the source reader;
  // source availability or corroboration cannot change purchase eligibility.
  for(const reason of ['damaged','wrong_item','not_as_described']){
   const excluded=createTestProductReturn({...cfg,readLockedRestockPolicy:async()=>null,
    readLockedAutomationEvidence:async(client,x)=>{
     const e=await readLockedAutomationEvidence(client,x);return {...e,claim:{...e.claim,reason}};
    },automationEvidenceMode:'authorized-marketplace-preview-rehearsal',
    readLockedAuthorizedMarketplaceEvidence:async()=>{marketplaceReads++;throw Error('Out-of-policy source read');}});
   assert.deepEqual(await excluded.previewAutomatic(key),{state:'manual_review',reason:'reason_not_approved_for_automation'});
   const batch=await excluded.previewAutomaticBatch({requests:[key]});
   assert.equal(batch.rows[0].reason,'reason_not_approved_for_automation');assert.equal(batch.executionApproved,false);
  }
  assert.equal(marketplaceReads,1);

  assert.equal((await noMarketplaceAuthorization.holdRoutineCapacity(key)).reason,'routine_capacity_disabled');
  assert.deepEqual(await counts(),countsBefore);
  await rehearseReturnEvidenceBinding({pool,pg,password,accountId,orderId:placed.orderId,key,policy:b.policy,
   preview:async read=>{
    const mappedPreview=createTestProductReturn({...cfg,readLockedRestockPolicy:async()=>null,automationEvidenceMode:'corroborated-preview-rehearsal',
     readLockedAutomationEvidence:async(client,x)=>{
      const existing=await readLockedAutomationEvidence(client,x),mapped=await read(client,x);
      assert.ok(mapped,'Approved synthetic source receipt must be readable under capture locks');
      return {...existing,...mapped,claim:{...existing.claim,reason:'damaged'}};
     }});
    assert.equal((await mappedPreview.previewAutomatic(key)).reason,'reason_not_approved_for_automation');
    assert.deepEqual(await counts(),countsBefore);
   }});
  const mixedBatch=await automaticReturns.previewAutomaticBatch({requests:[key,{...key,providerOrderId:'order_UnknownBatch',requestId:randomUUID()}]});
  assert.deepEqual(mixedBatch.summary,{routineCandidates:1,manualReview:1,unavailable:0});
  assert.equal(mixedBatch.rows[0].policyRevision,b.policy.policyRevision);
  assert.equal(mixedBatch.rows[1].reason,'delivered_item_unavailable');
  assert.equal(mixedBatch.executionApproved,false);
  const sharedBatch=await automaticReturns.previewAutomaticBatch({requests:[key,{...key,requestId:randomUUID()}]});
  assert.equal(sharedBatch.summary.routineCandidates,0);
  assert.equal(sharedBatch.reasonCounts.reused_item_or_inspection_review,2);
  assert.deepEqual(await counts(),countsBefore);
  // Capacity holds reserve only a synthetic internal risk budget, not money.
  assert.equal((await automaticReturns.holdRoutineCapacity(key)).reason,'routine_capacity_disabled');
  assert.equal((await capacityReturns.holdRoutineCapacity(key)).reason,'routine_daily_limit_unconfigured');
  await assert.rejects(capacityReturns.holdRoutineCapacity({...key,amountMinor:1}),/not confirmed/);
  assert.equal((await capacityReturns.previewAutomatic(otherKey)).state,'routine_candidate');
  const clock=Number((await row('select floor(extract(epoch from clock_timestamp())*1000)::bigint now_ms')).now_ms);
  const day=routineReturnMarketDay(clock);
  await q("insert into vetit_payments.routine_return_daily_limits(provider,environment,account_id,market_day,limit_minor,review_reference) values('razorpay','test',$1,$2,50000,'SYNTHETIC-CAP-REVIEW')",[accountId,day]);
  // Two different captures and otherwise valid claims must compete on the
  // same exact account/day lock. A single capacity hold can fit.
  locker=await pool.connect();await locker.query('begin');
  await locker.query("select market_day from vetit_payments.routine_return_daily_limits where provider='razorpay' and environment='test' and account_id=$1 and market_day=$2 for update",[accountId,day]);
  waiting=[capacityReturns.holdRoutineCapacity(key),capacityReturns.holdRoutineCapacity(otherKey)];
  const concurrent=Promise.all(waiting);concurrent.catch(()=>{});
  const capacityDeadline=Date.now()+3000;
  while((await row("select count(*)::int n from pg_stat_activity where application_name='vetit_combined_scratch' and wait_event_type='Lock'")).n<2){
   if(Date.now()>capacityDeadline)throw Error('Expected independent captures waiting on daily capacity lock');
   await new Promise(resolve=>setTimeout(resolve,25));
  }
  await locker.query('commit');locker.release();locker=null;
  const capacityResults=await concurrent;waiting=[];
  assert.deepEqual(capacityResults.map(x=>x.state).sort(),['capacity_held','manual_review']);
  assert.equal(capacityResults.find(x=>x.state==='manual_review').reason,'routine_daily_capacity_exhausted');
  assert.equal(capacityResults.find(x=>x.state==='capacity_held').executionApproved,false);
  const winner=capacityResults[0].state==='capacity_held'?key:otherKey,loser=winner===key?otherKey:key;
  assert.deepEqual(await capacityReturns.holdRoutineCapacity(winner),{state:'capacity_already_held',requestId:winner.requestId,executionApproved:false});
  assert.equal((await capacityReturns.holdRoutineCapacity({...winner,requestId:randomUUID()})).reason,'routine_capture_or_item_held');
  await assert.rejects(capacityReturns.holdRoutineCapacity({...loser,requestId:winner.requestId}),/not confirmed/);
  assert.equal((await capacityReturns.holdRoutineCapacity(loser)).reason,'routine_daily_capacity_exhausted');
  const held=await row('select count(*)::int n,coalesce(sum(amount_minor),0)::int amount from vetit_payments.routine_return_capacity_holds');
  assert.deepEqual(held,{n:1,amount:50000});
  assert.deepEqual(await row('select limit_minor::int,held_minor::int from vetit_payments.routine_return_daily_limits'),{limit_minor:50000,held_minor:50000});
  // Even a direct disposable fixture insert cannot exceed the locked cap.
  const loserOrder=loser===key?placed.orderId:capacityOrder.orderId;
  await assert.rejects(q(`insert into vetit_payments.routine_return_capacity_holds(provider,environment,account_id,market_day,request_id,provider_order_id,order_id,order_item_id,inspection_id,quantity,amount_minor,policy_revision,held_at_ms)
    values('razorpay','test',$1,$2,$3,$4,$5,$6,$7,1,50000,'SYNTHETIC-REVIEW',$8)`,[accountId,day,randomUUID(),loser.providerOrderId,loserOrder,loser.orderItemId,randomUUID(),clock]),/Routine return capacity exceeded/);
  assert.equal((await q('insert into vetit_payments.routine_return_capacity_holds select * from vetit_payments.routine_return_capacity_holds on conflict do nothing')).rowCount,0);
  await assert.rejects(q('update vetit_payments.routine_return_daily_limits set limit_minor=100000'),/immutable/);
  await assert.rejects(q('delete from vetit_payments.routine_return_capacity_holds'),/immutable/);
  await assert.rejects(q('update vetit_payments.routine_return_daily_limits set held_minor=0'),/immutable/);
  for(const role of ['anon','authenticated','service_role'])for(const table of ['routine_return_daily_limits','routine_return_capacity_holds'])await assert.rejects(as(role,b.buyerId,c=>c.query('select * from vetit_payments.'+table)),e=>e.code==='42501');
  assert.deepEqual(await row('select count(*)::int n,coalesce(sum(amount_minor),0)::int amount from vetit_payments.routine_return_capacity_holds'),held);
  assert.equal((await row('select held_minor::int from vetit_payments.routine_return_daily_limits')).held_minor,held.amount);
  assert.deepEqual(await counts(),countsBefore);
  await approveRelease(await stageRelease(b.policy,b.policy.disclosureText+' Synthetic superseding release.'));
  assert.equal((await automaticReturns.previewAutomatic(key)).reason,'current_policy_review_required');
  const changedBatch=await automaticReturns.previewAutomaticBatch({requests:[key]});
  assert.equal(changedBatch.rows[0].reason,'current_policy_review_required');
  assert.deepEqual(changedBatch.summary,{routineCandidates:0,manualReview:1,unavailable:0});
  assert.deepEqual((await row('select manifest from vetit_payments.return_policy_acceptances where hold_attempt=$1',[b.holdAttempt])).manifest,linked.manifest);
  assert.deepEqual(await counts(),countsBefore);
  assert.equal((await returns.previewAutomatic(key)).reason,'automation_evidence_unavailable');
  assert.equal((await returns.approve({...key,actorId:actor,quantity:1,refundMinor:50000})).state,'return_approved');
  assert.equal((await returns.inspect({...key,actorId:actor,inspectionId:randomUUID(),receivedQuantity:1,disposition:'restock',policyRevision:'synthetic-v1'})).state,'return_inspected');
  assert.equal((await recordRefund(b,key.requestId,'return_approved',50000,'Return')).state,'partial_refund_recorded');
  const partialNotices=(await notices(b.buyerId)).rows;assert.equal(partialNotices.length,2);
  assertNotice(partialNotices.find(r=>r.source==='refund'),'refund',placed.orderId,key.requestId,'refund_processed',50000);
  for(const [uid,source,oid,ref] of [[a.buyerId,'refund',placed.orderId,key.requestId],[b.buyerId,'payment',orderId,orderId],[a.buyerId,'refund',orderId,key.requestId],[actor,'payment',orderId,orderId]]){
   assert.deepEqual(await notice(uid,source,oid,ref),missing);assert.deepEqual(await mark(uid,source,oid,ref),missing);
  }
  assert.deepEqual((await notices(actor)).rows,[]);assert.equal((await notices(null)).state,'restricted');
  assert.equal((await notices(a.buyerId,[full[0].createdAt,null,orderId,requestId])).state,'invalid_request');
  await assert.rejects(noticeRpc(a.buyerId,'vetit_my_payment_notifications',[],'anon'),e=>e.code==='42501');
  for(const [role,sql] of [['authenticated','select * from vetit_payments.capture_evidence'],['authenticated','select * from vetit_payments.return_policy_acceptances'],['authenticated','select * from vetit_payments.order_return_policy_links'],['authenticated','select * from vetit_payment_notification.reads'],['vetit_payment_notifier','select delivery_address_snapshot from public.orders'],['vetit_payment_notifier','select body_digest from vetit_payments.capture_evidence'],['vetit_payment_notifier','select provider_refund_id from vetit_payments.refund_requests'],['vetit_payment_notifier','select * from vetit_payments.events'],['vetit_payment_notifier','select * from public.payments'],['vetit_payment_notifier','delete from vetit_payment_notification.reads'],['vetit_payment_notifier',"update vetit_payments.refund_requests set state='pending'"]])await assert.rejects(as(role,a.buyerId,c=>c.query(sql)),e=>e.code==='42501');
  await assert.rejects(as('vetit_payment_notifier',a.buyerId,c=>c.query("insert into vetit_payment_notification.reads(order_id,source,reference_id) values($1,'refund',$2)",[placed.orderId,key.requestId])),e=>e.code==='42501');
  assert.deepEqual(await row("select rolcanlogin,rolbypassrls,rolsuper,rolcreaterole,pg_has_role('authenticated','vetit_payment_notifier','MEMBER') member from pg_roles where rolname='vetit_payment_notifier'"),{rolcanlogin:false,rolbypassrls:false,rolsuper:false,rolcreaterole:false,member:false});
  assert.equal((await returns.complete(key)).state,'returned_stock_restored');assert.equal((await returns.complete(key)).state,'already_completed');
  assert.deepEqual(await stock(b.sku),{quantity_on_hand:9,quantity_reserved:0});
  // Protected states use real intent/binding and capture adapters. Shorten
  // only the synthetic unbound holds BEFORE intent, never a protected hold.
  // Old orders have no fabricated purchase terms. A sensitive item retains the
  // terms accepted before capture even if its release changes before confirmation.
  for(const [suffix,mode,reason] of [['LegacyPolicy','legacy','purchase_policy_unverified'],['SensitivePolicy','sensitive','sensitive_or_unclassified']]){
   const f=await seed(suffix,'capture',null,mode);
   if(mode==='sensitive')await withdrawRelease(f.policy);
   const confirmed=await order.confirm(f.providerOrderId);assert.equal(confirmed.state,'confirmed_test_order');
   await q("update public.fulfilments set status='delivered',carrier='Synthetic carrier',tracking_reference='SYNTHETIC',shipped_at=now(),delivered_at=now() where order_id=$1",[confirmed.orderId]);
   const line=await row('select id from public.order_items where order_id=$1',[confirmed.orderId]);
   assert.equal((await automaticReturns.previewAutomatic({providerOrderId:f.providerOrderId,orderItemId:line.id,requestId:randomUUID()})).reason,reason);
   assert.equal((await row('select count(*)::int n from vetit_payments.order_return_policy_links where order_item_id=$1',[line.id])).n,mode==='sensitive'?1:0);
  }
  const stalePolicy=await seed('StalePolicy','capture',null,'stale');
  assert.deepEqual(await stock(stalePolicy.sku),{quantity_on_hand:10,quantity_reserved:0});
  const noIntent=await seed('MissingIntent','no_intent');
  await status(noIntent,'not_recorded');
  assert.deepEqual(await stock(noIntent.sku),{quantity_on_hand:10,quantity_reserved:0});
  const unpaid=await seed('ExpiredUnpaid','unpaid',-1);
  const locked=await seed('ExpiredLocked','unpaid',-1);
  const intent=await seed('ExpiredIntent','intent',7);
  await status(intent,'recovery_required');
  // The order may not bind to a different reviewed checkout, even if the
  // total has not changed. The original marker remains protected.
  await assert.rejects(q(`insert into vetit_payments.checkout_bindings
   (provider,environment,account_id,provider_order_id,hold_attempt,buyer_id,checkout_digest,subtotal_minor,delivery_minor,tax_minor,total_minor,hold_expires_ms,bound_at_ms)
   select 'razorpay','test',$1,'order_MismatchedDigest',i.hold_attempt::text,i.buyer_id::text,
    repeat(case when left(i.checkout_digest,1)='a' then 'b' else 'a' end,64),100000,4000,1000,105000,i.payable_expires_ms,
    floor(extract(epoch from clock_timestamp())*1000)::bigint
   from vetit_payments.checkout_intents i where i.hold_attempt=$2`,[accountId,intent.holdAttempt]),/Checkout binding unavailable/);
  await assert.rejects(q(`insert into vetit_payments.checkout_bindings
   (provider,environment,account_id,provider_order_id,hold_attempt,buyer_id,checkout_digest,subtotal_minor,delivery_minor,tax_minor,total_minor,hold_expires_ms,bound_at_ms)
   select 'razorpay','test','acc_Wrong','order_WrongScope',i.hold_attempt::text,i.buyer_id::text,
    i.checkout_digest,100000,4000,1000,105000,i.payable_expires_ms,floor(extract(epoch from clock_timestamp())*1000)::bigint
   from vetit_payments.checkout_intents i where i.hold_attempt=$1`,[intent.holdAttempt]),/Checkout binding unavailable/);
  assert.equal((await unknownRecovery.observe(intent.holdAttempt)).reason,'unconfirmed_intent_unavailable');
  const bound=await seed('ExpiredBound','bound',7);
  const captured=await seed('ExpiredCaptured','capture',7);
  assert.equal((await expiry.prepareIntent({holdAttempt:unpaid.holdAttempt,buyerId:unpaid.buyerId})).state,'attention_required');
  await assert.rejects(q('select vetit_stock.release_authoritative($1,$2)',[intent.holdAttempt,intent.buyerId]),/Payment recovery required/);
  assert.deepEqual(await stock(intent.sku),{quantity_on_hand:10,quantity_reserved:2});
  await assert.rejects(q('select vetit_stock.release_authoritative($1,$2)',[bound.holdAttempt,bound.buyerId]),/Payment recovery required/);
  assert.deepEqual(await stock(bound.sku),{quantity_on_hand:10,quantity_reserved:2});
  await assert.rejects(q('select vetit_stock.release_expired_authoritative()'),/Payment-aware expiry drain required/);
  // Database clock, not a client timestamp, determines expiry.
  const until=Date.now()+12000;
  while(!(await row('select bool_and(expires_at<=clock_timestamp()) expired from vetit_stock.authoritative_holds where attempt=any($1::uuid[])',[[intent.holdAttempt,bound.holdAttempt,captured.holdAttempt]])).expired){
   if(Date.now()>until)throw Error('Synthetic expiry did not arrive');
   await new Promise(resolve=>setTimeout(resolve,50));
  }
  locker=await pool.connect();await locker.query('begin');
  await locker.query('select attempt from vetit_stock.authoritative_holds where attempt=$1 for update',[locked.holdAttempt]);
  const partial=await expiry.runCycle();
  assert.equal(partial.state,'bounded');assert.equal(partial.released,1);assert.equal(partial.queued,3);
  assert.deepEqual(await stock(locked.sku),{quantity_on_hand:10,quantity_reserved:2});
  await locker.query('commit');locker.release();locker=null;
  const drained=await expiry.runCycle();assert.equal(drained.state,'review_required');assert.equal(drained.released,1);assert.equal(drained.queued,0);
  for(const s of [unpaid,locked])assert.deepEqual(await stock(s.sku),{quantity_on_hand:10,quantity_reserved:0});
  for(const [s,reason] of [[intent,'provider_order_unconfirmed'],[bound,'payment_outcome_unverified'],[captured,'recorded_capture_without_order']]){
   assert.equal((await row('select reason from vetit_payments.expired_hold_reviews where hold_attempt=$1',[s.holdAttempt])).reason,reason);
   assert.deepEqual(await stock(s.sku),{quantity_on_hand:10,quantity_reserved:2});
   assert.equal((await row('select released_at from vetit_stock.authoritative_holds where attempt=$1',[s.holdAttempt])).released_at,null);
  }
  const again=await expiry.runCycle();assert.equal(again.state,'review_required');assert.equal(again.released+again.queued,0);
  assert.equal((await row('select count(*)::int n from vetit_payments.expired_hold_reviews')).n,3);
  // Unknown provider creation is correlated by the stored receipt only.
  // No-match/ambiguous lookup does not allow release, binding or recreation.
  const receipt=testOrderReceipt(intent.holdAttempt);
  const localIntent=await row('select account_id,receipt from vetit_payments.checkout_intents where hold_attempt=$1',[intent.holdAttempt]);
  assert.deepEqual(localIntent,{account_id:accountId,receipt});
  assert.equal((await unknownRecovery.observe(intent.holdAttempt)).reason,'provider_order_not_observed');
  providerOrders.set(receipt,{state:'ambiguous'});
  assert.equal((await unknownRecovery.observe(intent.holdAttempt)).reason,'provider_order_ambiguous');
  const observedOrder={...scope,id:intent.providerOrderId,receipt,currency:'INR',amountMinor:105000,paidMinor:0,dueMinor:105000,attempts:0,status:'created'};
  providerOrders.set(receipt,{state:'candidate',order:{...observedOrder,amountMinor:1,dueMinor:1}});
  assert.equal((await unknownRecovery.observe(intent.holdAttempt)).reason,'provider_order_mismatch');
  assert.equal((await row('select count(*)::int n from vetit_payments.unconfirmed_order_observations')).n,0);
  providerOrders.set(receipt,{state:'candidate',order:observedOrder});
  const observed=await Promise.all([unknownRecovery.observe(intent.holdAttempt),unknownRecovery.observe(intent.holdAttempt)]);
  assert.deepEqual(observed.map(x=>x.reason).sort(),['order_already_observed_review_required','order_observed_review_required']);
  assert.equal((await row('select count(*)::int n from vetit_payments.unconfirmed_order_observations')).n,1);
  assert.equal((await row('select count(*)::int n from vetit_payments.checkout_bindings where hold_attempt=$1',[intent.holdAttempt])).n,0);
  await assert.rejects(q("update vetit_payments.unconfirmed_order_observations set status='attempted' where hold_attempt=$1",[intent.holdAttempt]),/Order observation is immutable/);
  await assert.rejects(q('select vetit_stock.release_authoritative($1,$2)',[intent.holdAttempt,intent.buyerId]),/Payment recovery required/);
  assert.deepEqual(await stock(intent.sku),{quantity_on_hand:10,quantity_reserved:2});
  // A capture for the formerly unknown order must never become a normal
  // binding or capture. Signed inbox + freshly paid provider order + exact
  // captured payment are required, not the old created-state observation.
  const unknownEvent=await deliver('payment.captured',{payment:{entity:{entity:'payment',id:intent.paymentId,order_id:intent.providerOrderId,amount:105000,currency:'INR',status:'captured',captured:true}}},'evt_unknown_capture');
  assert.deepEqual(unknownEvent.result,{decision:'manual_review',reason:'unknown_order'});
  const candidate=await unknownRecovery.recordCapture(unknownEvent.digest);
  assert.equal(candidate.reason,'provider_order_capture_mismatch');
  providerOrders.set(receipt,{state:'candidate',order:{...observedOrder,status:'paid',paidMinor:105000,dueMinor:0,attempts:1}});
  payments.set(intent.paymentId,{...scope,id:intent.paymentId,orderId:intent.providerOrderId,currency:'INR',status:'captured',captured:true,amountMinor:105000,amountRefundedMinor:1});
  assert.equal((await unknownRecovery.recordCapture(unknownEvent.digest)).reason,'provider_payment_capture_mismatch');
  assert.equal((await row('select count(*)::int n from vetit_payments.unconfirmed_capture_observations')).n,0);
  // The reverse conflict must also fail: a previously normal-captured
  // payment identity cannot be accepted for this unbound observed order.
  const reused=await deliver('payment.captured',{payment:{entity:{entity:'payment',id:captured.paymentId,order_id:intent.providerOrderId,amount:105000,currency:'INR',status:'captured',captured:true}}},'evt_unknown_reused_capture');
  assert.equal(reused.result.reason,'unknown_order');
  await assert.rejects(q('select vetit_payments.record_unconfirmed_capture($1,$2,$3,$4,$5,$6)',[accountId,reused.digest,intent.holdAttempt,intent.providerOrderId,captured.paymentId,105000]),/Payment identifier requires review/);
  assert.equal((await row('select count(*)::int n from vetit_payments.unconfirmed_capture_observations')).n,0);
  payments.get(intent.paymentId).amountRefundedMinor=0;
  const unconfirmedCapture=await Promise.all([unknownRecovery.recordCapture(unknownEvent.digest),unknownRecovery.recordCapture(unknownEvent.digest)]);
  assert.deepEqual(unconfirmedCapture.map(r=>r.reason).sort(),['already_recorded','unconfirmed_capture_recorded']);
  assert.ok(unconfirmedCapture.every(r=>r.state==='manual_review'));
  assert.equal((await row('select count(*)::int n from vetit_payments.unconfirmed_capture_observations')).n,1);
  assert.equal((await row('select count(*)::int n from vetit_payments.capture_evidence where provider_order_id=$1',[intent.providerOrderId])).n,0);
  await assert.rejects(q('update vetit_payments.unconfirmed_capture_observations set amount_minor=1 where hold_attempt=$1',[intent.holdAttempt]),/Capture observation is immutable/);
  await assert.rejects(q('update vetit_stock.authoritative_holds set consumed_order_id=$2 where attempt=$1',[intent.holdAttempt,randomUUID()]),/Observed provider order requires recovery/);
  assert.deepEqual(await stock(intent.sku),{quantity_on_hand:10,quantity_reserved:2});
  assert.equal((await row('select count(*)::int n from vetit_payments.order_receipts where provider_order_id=$1',[intent.providerOrderId])).n,0);
  // Reusing the captured payment identity in a normal bound checkout must
  // fail independently of the server adapter and preserve both stock holds.
  await assert.rejects(q(`insert into vetit_payments.capture_evidence
   (provider,environment,account_id,provider_order_id,payment_id,body_digest,amount_minor,recorded_at_ms)
   values('razorpay','test',$1,$2,$3,$4,105000,1)`,[accountId,bound.providerOrderId,intent.paymentId,unknownEvent.digest]),/Payment identifier requires recovery/);
  await assert.rejects(q('select vetit_stock.release_authoritative($1,$2)',[intent.holdAttempt,intent.buyerId]),/Payment recovery required/);
  // A real signed inbox event delivered after expiry becomes recovery-only
  // evidence, not a paid order. Provider responses remain synthetic.
  payments.set(bound.paymentId,{...scope,id:bound.paymentId,orderId:bound.providerOrderId,currency:'INR',status:'captured',captured:true,amountMinor:105000,amountRefundedMinor:0});
  const late=await deliver('payment.captured',{payment:{entity:{entity:'payment',id:bound.paymentId,order_id:bound.providerOrderId,amount:105000,currency:'INR',status:'captured',captured:true}}},'evt_late_capture');
  assert.equal(late.result.decision,'manual_review');assert.equal(late.result.reason,'order_or_reservation_unavailable');
  payments.get(bound.paymentId).amountMinor=104999;
  assert.equal((await recovery.record(late.digest)).reason,'provider_mismatch_or_refunded');
  assert.equal((await row('select count(*)::int n from vetit_payments.recovery_captures')).n,0);
  payments.get(bound.paymentId).amountMinor=105000;
  const lateResults=await Promise.all([recovery.record(late.digest),recovery.record(late.digest)]);
  assert.deepEqual(lateResults.map(r=>r.state).sort(),['already_recorded','recovery_capture_recorded']);
  assert.equal((await row('select count(*)::int n from vetit_payments.recovery_captures')).n,1);
  assert.equal((await row('select count(*)::int n from vetit_payments.capture_evidence where provider_order_id=$1',[bound.providerOrderId])).n,1);
  assert.equal((await order.confirm(bound.providerOrderId)).state,'manual_review');
  assert.equal((await row('select count(*)::int n from vetit_payments.order_receipts where provider_order_id=$1',[bound.providerOrderId])).n,0);
  const recoveryRefundId=randomUUID();
  assert.equal((await resolution.resolve(recoveryRefundId)).reason,'full_recovery_refund_not_recorded');
  const recoveredRefund=await recordRefund(bound,recoveryRefundId,'payment_recovery',105000,'LateRecovery');
  assert.equal(recoveredRefund.state,'full_refund_recorded');
  assert.equal(recoveredRefund.reconciliationRequired,false);
  assert.deepEqual(await stock(bound.sku),{quantity_on_hand:10,quantity_reserved:2});
  await assert.rejects(q('select vetit_stock.release_authoritative($1,$2)',[bound.holdAttempt,bound.buyerId]),/Payment recovery required/);
  const verifiedRefund=refunds.get('rfnd_LateRecovery');
  verifiedRefund.amountMinor=104999;
  assert.equal((await resolution.resolve(recoveryRefundId)).reason,'provider_full_refund_mismatch');
  verifiedRefund.amountMinor=105000;
  // A second authoritative reservation and an unrelated reservation must
  // survive recovery; drift cannot borrow stock belonging to the second hold.
  const unrelatedAttempt=randomUUID();
  const quote=(await row('select accepted_quote from vetit_stock.authoritative_holds where attempt=$1',[bound.holdAttempt])).accepted_quote;
  await q('select vetit_stock.reserve_authoritative($1,$2,$3)',[unrelatedAttempt,bound.buyerId,JSON.stringify(quote)]);
  assert.deepEqual(await stock(bound.sku),{quantity_on_hand:10,quantity_reserved:4});
  await q('update public.inventory_levels set quantity_reserved=3 where id=$1',[bound.sku]);
  assert.equal((await resolution.resolve(recoveryRefundId)).reason,'stock_not_eligible');
  assert.deepEqual(await stock(bound.sku),{quantity_on_hand:10,quantity_reserved:3});
  assert.deepEqual((await notices(intent.buyerId)).rows,[]); // orderless recovery stays out of order-linked inbox
  console.log('Verified payment/refund inbox: actual paid-order/refund adapters, capture-only and pending/foreign/recovery exclusion, partial amount, exact cursor, immutable concurrent reads and least privilege passed.');
  await q('update public.inventory_levels set quantity_reserved=5 where id=$1',[bound.sku]);
  // Fail the actual release after receipt insertion; both must roll back.
  await q(`create function vetit_stock.rehearsal_fail_release() returns trigger language plpgsql as $$ begin
   if new.quantity_reserved<old.quantity_reserved then raise exception 'Synthetic release failure'; end if; return new; end $$`);
  await q('create trigger rehearsal_fail_release before update on public.inventory_levels for each row execute function vetit_stock.rehearsal_fail_release()');
  assert.equal((await resolution.resolve(recoveryRefundId)).state,'manual_review');
  assert.equal((await row('select count(*)::int n from vetit_payments.recovery_resolutions')).n,0);
  assert.deepEqual(await stock(bound.sku),{quantity_on_hand:10,quantity_reserved:5});
  await q('drop trigger rehearsal_fail_release on public.inventory_levels');
  const releaseResults=await Promise.all([resolution.resolve(recoveryRefundId),resolution.resolve(recoveryRefundId)]);
  assert.deepEqual(releaseResults.map(r=>r.state).sort(),['already_released','released']);
  await status(bound,'recovery_resolved');
  assert.deepEqual(await stock(bound.sku),{quantity_on_hand:10,quantity_reserved:3});
  assert.deepEqual((await notices(intent.buyerId)).rows,[]); // orderless recovery stays out of order-linked inbox
  console.log('Verified payment/refund inbox: actual paid-order/refund adapters, capture-only and pending/foreign/recovery exclusion, partial amount, exact cursor, immutable concurrent reads and least privilege passed.');
  assert.equal((await row('select count(*)::int n from vetit_payments.recovery_resolutions')).n,1);
  assert.equal((await row('select released_at from vetit_stock.authoritative_holds where attempt=$1',[unrelatedAttempt])).released_at,null);
  await assert.rejects(q('update vetit_stock.authoritative_holds set released_at=null where attempt=$1',[bound.holdAttempt]),/Payment recovery required/);
  assert.equal((await order.confirm(bound.providerOrderId)).state,'manual_review');
  // Complete the unknown-order capture path using the SAME refund ledger.
  // No ordinary binding, order receipt, public payment, sold-stock change
  // or provider mutation is introduced by this full recovery refund.
  const unknownRequest=randomUUID(),unknownRefund='rfnd_UnknownRecovery';
  assert.equal((await refundLedger.reserve({providerOrderId:intent.providerOrderId,requestId:unknownRequest,
    amountMinor:104999,reason:'payment_recovery'})).reason,'refund_reason_or_order_state');
  assert.equal((await refundLedger.reserve({providerOrderId:intent.providerOrderId,requestId:unknownRequest,
    amountMinor:105000,reason:'customer_cancellation'})).reason,'refund_reason_or_order_state');
  await assert.rejects(q(`insert into vetit_payments.refund_requests
   (provider,environment,account_id,request_id,provider_order_id,amount_minor,reason,state,reserved_at_ms,capture_kind)
   values('razorpay','test',$1,$2,$3,1,'payment_recovery','reserved',1,'unconfirmed')`,[accountId,unknownRequest,intent.providerOrderId]),/Full recovery refund required/);
  const approved={providerOrderId:intent.providerOrderId,requestId:unknownRequest,amountMinor:105000,reason:'payment_recovery'};
  assert.deepEqual((await Promise.all([refundLedger.reserve(approved),refundLedger.reserve(approved)])).map(r=>r.state).sort(),['already_reserved','reserved']);
  assert.equal((await refundLedger.reserve({...approved,requestId:randomUUID()})).reason,'refund_budget_unavailable');
  assert.equal((await resolution.resolve(unknownRequest)).reason,'full_recovery_refund_not_recorded');
  await assert.rejects(q(`insert into vetit_payments.recovery_resolutions
   (hold_attempt,provider,environment,account_id,provider_order_id,request_id,amount_minor,release_xid,capture_kind)
   values($1,'razorpay','test',$2,$3,$4,105000,pg_current_xact_id(),'unconfirmed')`,[intent.holdAttempt,accountId,intent.providerOrderId,unknownRequest]),/Recovery receipt unavailable/);
  refunds.set(unknownRefund,{...scope,id:unknownRefund,paymentId:intent.paymentId,currency:'INR',amountMinor:104999,status:'processed'});
  assert.equal((await refundLedger.bindProviderRefund({requestId:unknownRequest,providerRefundId:unknownRefund})).reason,'provider_refund_mismatch');
  refunds.get(unknownRefund).amountMinor=105000;
  assert.equal((await refundLedger.bindProviderRefund({requestId:unknownRequest,providerRefundId:unknownRefund})).state,'bound');
  assert.equal((await resolution.resolve(unknownRequest)).reason,'full_recovery_refund_not_recorded');
  const unknownRefundEvent=await deliver('refund.processed',{refund:{entity:{entity:'refund',id:unknownRefund,payment_id:intent.paymentId,amount:105000,currency:'INR',status:'processed'}}},'evt_unknown_recovery_refund');
  assert.equal(unknownRefundEvent.result.decision,'refund_candidate');
  payments.get(intent.paymentId).amountRefundedMinor=105000;
  assert.equal((await refundLedger.recordRefund(unknownRefundEvent.digest)).reason,'provider_refund_total_mismatch');
  payments.get(intent.paymentId).status='refunded';
  assert.equal((await refundLedger.recordRefund(unknownRefundEvent.digest)).state,'full_refund_recorded');
  assert.equal((await refundLedger.recordRefund(unknownRefundEvent.digest)).state,'already_recorded');
  assert.deepEqual(await stock(intent.sku),{quantity_on_hand:10,quantity_reserved:2});
  await assert.rejects(q("update vetit_payments.refund_requests set state='reserved' where request_id=$1",[unknownRequest]),/Unconfirmed refund is immutable/);
  await assert.rejects(q('select vetit_stock.release_authoritative($1,$2)',[intent.holdAttempt,intent.buyerId]),/Payment recovery required/);
  refunds.get(unknownRefund).amountMinor=104999;
  assert.equal((await resolution.resolve(unknownRequest)).reason,'provider_full_refund_mismatch');
  refunds.get(unknownRefund).amountMinor=105000;
  const unknownRelease=await Promise.all([resolution.resolve(unknownRequest),resolution.resolve(unknownRequest)]);
  assert.deepEqual(unknownRelease.map(x=>x.state).sort(),['already_released','released']);
  await status(intent,'recovery_resolved');
  assert.deepEqual(await stock(intent.sku),{quantity_on_hand:10,quantity_reserved:0});
  assert.equal((await row('select capture_kind from vetit_payments.recovery_resolutions where hold_attempt=$1',[intent.holdAttempt])).capture_kind,'unconfirmed');
  assert.equal((await row('select count(*)::int n from vetit_payments.checkout_bindings where hold_attempt=$1',[intent.holdAttempt])).n,0);
  assert.equal((await row('select count(*)::int n from vetit_payments.order_receipts where hold_attempt=$1',[intent.holdAttempt])).n,0);
  assert.equal((await row('select count(*)::int n from public.payments where provider_payment_reference=$1',[intent.paymentId])).n,0);
  await assert.rejects(q('update vetit_stock.authoritative_holds set released_at=null where attempt=$1',[intent.holdAttempt]),/Payment recovery required/);
  assert.deepEqual(await stock(bound.sku),{quantity_on_hand:10,quantity_reserved:3});
  assert.deepEqual((await notices(intent.buyerId)).rows,[]); // orderless recovery stays out of order-linked inbox
  console.log('Verified payment/refund inbox: actual paid-order/refund adapters, capture-only and pending/foreign/recovery exclusion, partial amount, exact cursor, immutable concurrent reads and least privilege passed.');
  console.log('Combined PostgreSQL synthetic capture/order lock race, cancellation, refund, inspected return, payment-aware expiry, late-capture recovery, unconfirmed capture full refund, and protected stock release passed.');
 }finally{
  if(locker){try{await locker.query('rollback');}finally{locker.release(true);}}
  await Promise.allSettled(waiting);await pool.end();
 }
}
