import test from 'node:test';
import assert from 'node:assert/strict';
import {createLockedAuthorizedMarketplaceBindingReader} from '../src/lib/payments/authorized-marketplace-binding-reader.server.js';
import {corroborationDigest} from '../src/lib/payments/verified-return-evidence.server.js';
import {createTestProductReturn} from '../src/lib/payments/test-product-return.server.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const cfg={enabled:true,databaseMode:'disposable-test',environment:'test',accountId:'acc_Test',sourceInstanceId:id(1),sourceDatabaseName:'vetit_disposable_marketplace_ci'};
const scope={orderId:id(2),orderItemId:id(3),requestId:id(4),providerOrderId:'order_Test',nowMs:Date.parse('2027-01-01T10:02:00Z')};
const evidence={state:'recorded',orderId:scope.orderId,orderItemId:scope.orderItemId,requestId:scope.requestId,evidenceId:id(5),reportedReason:'damaged',quantityReceived:1,
 inspectionReference:'INS-TEST',inspectionPolicyReference:'PROC-TEST',inspectionDisposition:'do_not_restock',inspectedAt:'2027-01-01T10:00:00Z',
 decisionPolicyReference:'DEC-TEST',outcome:'claim_corroborated',reviewedAt:'2027-01-01T10:01:00.123456Z'};
const envelope={state:'authorized',sourceInstanceId:cfg.sourceInstanceId,authorizationId:id(6),authorizationReference:'HANDOFF-TEST',
 authorizedAt:'2027-01-01T10:01:00.123457Z',sourceReceiptFingerprint:'a'.repeat(64),corroboration:evidence};
const b={proposal_id:id(7),source_instance_id:cfg.sourceInstanceId,account_id:cfg.accountId,provider_order_id:scope.providerOrderId,order_id:scope.orderId,order_item_id:scope.orderItemId,
 request_id:scope.requestId,evidence_id:evidence.evidenceId,evidence_digest:corroborationDigest(evidence),payment_inspection_id:id(8),source_authorization_id:envelope.authorizationId,
 source_receipt_fingerprint:envelope.sourceReceiptFingerprint,policy_revision:'RETURN-TEST',release_id:id(9),scope_token:'b'.repeat(64),disclosure_digest:'c'.repeat(64),
 proposed_at_us:String(BigInt(Date.parse('2027-01-01T10:01:00.123Z'))*1000n+458n),reviewed_at_us:String(BigInt(Date.parse('2027-01-01T10:01:01Z'))*1000n)};
function setup({bindings=[b],sourceRows=[{receipt:envelope}],paymentDb={name:'vetit_payment_inbox_scratch',host:'127.0.0.1',fixture:true}}={}){
 const queries=[],sourceQueries=[],releases=[];let connects=0,rows=sourceRows;
 const payment={query:async(sql,args)=>{queries.push({sql,args});return {rows:sql.startsWith('select current_database')?[paymentDb]:bindings};}};
 const source={query:async(sql,args)=>{sourceQueries.push({sql,args});if(sql.startsWith('select current_database'))return {rows:[{name:cfg.sourceDatabaseName,host:'127.0.0.1'}]};
  if(sql.includes('read_authorized_evidence'))return {rows};return {rows:[]};},release:v=>releases.push(v)};
 const read=createLockedAuthorizedMarketplaceBindingReader({...cfg,sourcePool:{connect:async()=>{connects++;return source;}}});
 return {read:(x=scope)=>read(payment,x),withdraw:()=>{rows=[{receipt:null}]},queries,sourceQueries,releases,connects:()=>connects};
}
test('approved payment binding re-reads exact source on every invocation; a withdrawal rejects the next preview',async()=>{
 const f=setup(),v=await f.read();assert.equal(v.inspectionBinding.paymentInspectionId,id(8));assert.deepEqual(v.corroboration,evidence);
 assert.match(f.queries[1].sql,/source_authorization_id is not null/);
 assert.deepEqual(f.queries[1].args,[cfg.accountId,scope.providerOrderId,scope.orderId,scope.orderItemId,scope.requestId,cfg.sourceInstanceId]);
 assert.deepEqual(f.sourceQueries[3].args,[cfg.sourceInstanceId,scope.orderId,scope.orderItemId,scope.requestId,evidence.evidenceId,envelope.authorizationId]);
 f.withdraw();assert.equal(await f.read(),null);assert.equal(f.connects(),2);assert.deepEqual(f.releases,[false,true]);
});
test('missing, legacy synthetic, ambiguous, future or conflicting payment mappings do not connect to source',async()=>{
 for(const bindings of [[],[b,b],...[{account_id:'acc_Other'},{request_id:id(10)},{source_instance_id:id(10)},{source_authorization_id:null},
  {source_authorization_id:evidence.evidenceId},{source_receipt_fingerprint:null},{payment_inspection_id:envelope.authorizationId},{reviewed_at_us:String(BigInt(scope.nowMs+2)*1000n)}].map(p=>[{...b,...p}])]){
  const f=setup({bindings});assert.equal(await f.read(),null);assert.equal(f.connects(),0);
 }
 const f=setup({paymentDb:{name:'vetit_online',host:'127.0.0.1',fixture:true}});assert.equal(await f.read(),null);assert.equal(f.connects(),0);
});
test('changed authorization, source fingerprint, digest or authorization later than proposal fail closed',async()=>{
 for(const patch of [{authorizationId:id(99)},{sourceReceiptFingerprint:'d'.repeat(64)},{corroboration:{...evidence,inspectionReference:'ALTERED'}},
  {authorizedAt:'2027-01-01T10:01:00.123459Z'}]){
  const f=setup({sourceRows:[{receipt:{...envelope,...patch}}]});assert.equal(await f.read(),null);
 }
});
test('new adapter mode cannot enable any financial or inventory operation, capacity, or synthetic fallback',async()=>{
 let connects=0;const x={providerOrderId:scope.providerOrderId,orderItemId:scope.orderItemId,requestId:scope.requestId};
 const config={...cfg,pool:{connect:async()=>{connects++;throw Error('unexpected');}},readLockedRestockPolicy:async()=>null,readLockedAutomationEvidence:async()=>null,
  automationEvidenceMode:'authorized-marketplace-preview-rehearsal',readLockedAuthorizedMarketplaceEvidence:async()=>null};
 const adapter=createTestProductReturn(config);
 assert.deepEqual(await adapter.holdRoutineCapacity(x),{state:'manual_review',reason:'routine_capacity_disabled'});
 for(const method of ['approve','inspect','complete'])await assert.rejects(()=>adapter[method](x),/not confirmed/);
 await assert.rejects(()=>adapter.previewAutomatic({...x,authorizationId:envelope.authorizationId}),/not confirmed/);
 for(const patch of [{readLockedAuthorizedMarketplaceEvidence:undefined},{capacityMode:'synthetic-rehearsal'},{automationEvidenceMode:'synthetic-rehearsal'},{environment:'live'}])
  assert.throws(()=>createTestProductReturn({...config,...patch}),/not confirmed/);
 assert.equal(connects,0);
});
