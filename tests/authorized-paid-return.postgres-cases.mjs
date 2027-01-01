// Full paid-order + genuine marketplace inspection rehearsal. Two fresh
// loopback clusters, synthetic provider events, no refund/stock operation.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {runPairedPaidOrderRehearsal} from '../docs/offline/payment-commerce-rehearsal.mjs';
import {createLockedAuthorizedMarketplaceBindingReader} from '../src/lib/payments/authorized-marketplace-binding-reader.server.js';
import {createTestProductReturn} from '../src/lib/payments/test-product-return.server.js';
import {corroborationDigest} from '../src/lib/payments/verified-return-evidence.server.js';

export async function verifyFullAuthorizedPaidReturn({sourceScope,createSourceEvidence}){
 if(process.env.VETIT_FULL_PAID_RETURN_TESTS!=='1')return;
 const url=new URL(process.env.VETIT_APPOINTMENT_TEST_DATABASE_URL??'');
 if(!['postgres:','postgresql:'].includes(url.protocol)||url.hostname!=='127.0.0.1'||url.port!=='53673'||
    !/^\/vetit_disposable_marketplace_[a-z0-9_]+$/.test(url.pathname)||url.search||url.hash||url.password||!process.env.PGPASSWORD||
    typeof createSourceEvidence!=='function')throw Error('Dedicated paired source database required');
 const {default:pg}=await import('pg');
 const sourcePool=new pg.Pool({connectionString:url.toString(),password:process.env.PGPASSWORD,max:2,connectionTimeoutMillis:3000,statement_timeout:10000});
 try{
  await runPairedPaidOrderRehearsal(async({cfg,q,row,seed,order,readPublished,withdrawRelease,stock})=>{
   const f=await seed('AuthorizedPaidReturn','capture',null,'ordinary',sourceScope);
   const placed=await order.confirm(f.providerOrderId);assert.equal(placed.state,'confirmed_test_order');
   assert.equal((await order.confirm(f.providerOrderId)).state,'already_confirmed');
   await q("update public.fulfilments set status='delivered',carrier='Synthetic carrier',tracking_reference='PAIRED-RETURN',shipped_at=clock_timestamp(),delivered_at=clock_timestamp() where order_id=$1",[placed.orderId]);
   const line=await row('select * from public.order_items where order_id=$1',[placed.orderId]);
   const parcel=await row('select id,shipped_at,delivered_at from public.fulfilments where order_id=$1',[placed.orderId]);
   const paidReceipt=await row('select created_at_ms from vetit_payments.order_receipts where order_id=$1',[placed.orderId]);
   const amounts=await row('select subtotal_minor,delivery_minor,tax_minor,total_minor from public.orders where id=$1',[placed.orderId]);
   const deliveryMs=new Date(parcel.delivered_at).getTime(),shippingMs=new Date(parcel.shipped_at).getTime();
   const paymentLine={orderId:placed.orderId,orderItemId:line.id,buyerId:f.buyerId,sellerId:line.business_id,listingId:line.listing_id,
    variantId:line.product_variant_id,quantity:Number(line.quantity),unitPriceMinor:Number(line.unit_price_minor),fulfilmentId:parcel.id,
    deliveredAtMs:deliveryMs,shippedAtMs:shippingMs,purchasedAtMs:Number(paidReceipt.created_at_ms),
    subtotalMinor:Number(amounts.subtotal_minor),deliveryMinor:Number(amounts.delivery_minor),taxMinor:Number(amounts.tax_minor),totalMinor:Number(amounts.total_minor)};
   assert.equal(paymentLine.totalMinor,paymentLine.subtotalMinor+paymentLine.deliveryMinor+paymentLine.taxMinor);
   assert.ok(paymentLine.purchasedAtMs<=shippingMs&&shippingMs<=deliveryMs);
   assert.deepEqual({buyerId:paymentLine.buyerId,sellerId:paymentLine.sellerId,listingId:paymentLine.listingId,variantId:paymentLine.variantId},sourceScope);
   assert.equal(paymentLine.quantity,2);assert.equal(paymentLine.unitPriceMinor,50000);
   const accepted=await row('select manifest_digest,manifest from vetit_payments.return_policy_acceptances where hold_attempt=$1',[f.holdAttempt]);
   assert.equal(accepted.manifest_digest,f.acceptance.manifestDigest);
   // The source side creates its own genuine return request, inspection,
   // independent review and release, using this exact paid order's identities.
   const source=await createSourceEvidence(paymentLine),e=source.sourceEnvelope.corroboration;
   assert.equal(e.orderId,paymentLine.orderId);assert.equal(e.orderItemId,paymentLine.orderItemId);
   assert.equal(e.reportedReason,'changed_mind');assert.equal(e.inspectionDisposition,'routine_condition_confirmed');
   assert.equal(e.quantityReceived,1);assert.equal(source.claim.requestId,e.requestId);
   assert.equal(source.claim.deliveredAtMs,deliveryMs);assert.equal(source.claim.quantity,e.quantityReceived);
   assert.ok(source.claim.requestedAtMs>=deliveryMs);
   const key={providerOrderId:f.providerOrderId,orderItemId:line.id,requestId:e.requestId};
   const proposalId=randomUUID(),inspectionId=randomUUID(),digest=corroborationDigest(e);
   const readSource=createLockedAuthorizedMarketplaceBindingReader({...cfg,sourceDatabaseName:url.pathname.slice(1),sourceInstanceId:source.sourceEnvelope.sourceInstanceId,sourcePool});
   // Claim fields read from the actual source request, independently of the
   // immutable corroboration. Risk/merchandise-only attestation remain
   // synthetic in this opt-in rehearsal; the accepted and current policy
   // and payment quantities/balances are read by the actual adapters.
   const readLockedAutomationEvidence=async(client,x)=>{
    if(x.orderId!==paymentLine.orderId||x.orderItemId!==line.id||x.requestId!==key.requestId||x.providerOrderId!==key.providerOrderId||
     x.businessId!==sourceScope.sellerId||x.listingId!==sourceScope.listingId||x.variantId!==sourceScope.variantId)return null;
    const [p]=await readPublished(client,[{inventoryId:f.sku,listingId:x.listingId,variantId:x.variantId,sellerId:x.businessId,unitMinor:x.unitPriceMinor}]);
    return {claim:source.claim,currentReview:p&&{orderItemId:x.orderItemId,listingId:x.listingId,variantId:x.variantId,businessId:x.businessId,
     categorySlug:p.categorySlug,classification:p.classification,policyRevision:p.policyRevision,releaseId:p.releaseId,scopeToken:p.scopeToken,disclosureDigest:p.disclosureDigest,
     automationEnabled:p.automationEnabled,autoLimitMinor:p.autoLimitMinor},
     risk:{requestId:x.requestId,state:'clear',checkedAtMs:x.nowMs,validUntilMs:x.nowMs+60000,dailyRemainingMinor:100000},merchandiseOnlyVerified:true};
   };
   const preview=createTestProductReturn({...cfg,readLockedRestockPolicy:async()=>null,readLockedAutomationEvidence,
    automationEvidenceMode:'authorized-marketplace-preview-rehearsal',readLockedAuthorizedMarketplaceEvidence:readSource});
   const financialSnapshot=async()=>({
    counts:await row("select (select count(*)::int from vetit_payments.return_requests) returns,(select count(*)::int from vetit_payments.refund_requests) refunds,(select count(*)::int from vetit_payments.routine_return_capacity_holds) capacity,(select count(*)::int from vetit_payments.capture_evidence) captures,(select count(*)::int from public.payments) payments,(select count(*)::int from public.inventory_movements) moves"),
    stock:await stock(f.sku),order:await row('select order_status,total_minor from public.orders where id=$1',[placed.orderId]),
    payments:await q('select * from public.payments where order_id=$1 order by id',[placed.orderId]).then(r=>r.rows)
   });
   const baseline=await financialSnapshot();
   assert.deepEqual(await preview.previewAutomatic(key),{state:'manual_review',reason:'inspection_review_required'});
   const params=[proposalId,source.sourceEnvelope.sourceInstanceId,source.sourceEnvelope.authorizationId,source.sourceEnvelope.sourceReceiptFingerprint,cfg.accountId,key.providerOrderId,placed.orderId,line.id,key.requestId,e.evidenceId,digest,inspectionId,f.policy.policyRevision,f.policy.releaseId,f.policy.scopeToken,f.policy.disclosureDigest];
   async function asRole(role,work){
    assert.ok(['vetit_evidence_binding_proposer','vetit_evidence_binding_reviewer'].includes(role));
    const c=await cfg.pool.connect();try{await c.query('begin');await c.query('set local role '+role);const v=await work(c);await c.query('commit');return v;}
    catch(err){await c.query('rollback');throw err;}finally{c.release();}
   }
   await asRole('vetit_evidence_binding_proposer',c=>c.query("insert into vetit_payments.return_evidence_binding_proposals(proposal_id,source_instance_id,source_authorization_id,source_receipt_fingerprint,provider,environment,account_id,provider_order_id,order_id,order_item_id,request_id,evidence_id,evidence_digest,payment_inspection_id,policy_revision,release_id,scope_token,disclosure_digest) values($1,$2,$3,$4,'razorpay','test',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)",params));
   assert.deepEqual(await preview.previewAutomatic(key),{state:'manual_review',reason:'inspection_review_required'});
   await asRole('vetit_evidence_binding_reviewer',c=>c.query("insert into vetit_payments.return_evidence_binding_approvals(proposal_id,evidence_digest,review_reference) values($1,$2,'PAID-CM-REVIEW')",[proposalId,digest]));
   const expected={state:'routine_candidate',requestId:key.requestId,orderItemId:key.orderItemId,quantity:1,amountMinor:50000,policyRevision:f.policy.policyRevision,inspectionId};
   assert.deepEqual(await preview.previewAutomatic(key),expected);
   assert.deepEqual(await preview.previewAutomatic(key),expected); // read-only repeat
   const batch=await preview.previewAutomaticBatch({requests:[key]});
   assert.deepEqual(batch.rows,[expected]);assert.equal(batch.executionApproved,false);assert.equal(batch.refundsInitiated,0);
   assert.equal((await preview.holdRoutineCapacity(key)).reason,'routine_capacity_disabled');
   for(const method of ['approve','inspect','complete'])await assert.rejects(()=>preview[method](key),/not confirmed/);
   assert.deepEqual(await financialSnapshot(),baseline);
   await source.withdraw();
   assert.deepEqual(await preview.previewAutomatic(key),{state:'manual_review',reason:'inspection_review_required'});
   await withdrawRelease(f.policy);
   assert.deepEqual(await preview.previewAutomatic(key),{state:'manual_review',reason:'current_policy_review_required'});
   assert.deepEqual(await financialSnapshot(),baseline);
   console.log('Full paid-order routine return: accepted checkout release, synthetic capture, genuine authorized source, actual locked eligible preview, withdrawal and zero financial/stock writes passed.');
  });
 }finally{await sourcePool.end();}
}
