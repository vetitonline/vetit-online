// Paired real PostgreSQL authorization read and payment binding. The payment
// side is a minimal identity fixture, not a capture, financial ledger or refund.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createLockedAuthorizedMarketplaceBindingReader} from '../src/lib/payments/authorized-marketplace-binding-reader.server.js';
import {createLockedSyntheticCorroborationReader} from '../src/lib/payments/return-evidence-binding-reader.server.js';
import {corroborationDigest,mapCorroboratedReturnInspection} from '../src/lib/payments/verified-return-evidence.server.js';
import {planRoutineReturnRefund} from '../src/lib/payments/return-automation.server.js';
export async function verifyAuthorizedMarketplacePaymentPair({sourceEnvelope,withdraw,nextSource}){
 if(process.env.VETIT_AUTHORIZED_EVIDENCE_BINDING_TESTS!=='1'){await withdraw();if(nextSource)await (await nextSource()).withdraw();return;}
 const url=new URL(process.env.VETIT_APPOINTMENT_TEST_DATABASE_URL??'');
 if(!['postgres:','postgresql:'].includes(url.protocol)||url.hostname!=='127.0.0.1'||
  !/^\/vetit_disposable_marketplace_[a-z0-9_]+$/.test(url.pathname)||url.search||url.hash||url.password||!process.env.PGPASSWORD)
  throw Error('Fresh paired loopback marketplace rehearsal required');
 const sourceDatabaseName=url.pathname.slice(1),paymentURL=new URL(url);paymentURL.pathname='/vetit_payment_inbox_scratch';
 const {default:pg}=await import('pg');
 const poolOptions={password:process.env.PGPASSWORD,max:2,connectionTimeoutMillis:3000,statement_timeout:10000};
 const pool=new pg.Pool({...poolOptions,connectionString:paymentURL.toString()}),
  sourcePool=new pg.Pool({...poolOptions,connectionString:url.toString()});
 const q=(sql,args=[])=>pool.query(sql,args);
 async function asRole(role,work){
  assert.ok(['vetit_evidence_binding_proposer','vetit_evidence_binding_reviewer'].includes(role));
  const c=await pool.connect();
  try{await c.query('begin');await c.query('set local role '+role);const v=await work(c);await c.query('commit');return v;}
  catch(err){await c.query('rollback');throw err;}finally{c.release();}
 }
 try{
  // No financial tables or real capture are seeded in this database. Scope
  // checks use a minimal test-only receipt identity and exact paid-item keys.
  await q("do $guard$ begin if current_database()<>'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' or to_regnamespace('vetit_payments') is not null then raise exception 'Fresh paired payment database required';end if;end $guard$;");
  await q("create schema vetit_payments;create table public.orders(id uuid primary key);create table public.order_items(id uuid primary key,order_id uuid not null references public.orders(id),currency_code text not null);"+
   "create table vetit_payments.order_receipts(provider text not null,environment text not null,account_id text not null,provider_order_id text not null,order_id uuid not null references public.orders(id),primary key(provider,environment,account_id,provider_order_id));");
  await q(await readFile(new URL('../docs/offline/payment-return-evidence-bindings.sql',import.meta.url),'utf8'));
  async function verifyOne({sourceEnvelope,withdraw},expected){
 const e=sourceEnvelope.corroboration,sourceInstanceId=sourceEnvelope.sourceInstanceId,accountId='acc_AuthorizedProof',providerOrderId='order_AuthorizedProof'+expected;
 const proposalId=randomUUID(),inspectionId=randomUUID(),releaseId=randomUUID(),revision='RETURN-PROOF',scopeToken='a'.repeat(64),disclosureDigest='b'.repeat(64);
 const payload=[proposalId,sourceInstanceId,sourceEnvelope.authorizationId,sourceEnvelope.sourceReceiptFingerprint,accountId,providerOrderId,e.orderId,e.orderItemId,
  e.requestId,e.evidenceId,corroborationDigest(e),inspectionId,revision,releaseId,scopeToken,disclosureDigest];
 const insert="insert into vetit_payments.return_evidence_binding_proposals(proposal_id,source_instance_id,source_authorization_id,source_receipt_fingerprint,provider,environment,account_id,provider_order_id,order_id,order_item_id,request_id,evidence_id,evidence_digest,payment_inspection_id,policy_revision,release_id,scope_token,disclosure_digest) values($1,$2,$3,$4,'razorpay','test',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)";

  await q('insert into public.orders(id) values($1)',[e.orderId]);
  await q("insert into public.order_items(id,order_id,currency_code) values($1,$2,'INR')",[e.orderItemId,e.orderId]);
  await q("insert into vetit_payments.order_receipts values('razorpay','test',$1,$2,$3)",[accountId,providerOrderId,e.orderId]);
  const config={enabled:true,databaseMode:'disposable-test',environment:'test',accountId,sourceInstanceId,sourceDatabaseName,sourcePool};
  const read=createLockedAuthorizedMarketplaceBindingReader(config);
  const legacy=createLockedSyntheticCorroborationReader(config);
  async function locked(reader=read){
   const c=await pool.connect();
   try{await c.query('begin');await c.query('select id from public.orders where id=$1 for update',[e.orderId]);
    await c.query('select id from public.order_items where id=$1 for update',[e.orderItemId]);
    const {rows:[clock]}=await c.query('select floor(extract(epoch from clock_timestamp())*1000)::bigint now_ms');
    const result=await reader(c,{orderId:e.orderId,orderItemId:e.orderItemId,requestId:e.requestId,providerOrderId,nowMs:Number(clock.now_ms)});
    await c.query('commit');return result;}catch(err){await c.query('rollback');throw err;}finally{c.release();}
  }
  assert.equal(await locked(),null);
  const half=[...payload];half[3]=null;
  await assert.rejects(asRole('vetit_evidence_binding_proposer',c=>c.query(insert,half)),err=>err.code==='23514');
  await asRole('vetit_evidence_binding_proposer',c=>c.query(insert,payload));
  assert.equal(await locked(),null);
  const duplicate=[...payload];for(const i of [0,8,9,11])duplicate[i]=randomUUID();
  await assert.rejects(asRole('vetit_evidence_binding_proposer',c=>c.query(insert,duplicate)),err=>err.code==='23505');
  await asRole('vetit_evidence_binding_reviewer',c=>c.query('insert into vetit_payments.return_evidence_binding_approvals(proposal_id,evidence_digest,review_reference) values($1,$2,$3)',[proposalId,payload[10],'PAIRED-REVIEW']));
  const mapped=await locked();assert.ok(mapped);assert.deepEqual(mapped.corroboration,e);
  assert.equal(mapped.inspectionBinding.paymentInspectionId,inspectionId);
  assert.equal(await locked(legacy),null); // authorized rows are not legacy fixture rows
  const scope={orderItemId:e.orderItemId,listingId:randomUUID(),variantId:randomUUID(),businessId:randomUUID()};
  const inspected=Date.parse(e.inspectedAt),nowMs=Date.now();
  // Isolated policy scenario with the existing reason limitation, not an
  // approved new policy, real capture, or authoritative delivery/risk record.
  const line={...scope,orderId:e.orderId,quantity:e.quantityReceived,unitPriceMinor:1000,purchasedAtMs:inspected-86400000};
  const claim={orderId:e.orderId,orderItemId:e.orderItemId,requestId:e.requestId,reason:e.reportedReason,quantity:e.quantityReceived,deliveredAtMs:inspected-60000,requestedAtMs:inspected-1000};
  const policy={...scope,snapshotState:'accepted_at_checkout',marketCode:'IN',currencyCode:'INR',revision,releaseId,scopeToken,disclosureDigest,
   acceptedAtMs:line.purchasedAtMs,returnWindowMs:86400000,eligibleReasons:['changed_mind'],autoLimitMinor:100000,classification:'ordinary_nonregulated',categorySlug:'pet-toys',automationEnabled:true};
  const currentReview={...scope,policyRevision:revision,releaseId,scopeToken,disclosureDigest,categorySlug:policy.categorySlug,classification:policy.classification,automationEnabled:true,autoLimitMinor:100000};
  const risk={requestId:e.requestId,state:'clear',checkedAtMs:nowMs,validUntilMs:nowMs+60000,dailyRemainingMinor:100000};
  const inspection=mapCorroboratedReturnInspection({line,claim,policy,evidence:mapped.corroboration,binding:mapped.inspectionBinding,risk,providerOrderId,accountId,nowMs});
  assert.equal(inspection?.inspectionId,inspectionId);
  const payment={scopeVerified:true,currencyCode:'INR',merchandiseOnlyVerified:true,remainingMinor:100000,remainingDeliveredQuantity:e.quantityReceived};
  const decision=planRoutineReturnRefund({line,claim,policy,currentReview,inspection,risk,payment,nowMs});
  if(e.reportedReason==='changed_mind'){
   assert.equal(inspection.disposition,'do_not_restock');
   assert.deepEqual(decision,{state:'routine_candidate',requestId:e.requestId,orderItemId:e.orderItemId,quantity:e.quantityReceived,amountMinor:e.quantityReceived*1000,policyRevision:revision,inspectionId});
   assert.equal(planRoutineReturnRefund({line,claim,policy:{...policy,classification:'sensitive_health'},currentReview,inspection,risk,payment,nowMs}).reason,'sensitive_or_unclassified');
  }else assert.deepEqual(decision,{state:'manual_review',reason:'reason_not_approved_for_automation'});
  await withdraw();
  assert.equal(await locked(),null); // same immutable approved binding, now revoked at source
  assert.equal((await q('select count(*)::int n from vetit_payments.return_evidence_binding_proposals')).rows[0].n,expected);
  assert.equal((await q('select count(*)::int n from vetit_payments.return_evidence_binding_approvals')).rows[0].n,expected);
  assert.equal((await q('select count(*)::int n from public.orders')).rows[0].n,expected);
  console.log('Paired marketplace authorization: '+e.reportedReason+' exact condition/reason, policy gate, fresh withdrawal and replay protection passed.');
  }
  await verifyOne({sourceEnvelope,withdraw},1);
  if(nextSource)await verifyOne(await nextSource(),2);
 }finally{await Promise.allSettled([pool.end(),sourcePool.end()]);}
}
