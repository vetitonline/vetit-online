import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {providerHostedPreflightSql,reviewProviderHostedPreflight,predecessorExpectations} from '../scripts/provider-hosted-preflight.mjs';
import {stages} from '../scripts/provider-pilot-readiness.mjs';

const now=Date.parse('2026-12-31T00:01:00.000Z');
const baseline='supabase/test-project/releases/provider-pilot-baseline-20261230.json';
const read=path=>readFileSync(new URL('../'+path,import.meta.url));
function snapshot(){
 const e=predecessorExpectations();
 return {format:1,capturedAt:'2026-12-31T00:00:00.000Z',schemaHash:'a'.repeat(32),
 predecessor:{format:1,ledger:JSON.parse(read(baseline)).rows,provider:{format:1,functions:stages.flatMap(s=>s.rpcs.map(r=>{
  const present=s.id==='appointment-lifecycle';
  return {signature:r.signature,present,securityDefiner:present?r.definer:null,emptySearchPath:present?true:null,
   execute:present?Object.fromEntries(['anon','authenticated','service_role','public'].map(role=>[role,r.roles.includes(role)])):null};
 }))}},
 functions:e.functions.map(x=>({signature:x.signature,body:x.body,definer:x.definer,emptySearchPath:true,
  execute:{anon:x.anon,authenticated:x.auth,service_role:x.service??false,public:false}})),
 storageRls:true,storagePolicyCount:10,policies:e.policies,providerSchemas:[],
 legacyCounts:{providerProfiles:0,providerLocations:0,serviceOfferings:0,appointmentSlots:0}};
}
const review=(s,options={})=>reviewProviderHostedPreflight(s,{now,...options});
function blocked(change,reason){
 const a=snapshot();change(a);const report=review(a);
 assert.equal(report.reviewState,'blocked');assert.ok(report.findings.includes(reason));
 assert.deepEqual(report.proposedSteps,[]);assert.equal(report.hostedExecutionApproved,false);
}
test('exact predecessor metadata returns only seven ordered review proposals without authorizing any execution',()=>{
 const r=review(snapshot());
 assert.equal(r.reviewState,'preflight_matches_review_only');
 assert.equal(r.ledger.observed,23);assert.equal(r.matchingSignatures,5);
 assert.equal(r.checkedFunctions,14);assert.equal(r.checkedPolicies,7);
 assert.equal(r.proposedSteps.length,7);
 assert.ok(r.proposedSteps.every((s,i)=>s.order===i+1&&s.action==='proposal_for_review_only'));
 for(const gate of ['backupVerified','snapshotProvenanceVerified','hostedExecutionApproved','publicationApproved','deviceReady'])assert.equal(r[gate],false);
});
test('any required function body, security mode, search path, role EXECUTE grant or missing function blocks',()=>{
 for(const change of [
 a=>{a.functions[0].body='b'.repeat(64);},
 a=>{a.functions[0].definer=!a.functions[0].definer;},
 a=>{a.functions[0].emptySearchPath=false;},
 ...['anon','authenticated','service_role','public'].map(role=>a=>{const x=a.functions.find(f=>f.signature!=='public.guard_seller_catalog_mutations()');x.execute[role]=!x.execute[role];}),
 a=>{Object.assign(a.functions[0],{body:null,definer:null,emptySearchPath:null,execute:null});},
 ])blocked(change,'predecessor_function_drift');
});
test('storage policy expression, command, mode, role, absence and RLS drift block',()=>{
 for(const change of [
 a=>{a.policies[0].usingSha='b'.repeat(64);},
 a=>{a.policies[0].checkSha='b'.repeat(64);},
 a=>{a.policies[0].command='*';},
 a=>{a.policies[0].permissive=!a.policies[0].permissive;},
 a=>{a.policies[0].roles.push('anon');},
 a=>{Object.assign(a.policies[0],{command:null,permissive:null,roles:null,usingSha:null,checkSha:null});},
 a=>{a.storageRls=false;},a=>{a.storageRls=null;},a=>{a.storagePolicyCount=0;},
 ])blocked(change,'storage_policy_drift');
});
test('provider schema, any legacy data and prior release mismatch block',()=>{
 blocked(a=>a.providerSchemas.push('vetit_provider_setup'),'unrecorded_provider_schema');
 for(const key of Object.keys(snapshot().legacyCounts))blocked(a=>{a.legacyCounts[key]=1;},'legacy_records_require_review');
 blocked(a=>a.predecessor.ledger.pop(),'predecessor_ledger_drift');
 blocked(a=>{a.predecessor.provider.functions[0].execute.public=true;},'installed_lifecycle_metadata_drift');
});
test('stale and future snapshots fail, including timestamps outside the one-hour window by one millisecond',()=>{
 blocked(a=>{a.capturedAt=new Date(now-3600001).toISOString();},'inspection_stale_or_future');
 blocked(a=>{a.capturedAt=new Date(now+1).toISOString();},'inspection_stale_or_future');
 const a=snapshot();a.capturedAt=new Date(now-3600000).toISOString();assert.deepEqual(review(a).findings,[]);
});
test('invalid timestamps, unknown fields, duplicate and malformed metadata fail closed',()=>{
 for(const change of [
 a=>{a.approved=true;},a=>{a.capturedAt='2026-02-30T00:00:00.000Z';},
 a=>{a.schemaHash='unknown';},a=>a.functions.pop(),a=>{a.functions[0]=a.functions[1];},
 a=>{a.functions[0].signature='unknown()';},a=>{a.functions[0].execute.public='false';},
 a=>{a.policies[0]=a.policies[1];},a=>{a.policies[0].name='unknown';},
 a=>{a.policies[0].usingSha='raw expression';},a=>{a.legacyCounts.providerProfiles=-1;},
 a=>{a.providerSchemas=['unreviewed'];},a=>{a.storagePolicyCount='10';},
 ]){const a=snapshot();change(a);assert.throws(()=>review(a),/Invalid|Malformed/);}
});
test('tampered reviewed sources or frozen ledger are refused',()=>{
 assert.throws(()=>review(snapshot(),{readSource:path=>path.endsWith('provider-service-photos-scoped-v2.proposal.sql')?Buffer.from('-- drift'):read(path)}),/source drift/);
 assert.throws(()=>review(snapshot(),{readSource:path=>path===baseline?Buffer.from('{}'):read(path)}),/checkpoint changed/);
});
test('collector uses one read-only transaction, fixed search path and digests, not raw body or customer rows',()=>{
 const sql=providerHostedPreflightSql();
 assert.match(sql,/^BEGIN READ ONLY;\nSET LOCAL search_path=pg_catalog,public;/);
 assert.match(sql,/\) AS snapshot;\nROLLBACK;$/);
 assert.match(sql,/sha256\(convert_to\(replace\(p\.prosrc/);
 assert.match(sql,/pg_get_expr\(p\.polqual/);
 assert.match(sql,/pg_get_expr\(p\.polwithcheck/);
 assert.match(sql,/has_function_privilege/);
 assert.doesNotMatch(sql,/\b(insert into|update .* set|delete from|alter table|create table|drop table|grant execute|revoke execute|set role)\b/i);
 assert.doesNotMatch(sql,/auth\.users|select\s+\*\s+from\s+public\.provider_profiles/i);
});
