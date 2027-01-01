// Offline release-review metadata only. No hosted adapter, migration versions,
// DDL output, apply mode, credential lookup, or approval.
import {readFileSync,statSync,realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {relative,isAbsolute,sep} from 'node:path';
import {stages,providerPilotSql,reviewProviderPilot} from './provider-pilot-readiness.mjs';
import {schemaFingerprintSql} from './fourteen-step-executor.mjs';
import {requireBackup} from './onboarding-atomic-plan.mjs';
import {cleanCheckoutRevision} from './test-build-revision.mjs';

const project='apfyfmokcynqiaxqvvxx';
const baselinePath='supabase/test-project/releases/provider-pilot-baseline-20261230.json';
export const baselineSha256='e38d4701eaf0ca9eddc1693ac32c07285ed742b0bb3ae869a0572380adb4bb0a';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const hex=(v,n)=>typeof v==='string'&&new RegExp('^[a-f0-9]{'+n+'}$').test(v);
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,keys)=>obj(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const timestamp=v=>{
 if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v))return NaN;
 const n=Date.parse(v);return Number.isFinite(n)&&new Date(n).toISOString().slice(0,19)===v.slice(0,19)?n:NaN;
};
const invalid=()=>{throw Error('Invalid or incomplete provider release review input.');};
const candidateStages=stages.filter(s=>s.id!=='appointment-lifecycle'&&s.restriction!=='disposable_loopback_only');
// Version 2 observes the same complete schema scope in every metadata arm.
// The older shared fingerprint has two scope lists; replacing only the shorter
// one changed the enum arm but silently missed the other catalog metadata.
const catalogFormat=2;
const reviewSchemas=['public','vetit_appointments','vetit_moderation','auth','storage','vetit_onboarding','vetit_catalogue','vetit_provider_setup','vetit_provider_services','vetit_provider_activation','extensions'];
const fingerprintScope=reviewSchemas.map(s=>"'"+s+"'").join(',');
const legacyScopes=/'public','vetit_appointments','vetit_moderation'(?:,'auth','storage')?/g;
const fingerprint=schemaFingerprintSql.replace(legacyScopes,fingerprintScope);
const backupKeys=['projectId','verified','successfulAt','inspectedAt','retentionHours','evidenceRef','restoreProcedureRef'];

function validLedgerRow(v){
 return exact(v,['version','name','payload_sha256','statements_count'])&&typeof v.version==='string'&&/^\d{14}$/.test(v.version)&&
 typeof v.name==='string'&&/^[a-zA-Z0-9_]{1,200}$/.test(v.name)&&Number.isSafeInteger(v.statements_count)&&v.statements_count>=0&&
 (v.statements_count===1?hex(v.payload_sha256,64):v.payload_sha256===null);
}
function baseline(read=()=>readFileSync(new URL('../'+baselinePath,import.meta.url))){
 const bytes=read();if(sha(bytes)!==baselineSha256)throw Error('Frozen provider predecessor source drift.');
 const data=JSON.parse(String(bytes));
 if(!exact(data,['format','project','sourceCheckpoint','rows'])||data.format!==1||data.project!==project||!hex(data.sourceCheckpoint,40)||
 !Array.isArray(data.rows)||data.rows.length!==23||!data.rows.every(validLedgerRow)||new Set(data.rows.map(r=>r.version)).size!==23||
 data.rows.some(r=>r.statements_count!==1))throw Error('Frozen provider predecessor manifest invalid.');
 return data.rows;
}

// This is one fixed catalog-only SELECT. It returns digests and exact function
// capability metadata, never migration bodies, records, credentials or account IDs.
// Project provenance must be independently established by the operator.
export function providerReleaseReviewSql(){
 return `WITH capabilities AS (
 ${providerPilotSql().replace(/;\s*$/,'')}
 ), ledger AS (
 SELECT version,name,cardinality(statements) AS statements_count,
 CASE WHEN cardinality(statements)=1 THEN pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1],'UTF8')),'hex') END AS payload_sha256
 FROM supabase_migrations.schema_migrations ORDER BY version LIMIT 101
 )
 SELECT jsonb_build_object('format',${catalogFormat},'observedAt',to_char(statement_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
 'schemaHash',(${fingerprint}),'ledger',(SELECT coalesce(jsonb_agg(to_jsonb(ledger) ORDER BY version),'[]'::jsonb) FROM ledger),
 'capabilities',(SELECT snapshot FROM capabilities)) AS snapshot;`;
}

export function reviewProviderRelease(input,expectedRevision,{now=Date.now(),readBaseline,readSource}={}){
 if(!hex(expectedRevision,40)||!Number.isFinite(now)||!exact(input,['projectId','revision','catalog','backup'])||
 input.projectId!==project||input.revision!==expectedRevision||
 !exact(input.catalog,['format','observedAt','schemaHash','ledger','capabilities'])||input.catalog.format!==catalogFormat||!hex(input.catalog.schemaHash,32)||
 !Number.isFinite(timestamp(input.catalog.observedAt))||!Array.isArray(input.catalog.ledger)||input.catalog.ledger.length>100||
 !input.catalog.ledger.every(validLedgerRow)||new Set(input.catalog.ledger.map(r=>r.version)).size!==input.catalog.ledger.length||
 (input.backup!==null&&(!exact(input.backup,backupKeys)||input.backup.projectId!==project)))invalid();

 const expected=baseline(readBaseline),actual=new Map(input.catalog.ledger.map(r=>[r.version,r]));
 const matches=expected.filter(e=>{
  const a=actual.get(e.version);
  return a&&a.name===e.name&&a.statements_count===e.statements_count&&a.payload_sha256===e.payload_sha256;
 }).length;
 const ledgerMatches=matches===23&&actual.size===23;
 const age=now-timestamp(input.catalog.observedAt),catalogFresh=age>=0&&age<=3600000;
 const capability=reviewProviderPilot(input.catalog.capabilities,{readSource});
 const byId=new Map(capability.stages.map(s=>[s.id,s]));
 const lifecycle=byId.get('appointment-lifecycle');
 const planned=candidateStages.map(s=>({id:s.id,path:s.path,sha256:s.sha256,dependencies:s.dependencies,state:byId.get(s.id).state,sourceState:byId.get(s.id).sourceState}));
 const correction=byId.get('provider-setup-corrections');
 const unexpectedInstallation=planned.some(s=>s.state!=='missing')||correction.state!=='missing';
 const sourceMatches=lifecycle.sourceState==='exact_source_match'&&planned.every(s=>s.sourceState==='exact_source_match');
 let backupState='missing';
 if(input.backup!==null){
  try{requireBackup(input.backup,now);backupState='fresh_metadata_only';}catch{backupState='invalid_or_expired';}
 }
 const blockers=[];
 if(!catalogFresh)blockers.push('fresh_test_catalog_snapshot_required');
 if(!ledgerMatches)blockers.push('preserved_23_row_ledger_reconciliation_required');
 if(lifecycle.state!=='metadata_matches_review_required')blockers.push('installed_lifecycle_metadata_reconciliation_required');
 if(unexpectedInstallation)blockers.push('partial_or_unexpected_provider_installation_reconciliation_required');
 if(!sourceMatches)blockers.push('pinned_proposal_source_reconciliation_required');
 if(backupState!=='fresh_metadata_only')blockers.push('fresh_independently_verified_backup_restore_required');
 return {
  format:1,projectId:project,expectedRevision,baselineSha256,
  catalogFresh,ledger:{expected:23,observed:actual.size,exactMatches:matches,state:ledgerMatches?'exact_match':'mismatch'},
  installedLifecycle:{state:lifecycle.state,sourceState:lifecycle.sourceState},
  excludedStage:{id:correction.id,restriction:correction.restriction,state:correction.state},
  plannedStages:planned,backupState,blockers,
  state:blockers.length?'blocked':'metadata_review_candidate_only',
  // Local, unsigned evidence can never attest to a hosted connection, restore,
  // full database equivalence, independent review or authority to execute.
  snapshotProvenanceVerified:false,recoveryVerified:false,schemaEquivalenceVerified:false,
  independentApprovalVerified:false,releasePayloadBuilt:false,hostedExecutionApproved:false,publicationApproved:false,
  requiredIndependentReview:['verify_exact_test_connection_and_current_schema','verify_private_backup_and_isolated_restore_receipts',
   'review_scoped_auth_rls_and_managed_storage_compatibility','freeze_new_payloads_and_rehearse_exact_versioned_release','obtain_separate_owner_test_activation_approval']
 };
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const [mode,input,...rest]=process.argv.slice(2);
  if(mode==='--sql'&&!input)process.stdout.write(providerReleaseReviewSql()+'\n');
  else if(mode==='--review'&&input&&!rest.length){
   const file=realpathSync(input),root=realpathSync(fileURLToPath(new URL('../',import.meta.url)));
   const rel=relative(root,file);
   if((!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep))||!statSync(file).isFile()||statSync(file).size>262144)invalid();
   const report=reviewProviderRelease(JSON.parse(readFileSync(file,'utf8')),cleanCheckoutRevision());
   process.stdout.write(JSON.stringify(report,null,2)+'\n');
   process.exitCode=report.blockers.length?2:0;
  }else invalid();
 }catch{process.stderr.write('Provider release review not prepared. Check the exact private Test evidence and clean checkout; no contents disclosed.\n');process.exitCode=1;}
}
