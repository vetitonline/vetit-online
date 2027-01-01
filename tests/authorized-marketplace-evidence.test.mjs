import test from 'node:test';
import assert from 'node:assert/strict';
import {createDisposableMarketplaceEvidenceReader} from '../src/lib/payments/authorized-marketplace-evidence.server.js';
import {corroborationDigest} from '../src/lib/payments/verified-return-evidence.server.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const config={enabled:true,databaseMode:'disposable-test',environment:'test',sourceDatabaseName:'vetit_disposable_marketplace_ci',sourceInstanceId:id(1)};
const key={orderId:id(2),orderItemId:id(3),requestId:id(4),evidenceId:id(5),authorizationId:id(6)};
const corroboration={state:'recorded',orderId:key.orderId,orderItemId:key.orderItemId,requestId:key.requestId,evidenceId:key.evidenceId,reportedReason:'damaged',quantityReceived:1,
 inspectionReference:'INS-TEST',inspectionPolicyReference:'PROC-TEST',inspectionDisposition:'do_not_restock',inspectedAt:'2027-01-01T10:00:00+00:00',
 decisionPolicyReference:'DEC-TEST',outcome:'claim_corroborated',reviewedAt:'2027-01-01T10:01:00.123456+00:00'};
const envelope={state:'authorized',sourceInstanceId:config.sourceInstanceId,authorizationId:key.authorizationId,authorizationReference:'HANDOFF-TEST',
 authorizedAt:'2027-01-01T10:01:00.123457+00:00',sourceReceiptFingerprint:'a'.repeat(64),corroboration};
function setup({db={name:config.sourceDatabaseName,host:'127.0.0.1'},rows=[{receipt:envelope}],error=false}={}){
 let connections=0;const queries=[],releases=[];
 const c={query:async(sql,args)=>{queries.push({sql,args});if(sql.startsWith('select current_database'))return {rows:[db]};
  if(sql.includes('read_authorized_evidence')){if(error)throw Error('private detail');return {rows};}return {rows:[]};},release:v=>releases.push(v)};
 const reader=createDisposableMarketplaceEvidenceReader({...config,sourcePool:{connect:async()=>{connections++;return c;}}});
 return {read:(v=key)=>reader(v),connections:()=>connections,queries,releases};
}
test('source export uses only an exact six-identity private RPC in a read-only transaction',async()=>{
 const f=setup(),r=await f.read();assert.deepEqual(r,{...envelope,corroborationDigest:corroborationDigest(corroboration)});
 assert.deepEqual(f.queries.map(x=>x.sql),['begin read only','select current_database() name,host(inet_server_addr()) host','set local role vetit_evidence_export_reader',
  'select vetit_return_intake.read_authorized_evidence($1,$2,$3,$4,$5,$6) receipt','commit']);
 assert.deepEqual(f.queries[3].args,[config.sourceInstanceId,key.orderId,key.orderItemId,key.requestId,key.evidenceId,key.authorizationId]);
 assert.deepEqual(f.releases,[false]);
});
test('foreign database, absent or withdrawn receipt, altered identity, timestamp and specialist result fail closed',async()=>{
 for(const options of [{db:{name:'vetit_online',host:'127.0.0.1'}},{db:{name:config.sourceDatabaseName,host:'192.0.2.1'}},{rows:[]},{rows:[{receipt:null}]},{error:true},
  ...[{state:'withdrawn'},{sourceInstanceId:id(9)},{authorizationId:id(9)},{authorizedAt:'2027-01-01T10:01:00.123455+00:00'},
   {sourceReceiptFingerprint:'invalid'},{authorizerId:id(9)},{corroboration:{...corroboration,evidenceId:id(9)}},
   {corroboration:{...corroboration,outcome:'manual_review'}},{corroboration:{...corroboration,inspectionDisposition:'specialist_review'}}].map(p=>({rows:[{receipt:{...envelope,...p}}]}))]){
  const f=setup(options);assert.equal(await f.read(),null);assert.equal(f.queries.at(-1).sql,'rollback');assert.deepEqual(f.releases,[true]);
 }
});
test('invalid scope and hosted or disabled configurations never connect',async()=>{
 const f=setup();for(const v of [{...key,actorId:id(9)},{...key,authorizationId:'missing'},null])assert.equal(await f.read(v),null);
 assert.equal(f.connections(),0);
 const sourcePool={connect:async()=>{throw Error('unexpected');}};
 for(const bad of [{enabled:false},{environment:'live'},{databaseMode:'hosted'},{sourceDatabaseName:'vetit_online'},{sourceInstanceId:'unknown'}])
 assert.throws(()=>createDisposableMarketplaceEvidenceReader({...config,sourcePool,...bad}),/unavailable/);
});
