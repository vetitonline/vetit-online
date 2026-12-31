import test from 'node:test';
import assert from 'node:assert/strict';
import {createLockedSyntheticCorroborationReader} from '../src/lib/payments/return-evidence-binding-reader.server.js';
import {corroborationDigest} from '../src/lib/payments/verified-return-evidence.server.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const config={enabled:true,databaseMode:'disposable-test',environment:'test',accountId:'acc_Test',sourceInstanceId:id(1)};
const scope={orderId:id(2),orderItemId:id(3),requestId:id(4),providerOrderId:'order_Test',nowMs:Date.parse('2026-12-31T12:02:00Z')};
const receipt={state:'recorded',evidenceId:id(5),orderId:scope.orderId,orderItemId:scope.orderItemId,requestId:scope.requestId,
 reportedReason:'damaged',quantityReceived:1,inspectionReference:'INS-TEST',inspectionPolicyReference:'PROC-TEST',inspectionDisposition:'do_not_restock',
 inspectedAt:'2026-12-31T12:00:00Z',decisionPolicyReference:'DEC-TEST',outcome:'claim_corroborated',reviewedAt:'2026-12-31T12:00:01.000001Z'};
const binding={proposal_id:id(6),source_instance_id:config.sourceInstanceId,account_id:config.accountId,provider_order_id:scope.providerOrderId,
 order_id:scope.orderId,order_item_id:scope.orderItemId,request_id:scope.requestId,evidence_id:receipt.evidenceId,evidence_digest:corroborationDigest(receipt),
 payment_inspection_id:id(7),policy_revision:'RETURN-TEST',release_id:id(8),scope_token:'a'.repeat(64),disclosure_digest:'b'.repeat(64),
 proposed_at_ms:String(Date.parse('2026-12-31T12:00:02Z')),reviewed_at_ms:String(Date.parse('2026-12-31T12:01:00Z'))};
function setup({rows=[binding],sourceRows=[{receipt}],paymentTarget={name:'vetit_payment_inbox_scratch',host:'127.0.0.1',fixture:true},
 sourceTarget={name:'vetit_return_evidence_source_scratch',host:'127.0.0.1'},sourceError=false}={}){
 const payment=[],source=[],releases=[];let connects=0;
 const client={query:async(sql,args)=>{payment.push({sql,args});return {rows:sql.startsWith('select current_database')?[paymentTarget]:rows};}};
 const sourceClient={query:async(sql,args)=>{source.push({sql,args});if(sql.startsWith('select current_database'))return {rows:[sourceTarget]};
  if(sql.startsWith('select r.receipt')){if(sourceError)throw Error('private detail');return {rows:sourceRows};}return {rows:[]};},release:v=>releases.push(v)};
 const reader=createLockedSyntheticCorroborationReader({...config,sourcePool:{connect:async()=>{connects++;return sourceClient;}}});
 return {read:x=>reader(client,x??scope),payment,source,releases,connects:()=>connects};
}
test('only exact approved identity and original immutable synthetic receipt are returned',async()=>{
 const s=setup(),v=await s.read();
 assert.deepEqual(v,{corroboration:receipt,inspectionBinding:{accountId:config.accountId,providerOrderId:scope.providerOrderId,orderId:scope.orderId,
  orderItemId:scope.orderItemId,requestId:scope.requestId,evidenceId:receipt.evidenceId,evidenceDigest:binding.evidence_digest,
  paymentInspectionId:id(7),policyRevision:'RETURN-TEST',releaseId:id(8),scopeToken:'a'.repeat(64),disclosureDigest:'b'.repeat(64)}});
 assert.match(s.payment[1].sql,/join vetit_payments.return_evidence_binding_approvals/);
 assert.deepEqual(s.payment[1].args,[config.accountId,scope.providerOrderId,scope.orderId,scope.orderItemId,scope.requestId,config.sourceInstanceId]);
 assert.deepEqual(s.source.map(x=>x.sql.startsWith('select r.receipt')?'read receipt':x.sql),['begin read only','select current_database() name,host(inet_server_addr()) host','set local role vetit_evidence_source_reader','read receipt','commit']);
 assert.deepEqual(s.source[3].args,[config.sourceInstanceId,receipt.evidenceId,scope.requestId,scope.orderId,scope.orderItemId]);
 assert.deepEqual(s.releases,[false]);
});
test('unknown, unapproved, conflicted, wrong-source and future-reviewed bindings do not read any source',async()=>{
 for(const rows of [[],[binding,binding],...[
  {account_id:'acc_Other'},{source_instance_id:id(9)},{provider_order_id:'order_Other'},{order_id:id(9)},{order_item_id:id(9)},{request_id:id(9)},
  {payment_inspection_id:receipt.evidenceId},{reviewed_at_ms:String(scope.nowMs+1)}
 ].map(p=>[{...binding,...p}])]){const s=setup({rows});assert.equal(await s.read(),null);assert.equal(s.connects(),0);}
 const s=setup({paymentTarget:{name:'production',host:'127.0.0.1',fixture:true}});assert.equal(await s.read(),null);assert.equal(s.payment.length,1);assert.equal(s.connects(),0);
});
test('wrong source database, changed digest, chronology and uncertain transport roll back and do not leak',async()=>{
 for(const options of [{sourceTarget:{name:'vetit_online',host:'127.0.0.1'}},{sourceTarget:{name:'vetit_return_evidence_source_scratch',host:'10.0.0.1'}},
  {sourceRows:[]},{sourceRows:[{receipt:{...receipt,inspectionReference:'ALTERED'}}]},{sourceRows:[{receipt:{...receipt,reviewedAt:'2026-12-31T12:00:03Z'}}]},
  {sourceError:true}]){const s=setup(options);assert.equal(await s.read(),null);assert.equal(s.source.at(-1).sql,'rollback');assert.deepEqual(s.releases,[true]);}
});
test('explicitly disabled, non-disposable and invalid scope fail closed',async()=>{
 const sourcePool={connect:async()=>{throw Error('unexpected');}};
 for(const bad of [{enabled:false},{databaseMode:'hosted'},{environment:'live'},{sourceInstanceId:'unknown'}])
  assert.throws(()=>createLockedSyntheticCorroborationReader({...config,sourcePool,...bad}),/unavailable/);
 const s=setup();assert.equal(await s.read({...scope,requestId:'bad'}),null);assert.equal(s.payment.length,0);assert.equal(s.connects(),0);
});
