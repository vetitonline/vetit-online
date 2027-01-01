import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stages,signatureList} from '../scripts/provider-pilot-readiness.mjs';
import {providerReleaseReviewSql,reviewProviderRelease} from '../scripts/provider-pilot-release-review.mjs';
const raw=readFileSync(new URL('../supabase/test-project/releases/provider-pilot-baseline-20261230.json',import.meta.url));
const baseline=JSON.parse(raw);
const project=baseline.project,revision='a'.repeat(40),now=Date.parse('2027-01-01T18:00:00Z');
const roles=['anon','authenticated','service_role','public'];
const iso=n=>new Date(n).toISOString();
const missing=e=>({signature:e.signature,present:false,securityDefiner:null,emptySearchPath:null,execute:null});
const installed=e=>({signature:e.signature,present:true,securityDefiner:e.definer,emptySearchPath:true,execute:Object.fromEntries(roles.map(r=>[r,e.roles.includes(r)]))});
const freshBackup=()=>({projectId:project,verified:true,successfulAt:iso(now-4*3600000),inspectedAt:iso(now-120000),retentionHours:48,evidenceRef:'private-synthetic-export-reference',restoreProcedureRef:'private-synthetic-restore-reference'});
const input=()=>({projectId:project,revision,catalog:{format:2,observedAt:iso(now-60000),schemaHash:'1'.repeat(32),ledger:structuredClone(baseline.rows),
 capabilities:{format:1,functions:stages.flatMap(s=>s.rpcs.map(s.id==='appointment-lifecycle'?installed:missing))}},backup:null});
const assess=(value,options={})=>reviewProviderRelease(value,revision,{now,...options});
test('fixed single read-only catalog query returns only timestamps, digests, ledger structure and exact capability metadata',()=>{
 const sql=providerReleaseReviewSql();
 assert.match(sql,/^WITH capabilities AS/);assert.match(sql,/LIMIT 101/);assert.match(sql,/sha256/);assert.match(sql,/statement_timestamp/);
 assert.match(sql,/vetit_provider_setup/);assert.match(sql,/schemaHash/);
 assert.doesNotMatch(sql,/\b(?:INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|GRANT|REVOKE|COPY|CALL)\b/i);
 assert.equal(sql.split(';').length,2);
 for(const signature of signatureList)assert.ok(sql.includes("'"+signature+"'"));
});
test('v2 provider fingerprint covers all ten metadata arms with the same complete schema scope',()=>{
 const sql=providerReleaseReviewSql();
 const expected=['public','vetit_appointments','vetit_moderation','auth','storage','vetit_onboarding','vetit_catalogue','vetit_provider_setup','vetit_provider_services','vetit_provider_activation','extensions'];
 const arms=[...sql.matchAll(/(?:nspname|schemaname) in \(([^)]+)\)/g)];
 assert.equal(arms.length,10,'expected schema, relation, column, function, constraint, index, trigger, policy, default ACL and enum arms');
 for(const [,scope] of arms)assert.deepEqual(scope.split(',').map(s=>s.slice(1,-1)),expected);
 assert.match(sql,/jsonb_build_object\('format',2,'observedAt'/);
});
test('v1 catalog receipts cannot be carried forward after the checksum scope correction',()=>{
 const i=input();i.catalog.format=1;i.backup=freshBackup();
 assert.throws(()=>assess(i),/Invalid or incomplete provider release review input/);
});
test('exact preserved baseline and absent provider functions still block on missing recovery and exclude installed lifecycle/corrections',()=>{
 const r=assess(input());
 assert.deepEqual(r.ledger,{expected:23,observed:23,exactMatches:23,state:'exact_match'});
 assert.equal(r.state,'blocked');assert.deepEqual(r.blockers,['fresh_independently_verified_backup_restore_required']);
 assert.equal(r.plannedStages.length,7);assert.equal(r.plannedStages[0].id,'provider-setup');assert.equal(r.plannedStages.at(-1).id,'provider-availability');
 assert.ok(r.plannedStages.every(s=>s.sourceState==='exact_source_match'&&s.state==='missing'));
 assert.equal(r.installedLifecycle.state,'metadata_matches_review_required');assert.equal(r.excludedStage.id,'provider-setup-corrections');
 assert.equal(r.recoveryVerified,false);assert.equal(r.releasePayloadBuilt,false);assert.equal(r.hostedExecutionApproved,false);
});
test('fresh backup metadata can only enable independent review and never verify backup, authority, runtime or release',()=>{
 const i=input();i.backup=freshBackup();i.catalog.ledger.reverse();
 const r=assess(i);
 assert.equal(r.state,'metadata_review_candidate_only');assert.deepEqual(r.blockers,[]);assert.equal(r.backupState,'fresh_metadata_only');
 for(const field of ['snapshotProvenanceVerified','recoveryVerified','schemaEquivalenceVerified','independentApprovalVerified','releasePayloadBuilt','hostedExecutionApproved','publicationApproved'])assert.equal(r[field],false);
 assert.doesNotMatch(JSON.stringify(r),/private-synthetic|observedAt|schemaHash/);
});
test('wrong payload, migration count or frozen baseline bytes cannot advance a release review',()=>{
 for(const edit of [
  i=>i.catalog.ledger[0].payload_sha256='b'.repeat(64),
  i=>i.catalog.ledger[0].name='different',
  i=>i.catalog.ledger[0].statements_count=2,
  i=>i.catalog.ledger.pop(),
  i=>i.catalog.ledger.push({...i.catalog.ledger[0],version:'20270101000000'})
 ]){
  const i=input();i.backup=freshBackup();edit(i);
  if(i.catalog.ledger[0].statements_count===2)i.catalog.ledger[0].payload_sha256=null;
  assert.ok(assess(i).blockers.includes('preserved_23_row_ledger_reconciliation_required'));
 }
 assert.throws(()=>assess(input(),{readBaseline:()=>Buffer.concat([raw,Buffer.from(' ')] )}),/source drift/);
});
test('stale or future catalog, expired export/inspection, and false recovery metadata never advance',()=>{
 for(const t of [now-3600001,now+1]){const i=input();i.catalog.observedAt=iso(t);i.backup=freshBackup();assert.ok(assess(i).blockers.includes('fresh_test_catalog_snapshot_required'));}
 for(const patch of [{successfulAt:iso(now-86400001)},{inspectedAt:iso(now-3600001)},{inspectedAt:iso(now+1)},{verified:false},{retentionHours:1}]){
  const i=input();i.backup={...freshBackup(),...patch};assert.equal(assess(i).backupState,'invalid_or_expired');
 }
});
test('partial provider installation, unexpected corrections, lifecycle grant drift or changed proposal source require reconciliation',()=>{
 for(const id of ['provider-service-edit','provider-setup-corrections']){
  const i=input();i.backup=freshBackup();const expected=stages.find(s=>s.id===id).rpcs[0];
  i.catalog.capabilities.functions=i.catalog.capabilities.functions.map(f=>f.signature===expected.signature?installed(expected):f);
  assert.ok(assess(i).blockers.includes('partial_or_unexpected_provider_installation_reconciliation_required'));
 }
 const i=input();i.catalog.capabilities.functions[0].execute.anon=true;
 assert.ok(assess(i).blockers.includes('installed_lifecycle_metadata_reconciliation_required'));
 assert.ok(assess(input(),{readSource:()=>Buffer.from('modified')}).blockers.includes('pinned_proposal_source_reconciliation_required'));
});
test('malformed, incomplete, duplicate, wrong-project/revision or credential-bearing input is rejected without an optimistic report',()=>{
 for(const edit of [
  i=>i.projectId='production',
  i=>i.revision='b'.repeat(40),
  i=>i.catalog.observedAt='2027-02-30T00:00:00Z',
  i=>i.catalog.ledger.push(i.catalog.ledger[0]),
  i=>i.catalog.capabilities.functions.pop(),
  i=>i.catalog.extra='unknown',
  i=>i.backup={...freshBackup(),projectId:'production'},
  i=>i.backup={...freshBackup(),credential:'never include credentials'}
 ]){const i=input();edit(i);assert.throws(()=>assess(i));}
});
