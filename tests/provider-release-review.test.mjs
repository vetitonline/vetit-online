import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {providerReleaseSnapshotSql,reviewProviderRelease} from '../scripts/provider-release-review.mjs';
import {stages} from '../scripts/provider-pilot-readiness.mjs';

const baseline='supabase/test-project/releases/provider-pilot-baseline-20261230.json';
const read=path=>readFileSync(new URL('../'+path,import.meta.url));
function snapshot(){
 return {format:1,ledger:JSON.parse(read(baseline)).rows,provider:{format:1,functions:stages.flatMap(s=>s.rpcs.map(r=>({
   signature:r.signature,present:s.id==='appointment-lifecycle',
   securityDefiner:s.id==='appointment-lifecycle'?r.definer:null,
   emptySearchPath:s.id==='appointment-lifecycle'?true:null,
   execute:s.id==='appointment-lifecycle'?Object.fromEntries(['anon','authenticated','service_role','public'].map(role=>[role,r.roles.includes(role)])):null,
 }))) }};
}

test('exact installed 23-row predecessor yields only seven ordered candidate stages, never execution approval',()=>{
 const report=reviewProviderRelease(snapshot());
 assert.equal(report.reviewState,'candidate_review_only');
 assert.equal(report.ledger.expected,23);assert.equal(report.ledger.observed,23);
 assert.deepEqual(report.proposedSteps.map(s=>s.id),['provider-setup','provider-service-draft','provider-service-edit','provider-service-photos','provider-service-review','provider-activation','provider-availability']);
 assert.ok(report.proposedSteps.every((s,i)=>s.order===i+1&&s.action==='proposal_for_review_only'));
 assert.ok(report.proposedSteps.slice(3).every(s=>s.path.endsWith('-scoped-v2.proposal.sql')));
 for(const gate of ['snapshotProvenanceVerified','backupVerified','hostedExecutionApproved','publicationApproved','deviceReady'])assert.equal(report[gate],false);
 assert.ok(report.excluded.some(s=>s.includes('provider-setup-corrections')));
});

test('missing, renamed, replaced and additional ledger rows all block without emitting plan steps',()=>{
 for(const change of [
   a=>a.ledger.pop(),
   a=>{a.ledger[6].name+='-other';},
   a=>{a.ledger[6].payload_sha256='a'.repeat(64);},
   a=>{a.ledger[6].statements_count=2;a.ledger[6].payload_sha256=null;},
   a=>a.ledger.push({...a.ledger[0],version:'20261231120000'}),
 ]){
   const a=snapshot();change(a);
   const report=reviewProviderRelease(a);assert.equal(report.reviewState,'blocked_drift');
   assert.ok(report.findings.includes('predecessor_ledger_drift'));assert.deepEqual(report.proposedSteps,[]);
 }
});

test('step 13 admits only the recorded normalized LF ledger digest, not an automatic line-ending exemption',()=>{
 const a=snapshot(),step=a.ledger.find(r=>r.version==='20261021133640');
 assert.equal(step.payload_sha256,'cee19f651c0a639dea22ab5269c3b2f94aea06dd376dd13867f53612cd77164b');
 step.payload_sha256='308a6b19446fa9aaa399888062dc40bb3adcd64943fa92553a2c2c4cbc70d067';
 assert.equal(reviewProviderRelease(a).reviewState,'blocked_drift');
});

test('installed lifecycle grant drift and any existing provider stage require independent reconciliation',()=>{
 const a=snapshot();a.provider.functions[0].execute.public=true;
 assert.ok(reviewProviderRelease(a).findings.includes('installed_lifecycle_metadata_drift'));
 const b=snapshot();const x=b.provider.functions.find(r=>r.signature.startsWith('public.create_provider_setup_v1'));
 Object.assign(x,{present:true,securityDefiner:false,emptySearchPath:true,execute:{anon:false,authenticated:true,service_role:false,public:false}});
 const report=reviewProviderRelease(b);assert.ok(report.findings.includes('provider_partial_or_existing_installation_requires_reconciliation'));assert.deepEqual(report.proposedSteps,[]);
});

test('unreviewed source change, including baseline modification, fails closed',()=>{
 assert.throws(()=>reviewProviderRelease(snapshot(),{readSource:path=>path===baseline?Buffer.from('{}'):read(path)}),/checkpoint changed/);
 const report=reviewProviderRelease(snapshot(),{readSource:path=>path.endsWith('provider-service-photos-scoped-v2.proposal.sql')?Buffer.from('-- drift'):read(path)});
 assert.ok(report.findings.includes('source_missing_or_changed'));assert.deepEqual(report.proposedSteps,[]);
});

test('malformed options, duplicate rows and incomplete capabilities cannot declare readiness',()=>{
 const a=snapshot();a.ledger.push(a.ledger[0]);assert.throws(()=>reviewProviderRelease(a),/Invalid release snapshot/);
 const b=snapshot();b.provider.functions.pop();assert.throws(()=>reviewProviderRelease(b),/Invalid or incomplete/);
 const c=snapshot();c.approved=true;assert.throws(()=>reviewProviderRelease(c),/Invalid release snapshot/);
});

test('single read-only SQL statement reports only digest ledger metadata and fixed signatures',()=>{
 const sql=providerReleaseSnapshotSql();
 assert.match(sql,/cardinality\(statements\)/);assert.match(sql,/sha256\(pg_catalog.convert_to\(statements\[1\]/);
 assert.match(sql,/supabase_migrations.schema_migrations/);assert.match(sql,/to_regprocedure\(signature\)/);
 assert.doesNotMatch(sql,/\b(insert into|update .* set|delete from|alter table|create table|drop table|grant execute|revoke execute|set role)\b/i);
 assert.equal((sql.match(/;/g)||[]).length,1);
 assert.doesNotMatch(sql,/auth\.users|storage\.objects|select\s+statements\b/i);
});
