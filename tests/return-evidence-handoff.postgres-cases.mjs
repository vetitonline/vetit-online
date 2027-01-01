import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {verifyAuthorizedMarketplacePaymentPair} from './authorized-marketplace-binding.postgres-cases.mjs';
// These cases run only inside the existing fresh marketplace PostgreSQL test.
// Uses its previously recorded staff evidence, never a copied fixture receipt.
export async function verifyReturnEvidenceHandoff({sql,rpc,evidence,reviewOnly,routineEvidence,owner,alice,bob,charlie,manager}){
 await sql(await readFile(new URL('../supabase/test-project/customer-return-evidence-handoff.proposal.sql',import.meta.url),'utf8'));
 assert.equal(await sql("select count(*) from pg_roles where rolname in ('vetit_evidence_release_runtime','vetit_evidence_export_runtime','vetit_evidence_export_reader') and not rolcanlogin and not rolbypassrls and not rolsuper"),'3');
 const release={app_metadata:{vetit_admin:true,vetit_return_evidence_release:true}};
 const quote=v=>v===null?'null':typeof v==='boolean'?String(v):"'"+String(v).replaceAll("'","''")+"'";
 const args=(...v)=>v.map(quote).join(',');
 const keys=r=>[r.orderId,r.orderItemId,r.requestId];
 const workspace=(actor,r=evidence,claims=release)=>rpc(actor,'vetit_return_evidence_handoff',args(...keys(r)),claims);
 const w=await workspace(manager);assert.equal(w.state,'available');assert.equal(w.mayAuthorize,true);assert.equal(w.authorization,null);
 const receipt=w.corroboration;
 assert.equal(receipt.evidenceId,evidence.evidenceId);assert.equal(receipt.outcome,'claim_corroborated');assert.equal(receipt.quantityReceived,evidence.quantityReceived);
 assert.equal((await workspace(owner)).mayAuthorize,false);assert.equal((await workspace(charlie)).mayAuthorize,false);
 assert.deepEqual(await workspace(alice),{state:'not_found'});
 assert.deepEqual(await workspace(manager,{...evidence,orderItemId:reviewOnly.orderItemId}),{state:'not_found'});
 for(const claims of [{app_metadata:{vetit_admin:true,vetit_return_evidence:true}},{app_metadata:{vetit_admin:true,vetit_return_evidence_release:'true'}},
  {user_metadata:release.app_metadata},{...release,is_anonymous:true}])assert.deepEqual(await workspace(manager,evidence,claims),{state:'restricted'});
 assert.deepEqual(await workspace(manager,reviewOnly),{state:'manual_review_required'});
 const authorize=(actor,{r=evidence,expected=actor,snapshot=receipt,reference='HANDOFF-TEST',confirmed=true,evidenceId=r.evidenceId}={},claims=release)=>
  rpc(actor,'vetit_authorize_return_evidence_handoff',args(...keys(r),evidenceId,expected,JSON.stringify(snapshot),reference,confirmed),claims);
 const instance=await sql('select instance_id from vetit_return_intake.evidence_source_instance');
 const missing='00000000-0000-4000-8000-000000000099';
 const read=async({source=instance,r=evidence,authorization=missing,evidenceId=r.evidenceId}={})=>JSON.parse(await sql(
  "set role vetit_evidence_export_reader; select coalesce(vetit_return_intake.read_authorized_evidence("+args(source,...keys(r),evidenceId,authorization)+"),'null'::jsonb)"));
 assert.equal(await read(),null);
 assert.deepEqual(await authorize(charlie),{state:'restricted'});assert.deepEqual(await authorize(owner),{state:'restricted'});
 assert.deepEqual(await authorize(alice),{state:'not_found'});
 assert.deepEqual(await authorize(manager,{expected:bob}),{state:'restricted'});
 assert.deepEqual(await authorize(manager,{confirmed:false}),{state:'invalid_request'});
 assert.deepEqual(await authorize(manager,{evidenceId:reviewOnly.evidenceId}),{state:'conflict'});
 assert.deepEqual(await authorize(manager,{snapshot:{...receipt,quantityReceived:1}}),{state:'conflict'});
 assert.deepEqual(await authorize(manager,{r:reviewOnly,snapshot:reviewOnly}),{state:'manual_review_required'});
 assert.equal(await sql('select count(*) from vetit_return_intake.evidence_handoff_authorizations'),'0');
 await assert.rejects(()=>sql("set role vetit_evidence_release_runtime;set request.jwt.claim.sub="+quote(charlie)+";set request.jwt.claims="+quote(JSON.stringify(release))+
  ";insert into vetit_return_intake.evidence_handoff_authorizations(request_id,evidence_id,authorizer_id,reference,receipt_fingerprint) values("+
  args(evidence.requestId,evidence.evidenceId,charlie,'HANDOFF-TEST')+",vetit_return_intake.source_receipt_fingerprint("+quote(JSON.stringify(receipt))+"::jsonb))"),/row-level security/);
 const [approved,retry]=await Promise.all([authorize(manager),authorize(manager)]);
 assert.equal(approved.state,'authorized');assert.deepEqual(retry,approved);assert.notEqual(approved.authorizationId,evidence.evidenceId);
 assert.deepEqual(await authorize(bob),{state:'conflict'});assert.deepEqual(await authorize(manager,{reference:'OTHER-REF'}),{state:'conflict'});
 assert.equal((await workspace(manager)).authorization.authorizationId,approved.authorizationId);
 assert.equal((await workspace(manager)).mayAuthorize,false);
 const result=await read({authorization:approved.authorizationId});
 assert.deepEqual(Object.keys(result).sort(),['authorizationId','authorizationReference','authorizedAt','corroboration','sourceInstanceId','sourceReceiptFingerprint','state'].sort());
 assert.equal(result.state,'authorized');assert.equal(result.sourceInstanceId,instance);assert.equal(result.authorizationId,approved.authorizationId);
 assert.deepEqual(result.corroboration,receipt);assert.match(result.sourceReceiptFingerprint,/^[a-f0-9]{64}$/);
 assert.doesNotMatch(JSON.stringify(result),/authorizerId|reviewerId|staff_actor_id|customerProfileId|refundAmount|payments/);
 for(const bad of [{source:missing},{authorization:missing},{evidenceId:reviewOnly.evidenceId},{r:{...evidence,orderItemId:reviewOnly.orderItemId}}])
  assert.equal(await read({authorization:approved.authorizationId,...bad}),null);
 for(const role of ['anon','authenticated','service_role','vetit_return_intake_runtime','vetit_return_evidence_runtime','vetit_evidence_export_reader']){
  for(const table of ['evidence_handoff_authorizations','evidence_handoff_withdrawals','evidence_source_instance'])await assert.rejects(()=>sql('set role '+role+';select * from vetit_return_intake.'+table),/permission denied/);
 }
 for(const role of ['anon','authenticated','service_role','vetit_return_evidence_runtime'])await assert.rejects(()=>sql('set role '+role+
  ';select vetit_return_intake.read_authorized_evidence(null,null,null,null,null,null)'),/permission denied/);
 await assert.rejects(()=>sql('set role vetit_evidence_export_reader;select * from vetit_return_intake.evidence_reviews'),/permission denied/);
 await assert.rejects(()=>sql('set role vetit_evidence_export_runtime;select * from public.payments'),/permission denied/);
 await assert.rejects(()=>sql('set role vetit_evidence_release_runtime;update public.orders set order_status=\'refunded\''),/permission denied/);
 await assert.rejects(()=>sql('update vetit_return_intake.evidence_handoff_authorizations set reference=reference'),/immutable/);
 const withdraw=(actor,reference='HANDOFF-WITHDRAWN',authorization=approved.authorizationId,confirmed=true)=>rpc(actor,'vetit_withdraw_return_evidence_handoff',
  args(...keys(evidence),authorization,actor,reference,confirmed),release);
 assert.deepEqual(await withdraw(alice),{state:'not_found'});
 assert.deepEqual(await withdraw(bob,'HANDOFF-WITHDRAWN',missing),{state:'not_found'});
 assert.deepEqual(await withdraw(bob,'HANDOFF-WITHDRAWN',approved.authorizationId,false),{state:'invalid_request'});
 await verifyAuthorizedMarketplacePaymentPair({sourceEnvelope:result,withdraw:async()=>{
 const withdrawn=await withdraw(bob);assert.equal(withdrawn.state,'withdrawn');assert.deepEqual(await withdraw(bob),withdrawn);
 assert.deepEqual(await withdraw(manager),{state:'conflict'});
 assert.equal(await read({authorization:approved.authorizationId}),null);
 assert.equal((await workspace(manager)).authorization.state,'withdrawn');
 assert.deepEqual(await authorize(manager),{state:'conflict'});
 assert.equal(await sql('select count(*) from vetit_return_intake.evidence_handoff_authorizations'),'1');
 assert.equal(await sql('select count(*) from vetit_return_intake.evidence_handoff_withdrawals'),'1');
 await assert.rejects(()=>sql('delete from vetit_return_intake.evidence_handoff_withdrawals'),/immutable/);
 },nextSource:async()=>{
  const routineWorkspace=await workspace(manager,routineEvidence);assert.equal(routineWorkspace.state,'available');assert.equal(routineWorkspace.mayAuthorize,true);
  const snapshot=routineWorkspace.corroboration;
  assert.equal(snapshot.inspectionDisposition,'routine_condition_confirmed');
  assert.deepEqual(await authorize(bob,{r:routineEvidence,snapshot,reference:'CM-HANDOFF-TEST'}),{state:'restricted'});
  assert.deepEqual(await authorize(charlie,{r:routineEvidence,snapshot,reference:'CM-HANDOFF-TEST'}),{state:'restricted'});
  assert.deepEqual(await authorize(manager,{r:routineEvidence,snapshot:{...snapshot,inspectionDisposition:'do_not_restock'},reference:'CM-HANDOFF-TEST'}),{state:'conflict'});
  const approved=await authorize(manager,{r:routineEvidence,snapshot,reference:'CM-HANDOFF-TEST'});assert.equal(approved.state,'authorized');
  const sourceEnvelope=await read({r:routineEvidence,authorization:approved.authorizationId});assert.deepEqual(sourceEnvelope.corroboration,snapshot);
  return {sourceEnvelope,withdraw:async()=>{
   const result=await rpc(manager,'vetit_withdraw_return_evidence_handoff',args(...keys(routineEvidence),approved.authorizationId,manager,'CM-HANDOFF-WITHDRAWN',true),release);
   assert.equal(result.state,'withdrawn');
   assert.equal(await read({r:routineEvidence,authorization:approved.authorizationId}),null);
   assert.equal(await sql('select count(*) from vetit_return_intake.evidence_handoff_authorizations'),'2');
   assert.equal(await sql('select count(*) from vetit_return_intake.evidence_handoff_withdrawals'),'2');
  }};
 }});
}
