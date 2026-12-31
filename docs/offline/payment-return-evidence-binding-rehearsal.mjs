// Independent synthetic source database rehearsal. Invoked only by the
// existing loopback disposable payment-commerce run. No hosted access.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createLockedSyntheticCorroborationReader} from '../../src/lib/payments/return-evidence-binding-reader.server.js';
import {corroborationDigest,mapCorroboratedReturnInspection} from '../../src/lib/payments/verified-return-evidence.server.js';
const proposalSQL='insert into vetit_payments.return_evidence_binding_proposals('+
 'proposal_id,source_instance_id,provider,environment,account_id,provider_order_id,order_id,order_item_id,request_id,evidence_id,evidence_digest,payment_inspection_id,policy_revision,release_id,scope_token,disclosure_digest) '+
 "values($1,$2,'razorpay','test',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)";
const approvalSQL='insert into vetit_payments.return_evidence_binding_approvals(proposal_id,evidence_digest,review_reference) values($1,$2,$3)';
async function asRole(pool,role,work){
 assert.ok(['anon','authenticated','service_role','vetit_evidence_binding_proposer','vetit_evidence_binding_reviewer',
  'vetit_evidence_binding_reader','vetit_evidence_source_issuer','vetit_evidence_source_reader'].includes(role));
 const c=await pool.connect();
 try{await c.query('begin');await c.query('set local role '+role);const r=await work(c);await c.query('commit');return r;}
 catch(e){await c.query('rollback');throw e;}finally{c.release();}
}
const denied=e=>e.code==='42501',duplicate=e=>e.code==='23505',badLink=e=>e.code==='23503';
export async function rehearseReturnEvidenceBinding({pool,pg,password,accountId,orderId,key,policy,preview}){
 const sourcePool=new pg.Pool({host:'127.0.0.1',port:53672,user:'vetit_test',password,database:'vetit_return_evidence_source_scratch',
  max:2,connectionTimeoutMillis:3000,statement_timeout:10000,application_name:'vetit_synthetic_evidence_source'});
 const q=(sql,args=[])=>pool.query(sql,args);
 const sourceInstanceId=randomUUID(),evidenceId=randomUUID(),paymentInspectionId=randomUUID(),proposalId=randomUUID();
 try{
  const fixture=readFileSync(new URL('payment-return-evidence-source-fixture.sql',import.meta.url),'utf8');
  assert.match(fixture,/current_database\(\) <> 'vetit_return_evidence_source_scratch'/);
  assert.doesNotMatch(fixture,/\b(?:drop\s+(?:schema|table|database)|truncate\s+table)\b/i);
  await sourcePool.query(fixture);
  await sourcePool.query('insert into vetit_evidence_source.instance(instance_id) values($1)',[sourceInstanceId]);
  const {rows:[delivery]}=await q("select delivered_at from public.fulfilments where order_id=$1 and status='delivered'",[orderId]);
  const deliveredAtMs=new Date(delivery.delivered_at).getTime();
  const {rows:[clock]}=await q("select floor(extract(epoch from clock_timestamp())*1000)::bigint now_ms");
  const inspectedAt=new Date(Number(clock.now_ms)).toISOString();
  const receipt={state:'recorded',evidenceId,orderId,orderItemId:key.orderItemId,requestId:key.requestId,reportedReason:'damaged',quantityReceived:1,
   inspectionReference:'SYNTHETIC-INSPECTION',inspectionPolicyReference:'SYNTHETIC-INSPECTION-POLICY',inspectionDisposition:'do_not_restock',
   inspectedAt,decisionPolicyReference:'SYNTHETIC-DECISION-POLICY',outcome:'claim_corroborated',reviewedAt:inspectedAt};
  const sourceArgs=[sourceInstanceId,evidenceId,key.requestId,orderId,key.orderItemId,JSON.stringify(receipt)];
  const sourceInsert='insert into vetit_evidence_source.receipts(source_instance_id,evidence_id,request_id,order_id,order_item_id,receipt) values($1,$2,$3,$4,$5,$6)';
  await asRole(sourcePool,'vetit_evidence_source_issuer',c=>c.query(sourceInsert,sourceArgs));
  await assert.rejects(asRole(sourcePool,'vetit_evidence_source_reader',c=>c.query(sourceInsert,sourceArgs)),denied);
  await assert.rejects(sourcePool.query('update vetit_evidence_source.receipts set receipt=receipt where evidence_id=$1',[evidenceId]),/immutable/);
  const digest=corroborationDigest(receipt);
  const payload=[proposalId,sourceInstanceId,accountId,key.providerOrderId,orderId,key.orderItemId,key.requestId,evidenceId,digest,paymentInspectionId,
   policy.policyRevision,policy.releaseId,policy.scopeToken,policy.disclosureDigest];
  const makeReader=id=>createLockedSyntheticCorroborationReader({enabled:true,databaseMode:'disposable-test',environment:'test',accountId,sourceInstanceId:id,sourcePool});
  const read=makeReader(sourceInstanceId);
  const input=async()=>({orderId,...key,nowMs:Number((await q('select floor(extract(epoch from clock_timestamp())*1000)::bigint now_ms')).rows[0].now_ms)});
  const locked=async(reader=read,overrides={})=>{
   const x={...await input(),...overrides},c=await pool.connect();
   try{await c.query('begin');await c.query("select provider_order_id from vetit_payments.capture_evidence where provider='razorpay' and environment='test' and account_id=$1 and provider_order_id=$2 for update",[accountId,key.providerOrderId]);
    const r=await reader(c,x);await c.query('commit');return r;}catch(e){await c.query('rollback');throw e;}finally{c.release();}
  };
  assert.equal(await locked(),null);
  await assert.rejects(asRole(pool,'vetit_evidence_binding_reviewer',c=>c.query(proposalSQL,payload)),denied);
  await asRole(pool,'vetit_evidence_binding_proposer',c=>c.query(proposalSQL,payload));
  assert.equal(await locked(),null);
  assert.equal((await asRole(pool,'vetit_evidence_binding_reader',c=>c.query('select * from vetit_payments.return_evidence_binding_proposals'))).rowCount,0);
  await assert.rejects(asRole(pool,'vetit_evidence_binding_proposer',c=>c.query(approvalSQL,[proposalId,digest,'SYNTHETIC-APPROVAL'])),denied);
  await assert.rejects(asRole(pool,'vetit_evidence_binding_reviewer',c=>c.query(approvalSQL,[proposalId,'0'.repeat(64),'SYNTHETIC-APPROVAL'])),badLink);
  await asRole(pool,'vetit_evidence_binding_reviewer',c=>c.query(approvalSQL,[proposalId,digest,'SYNTHETIC-APPROVAL']));
  assert.equal((await asRole(pool,'vetit_evidence_binding_reader',c=>c.query('select * from vetit_payments.return_evidence_binding_proposals'))).rowCount,1);
  const v=await locked();assert.ok(v);assert.deepEqual(v.corroboration,receipt);
  assert.equal(v.inspectionBinding.paymentInspectionId,paymentInspectionId);
  const checked=await input();
  const mapped=mapCorroboratedReturnInspection({line:{orderId,orderItemId:key.orderItemId},claim:{orderId,orderItemId:key.orderItemId,requestId:key.requestId,
   reason:'damaged',quantity:1,deliveredAtMs,requestedAtMs:deliveredAtMs},policy:{revision:policy.policyRevision,releaseId:policy.releaseId,
   scopeToken:policy.scopeToken,disclosureDigest:policy.disclosureDigest},evidence:v.corroboration,binding:v.inspectionBinding,risk:{checkedAtMs:checked.nowMs},
   providerOrderId:key.providerOrderId,accountId,nowMs:checked.nowMs});
  assert.equal(mapped?.inspectionId,paymentInspectionId);
  assert.equal(await locked(makeReader(randomUUID())),null);
  assert.equal(await locked(read,{orderItemId:randomUUID()}),null);
  for(const reuseIndex of [6,7,9]){
   const attempt=[...payload];for(const index of [0,6,7,9])if(index!==reuseIndex)attempt[index]=randomUUID();
   await assert.rejects(asRole(pool,'vetit_evidence_binding_proposer',c=>c.query(proposalSQL,attempt)),duplicate);
  }
  await assert.rejects(q('update vetit_payments.return_evidence_binding_proposals set evidence_digest=evidence_digest where proposal_id=$1',[proposalId]),/immutable/);
  await assert.rejects(q('delete from vetit_payments.return_evidence_binding_approvals where proposal_id=$1',[proposalId]),/immutable/);
  for(const role of ['anon','authenticated','service_role'])for(const table of ['return_evidence_binding_proposals','return_evidence_binding_approvals'])
   await assert.rejects(asRole(pool,role,c=>c.query('select * from vetit_payments.'+table)),denied);
  await preview(read);
  console.log('Separate synthetic evidence source, independently reviewed immutable mapping, replay/role rejection and advisory-only policy boundary passed.');
 }finally{await sourcePool.end();}
}
