// Read-only review package: never connects to a database, prepares migration
// SQL, writes receipts, or grants execution/deployment/publication authority.
import {createHash} from 'node:crypto';
import {readFileSync,statSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {providerPilotSql,reviewProviderPilot,stages} from './provider-pilot-readiness.mjs';

const baselinePath='supabase/test-project/releases/provider-pilot-baseline-20261230.json';
const baselineHash='e38d4701eaf0ca9eddc1693ac32c07285ed742b0bb3ae869a0572380adb4bb0a';
const project='apfyfmokcynqiaxqvvxx';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const ledgerRow=r=>exact(r,['version','name','statements_count','payload_sha256'])&&
 typeof r.version==='string'&&/^\d{14}$/.test(r.version)&&typeof r.name==='string'&&r.name.length>0&&
 Number.isSafeInteger(r.statements_count)&&r.statements_count>=0&&(r.payload_sha256===null||hash(r.payload_sha256))&&
 (r.statements_count===1?hash(r.payload_sha256):r.payload_sha256===null);

export function providerReleaseSnapshotSql(){
  // One statement and database snapshot. Only ledger digests and fixed RPC
  // metadata are returned: never statement text, row data or secrets.
  return `SELECT jsonb_build_object('format',1,'ledger',(
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'version',version,'name',name,'statements_count',cardinality(statements),
      'payload_sha256',CASE WHEN cardinality(statements)=1 THEN
      pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1],'UTF8')),'hex') END)
      ORDER BY version),'[]'::jsonb)
    FROM supabase_migrations.schema_migrations
  ),'provider',(SELECT snapshot FROM (${providerPilotSql().trim().replace(/;$/,'')}) provider_metadata)) AS snapshot;`;
}

export function reviewProviderRelease(snapshot,{readSource=read}={}){
  const bytes=readSource(baselinePath);
  if(digest(bytes)!==baselineHash)throw Error('Frozen predecessor checkpoint changed.');
  const base=JSON.parse(bytes);
  if(base.project!==project||base.format!==1||base.rows.length!==23||!base.rows.every(ledgerRow))throw Error('Invalid frozen predecessor.');
  if(!exact(snapshot,['format','ledger','provider'])||snapshot.format!==1||!Array.isArray(snapshot.ledger)||
    snapshot.ledger.length>1000||!snapshot.ledger.every(ledgerRow)||new Set(snapshot.ledger.map(r=>r.version)).size!==snapshot.ledger.length)throw Error('Invalid release snapshot.');
  const expected=new Map(base.rows.map(r=>[r.version,r]));
  const observed=new Map(snapshot.ledger.map(r=>[r.version,r]));
  const ledgerFindings=[];
  for(const [version,row] of expected){
    const actual=observed.get(version);
    if(!actual)ledgerFindings.push({version,reason:'missing'});
    else if(row.name!==actual.name||row.statements_count!==actual.statements_count||row.payload_sha256!==actual.payload_sha256)ledgerFindings.push({version,reason:'different_payload_or_name'});
  }
  for(const version of observed.keys())if(!expected.has(version))ledgerFindings.push({version,reason:'unexpected_version'});
  const pilot=reviewProviderPilot(snapshot.provider,{readSource});
  const preserved=pilot.stages.find(s=>s.id==='appointment-lifecycle');
  const provider=pilot.stages.filter(s=>s.id!=='appointment-lifecycle');
  const findings=[];
  if(ledgerFindings.length)findings.push('predecessor_ledger_drift');
  if(pilot.source.some(s=>s.state!=='exact_source_match'))findings.push('source_missing_or_changed');
  if(preserved.state!=='metadata_matches_review_required')findings.push('installed_lifecycle_metadata_drift');
  if(provider.some(s=>s.state!=='missing'))findings.push('provider_partial_or_existing_installation_requires_reconciliation');
  const steps=stages.filter(s=>s.id!=='appointment-lifecycle'&&s.restriction!=='disposable_loopback_only').map((s,i)=>({
    order:i+1,id:s.id,path:s.path,sha256:s.sha256,dependencies:s.dependencies,
    action:'proposal_for_review_only'
  }));
  return {
    format:1,targetProject:project,sourceCheckpoint:base.sourceCheckpoint,
    baselineSha256:baselineHash,
    ledger:{expected:base.rows.length,observed:snapshot.ledger.length,findings:ledgerFindings},
    matchingSignatures:pilot.matchingSignatures,requiredSignatures:pilot.requiredSignatures,
    findings,reviewState:findings.length?'blocked_drift':'candidate_review_only',
    proposedSteps:findings.length?[]:steps,
    excluded:['existing appointment lifecycle and all 23 ledger entries: preserve; never replay','provider-setup-corrections: disposable-only proposal; separate hosted adaptation required'],
    remainingGates:['independently verify Test project and snapshot provenance','fresh database and Storage backup with independently verified isolated restore','rehearse exact transaction/ledger wrappers against the restored schema and managed Storage delegation','review installed schema/function body/ACL/RLS equivalence and real role execution','freeze executable payload hashes and approve exact Test-only executor, rollback/resume and deployment','validate approved fixtures, exact revision and device builds'],
    snapshotProvenanceVerified:false,backupVerified:false,hostedExecutionApproved:false,publicationApproved:false,deviceReady:false,
  };
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
   const [mode,input,...rest]=process.argv.slice(2);
   if(mode==='--sql'&&!input)process.stdout.write(providerReleaseSnapshotSql()+'\n');
   else if(mode==='--review'&&input&&!rest.length){
     const stat=statSync(input);if(!stat.isFile()||stat.size>262144)throw Error('Invalid snapshot file.');
     const report=reviewProviderRelease(JSON.parse(readFileSync(input,'utf8')));
     process.stdout.write(JSON.stringify(report,null,2)+'\n');
     process.exitCode=report.findings.length?2:0;
   }else throw Error('Invalid command.');
 }catch{console.error('Provider release review: invalid source or snapshot; no execution authorized.');process.exitCode=1;}
}
