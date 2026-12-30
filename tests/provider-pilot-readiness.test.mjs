import test from 'node:test';
import assert from 'node:assert/strict';
import {stages,signatureList,verifyProviderSources,providerPilotSql,reviewProviderPilot} from '../scripts/provider-pilot-readiness.mjs';
const roles=['anon','authenticated','service_role','public'];
const expected=stages.flatMap(s=>s.rpcs);
const missing=e=>({signature:e.signature,present:false,securityDefiner:null,emptySearchPath:null,execute:null});
const matching=(e,legacy=false)=>({signature:e.signature,present:true,securityDefiner:!legacy&&['public.appointment_lifecycle_command(jsonb)','public.appointment_lifecycle_policy(uuid)','public.book_my_appointment(uuid,text)'].includes(e.signature)?false:e.definer,emptySearchPath:true,execute:Object.fromEntries(roles.map(r=>[r,e.roles.includes(r)]))});
const snapshot=functions=>({format:1,functions});
test('all nine proposals match their pinned exact source bytes, including the loopback-only correction restriction',()=>{
 const verified=verifyProviderSources();assert.equal(verified.length,9);assert.ok(verified.every(s=>s.state==='exact_source_match'));
 assert.equal(verified.find(s=>s.id==='provider-setup-corrections').restriction,'disposable_loopback_only');
 assert.equal(verifyProviderSources(()=>Buffer.from('unexpected')).filter(s=>s.state==='source_changed').length,9);
});
test('query is a fixed read-only metadata SELECT; exact signatures are unique and no input can alter SQL',()=>{
 const sql=providerPilotSql();assert.match(sql,/^WITH expected/);assert.equal(new Set(signatureList).size,expected.length);
 assert.doesNotMatch(sql,/\b(?:INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|GRANT|REVOKE|COPY|CALL)\b/i);
 for(const s of signatureList)assert.ok(sql.includes("'"+s+"'"));
 assert.match(sql,/to_regprocedure/);assert.match(sql,/has_function_privilege/);assert.match(sql,/aclexplode/);
});
test('absent provider and lifecycle functions yield actionable missing stages, never a release authorization',()=>{
 const r=reviewProviderPilot(snapshot(expected.map(missing)));
 assert.equal(r.matchingSignatures,0);assert.ok(r.stages.every(s=>s.state==='missing'));
 assert.deepEqual(r.stages.find(s=>s.id==='provider-availability').prerequisitesMissing,['appointment-lifecycle','provider-activation']);
 assert.equal(r.hostedExecutionApproved,false);assert.equal(r.publicationApproved,false);assert.equal(r.snapshotProvenanceVerified,false);
});
test('partial installation distinguishes missing signatures, excessive grants, security mode and search-path drift',()=>{
 const rows=expected.map(e=>matching(e));
 const service=rows.find(f=>f.signature.includes('reserve_provider_service_photo_v1'));Object.assign(service,missing(expected.find(e=>e.signature===service.signature)));
 const attestation=rows.find(f=>f.signature.includes('attest_provider_activation_v1'));attestation.execute.authenticated=true;attestation.securityDefiner=true;attestation.emptySearchPath=false;
 const r=reviewProviderPilot(snapshot(rows));
 assert.equal(r.stages.find(s=>s.id==='provider-service-photos').state,'partial');
 const activation=r.stages.find(s=>s.id==='provider-activation');assert.equal(activation.state,'permission_or_security_mismatch');
 assert.deepEqual(activation.functions.find(f=>f.signature===attestation.signature).findings,['security_mode_mismatch','search_path_not_empty','execute_grant_mismatch']);
 assert.deepEqual(r.stages.find(s=>s.id==='provider-availability').prerequisitesMissing,['provider-activation']);
});
test('even complete metadata and exact source are not evidence of runtime, backup, RLS, approval or publication',()=>{
 const r=reviewProviderPilot(snapshot(expected.map(e=>matching(e))));
 assert.equal(r.matchingSignatures,expected.length);assert.ok(r.stages.every(s=>s.state==='metadata_matches_review_required'));
 assert.ok(r.stages.every(s=>!s.prerequisitesMissing.length));assert.equal(r.hostedExecutionApproved,false);assert.equal(r.publicationApproved,false);
 assert.equal(r.readiness,'review_only_not_activation');
 assert.ok(reviewProviderPilot(snapshot(expected.map(e=>matching(e))),{readSource:()=>Buffer.from('changed')}).stages.every(s=>s.sourceState==='source_changed'));
});
test('reject incomplete, duplicate, unexpected, malformed or credential-bearing snapshots instead of inferring missing evidence',()=>{
 const rows=expected.map(e=>matching(e));
 for(const v of [snapshot(rows.slice(1)),snapshot([...rows.slice(1),rows[1]]),snapshot(rows.map((r,i)=>i===0?{...r,signature:'public.other()'}:r)),snapshot(rows.map((r,i)=>i===0?{...r,execute:{...r.execute,anon:'false'}}:r)),{...snapshot(rows),secret:'unexpected'}])assert.throws(()=>reviewProviderPilot(v),/Invalid or incomplete/);
});

test('the already installed lifecycle uses reviewed legacy definers; completed availability must use guarded invoker replacements',()=>{
 const legacy=expected.map(e=>stages[0].rpcs.includes(e)?matching(e,true):missing(e));
 const r=reviewProviderPilot(snapshot(legacy));
 assert.equal(r.stages[0].state,'metadata_matches_review_required');assert.equal(r.stages[1].state,'missing');
 const newRows=expected.map(e=>matching(e));
 newRows.find(r=>r.signature==='public.book_my_appointment(uuid,text)').securityDefiner=true;
 assert.equal(reviewProviderPilot(snapshot(newRows)).stages[0].state,'permission_or_security_mismatch');
});
