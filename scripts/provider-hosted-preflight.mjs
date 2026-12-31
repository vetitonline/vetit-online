// Read-only metadata collector and reviewer. No credentials, application data,
// mutation, wrapper generation, migration execution or release authorization.
import {readFileSync,statSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {providerReleaseSnapshotSql,reviewProviderRelease} from './provider-release-review.mjs';
import {verifyProviderSources,stages} from './provider-pilot-readiness.mjs';
import {schemaFingerprintSql as existingFingerprint} from './fourteen-step-executor.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const roles=['anon','authenticated','service_role','public'];
const schemas=['vetit_provider_setup','vetit_provider_services','vetit_provider_activation','vetit_provider_release'];
const q=v=>"'"+String(v).replaceAll("'","''")+"'";
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const bool=v=>typeof v==='boolean';
const utc=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const counts=['providerProfiles','providerLocations','serviceOfferings','appointmentSlots'];
const schemaNames="'public','vetit_appointments','vetit_moderation','vetit_onboarding','vetit_catalogue','vetit_provider_setup','vetit_provider_services','vetit_provider_activation','extensions'";
export const providerHostedFingerprintSql=existingFingerprint.replaceAll("'public','vetit_appointments','vetit_moderation'",schemaNames);

// Extract a bounded table of reviewed expectations from the exact pinned v2
// proposals, not from the supplied snapshot. No new SQL hashes are invented.
export function predecessorExpectations(readSource=read){
 if(verifyProviderSources(readSource).some(s=>s.state!=='exact_source_match'))throw Error('Provider source drift.');
 const source=id=>readSource(stages.find(s=>s.id===id).path).toString('utf8');
 const moderation=[...source('provider-service-review').split(') e(signature,body_sha256)')[0].matchAll(/\('([^']+)','([a-f0-9]{64})'\)/g)].map(m=>({
  signature:m[1],body:m[2],definer:m[1]==='public.guard_seller_catalog_mutations()',anon:false,auth:false,
  // The trigger function's service-role ACL is reviewed separately; the
  // frozen source revoked PUBLIC/anon/authenticated, not service_role.
  service:m[1]==='public.guard_seller_catalog_mutations()'?null:false,
 }));
 const lifecycle=[...source('provider-availability').split(') as v(signature,body_sha256,definer,anon_execute,auth_execute)')[0].matchAll(/\('([^']+)','([a-f0-9]{64})',(true|false),(true|false),(true|false)\)/g)].map(m=>({
  signature:m[1],body:m[2],definer:m[3]==='true',anon:m[4]==='true',auth:m[5]==='true',service:false,
 }));
 if(lifecycle.length!==9||lifecycle[8].signature!=='vetit_provider_activation.is_live(uuid,uuid)')throw Error('Unexpected availability predecessor list.');
 // Activation is not installed until stage six; its exact digest is checked
 // by the availability SQL itself. The first eight are already installed.
 lifecycle.pop();
 const policies=[...source('provider-service-photos').split(') e(name,command,permissive,roles,using_sha256,check_sha256)')[0].matchAll(/\('([^']+)','([adw])',(true|false),ARRAY\['authenticated'\]::text\[\],'([a-f0-9]{64})','([a-f0-9]{64})'\)/g)].map(m=>({
  name:m[1],command:m[2],permissive:m[3]==='true',roles:['authenticated'],usingSha:m[4],checkSha:m[5]
 }));
 if(moderation.length!==6||lifecycle.length!==8||policies.length!==7)throw Error('Unexpected reviewed predecessor lists.');
 return {functions:[...moderation,...lifecycle],policies};
}

export function providerHostedPreflightSql(readSource=read){
 const expected=predecessorExpectations(readSource);
 const signatures=expected.functions.map(x=>q(x.signature)).join(',');
 const policyNames=expected.policies.map(x=>q(x.name)).join(',');
 return `BEGIN READ ONLY;
SET LOCAL search_path=pg_catalog,public;
SELECT jsonb_build_object(
 'format',1,
 'capturedAt',to_char(statement_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
 'schemaHash',(${providerHostedFingerprintSql}),
 'predecessor',(SELECT snapshot FROM (${providerReleaseSnapshotSql().trim().replace(/;$/,'')}) predecessor_metadata),
 'functions',(
  SELECT jsonb_agg(jsonb_build_object('signature',signature,'body',
  CASE WHEN p.oid IS NOT NULL THEN encode(sha256(convert_to(replace(p.prosrc,E'\\r\\n',E'\\n'),'UTF8')),'hex') END,
  'definer',p.prosecdef,'emptySearchPath',CASE WHEN p.oid IS NOT NULL THEN coalesce(p.proconfig && array['search_path=""','search_path='],false) END,
  'execute',CASE WHEN p.oid IS NOT NULL THEN jsonb_build_object('anon',has_function_privilege('anon',p.oid,'EXECUTE'),
  'authenticated',has_function_privilege('authenticated',p.oid,'EXECUTE'),'service_role',has_function_privilege('service_role',p.oid,'EXECUTE'),
  'public',exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE')) END) ORDER BY signature)
  FROM unnest(array[${signatures}]::text[]) signature LEFT JOIN pg_proc p ON p.oid=to_regprocedure(signature)
 ),
 'storageRls',(SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('storage.objects')),
 'storagePolicyCount',(SELECT count(*) FROM pg_policy WHERE polrelid=to_regclass('storage.objects')),
 'policies',(
  SELECT jsonb_agg(jsonb_build_object('name',expected_name,'command',p.polcmd::text,'permissive',p.polpermissive,
  'roles',CASE WHEN p.oid IS NOT NULL THEN ARRAY(select r.rolname::text from pg_roles r where r.oid=any(p.polroles) order by r.rolname) END,
  'usingSha',CASE WHEN p.oid IS NOT NULL THEN encode(sha256(convert_to(coalesce(pg_get_expr(p.polqual,p.polrelid),''),'UTF8')),'hex') END,
  'checkSha',CASE WHEN p.oid IS NOT NULL THEN encode(sha256(convert_to(coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),'UTF8')),'hex') END) ORDER BY expected_name)
  FROM unnest(array[${policyNames}]::text[]) expected_name LEFT JOIN pg_policy p ON p.polrelid=to_regclass('storage.objects') AND p.polname=expected_name
 ),
 'providerSchemas',(SELECT coalesce(jsonb_agg(nspname::text order by nspname),'[]'::jsonb) FROM pg_namespace WHERE nspname IN (${schemas.map(q).join(',')})),
 'legacyCounts',jsonb_build_object(
  'providerProfiles',(select count(*) from public.provider_profiles),'providerLocations',(select count(*) from public.provider_locations),
  'serviceOfferings',(select count(*) from public.service_offerings),'appointmentSlots',(select count(*) from public.appointment_slots))
) AS snapshot;
ROLLBACK;`;
}

export function reviewProviderHostedPreflight(snapshot,{readSource=read,now=Date.now()}={}){
 const expected=predecessorExpectations(readSource);
 if(!exact(snapshot,['format','capturedAt','schemaHash','predecessor','functions','storageRls','storagePolicyCount','policies','providerSchemas','legacyCounts'])||
  snapshot.format!==1||!utc(snapshot.capturedAt)||typeof snapshot.schemaHash!=='string'||!(/^[a-f0-9]{32}$/).test(snapshot.schemaHash)||
  !Array.isArray(snapshot.functions)||snapshot.functions.length!==expected.functions.length||
  new Set(snapshot.functions.map(x=>x?.signature)).size!==expected.functions.length||
  !Array.isArray(snapshot.policies)||snapshot.policies.length!==expected.policies.length||
  new Set(snapshot.policies.map(x=>x?.name)).size!==expected.policies.length||
  !(bool(snapshot.storageRls)||snapshot.storageRls===null)||!Number.isSafeInteger(snapshot.storagePolicyCount)||snapshot.storagePolicyCount<0||
  !Array.isArray(snapshot.providerSchemas)||new Set(snapshot.providerSchemas).size!==snapshot.providerSchemas.length||
  snapshot.providerSchemas.some(s=>!schemas.includes(s))||!exact(snapshot.legacyCounts,counts)||
  counts.some(k=>!Number.isSafeInteger(snapshot.legacyCounts[k])||snapshot.legacyCounts[k]<0)||!Number.isFinite(now))throw Error('Invalid hosted predecessor snapshot.');
 const predecessor=reviewProviderRelease(snapshot.predecessor,{readSource});
 const findings=[...predecessor.findings];const mismatchedFunctions=[],mismatchedPolicies=[];
 const actualFunctions=new Map(snapshot.functions.map(x=>[x?.signature,x]));
 for(const e of expected.functions){
  const a=actualFunctions.get(e.signature);
  if(!exact(a,['signature','body','definer','emptySearchPath','execute'])||
   !(a.body===null&&a.definer===null&&a.emptySearchPath===null&&a.execute===null||
   sha(a.body)&&bool(a.definer)&&bool(a.emptySearchPath)&&exact(a.execute,roles)&&roles.every(r=>bool(a.execute[r]))))throw Error('Malformed function metadata.');
  if(a.body!==e.body||a.definer!==e.definer||!a.emptySearchPath||
   a.execute?.anon!==e.anon||a.execute?.authenticated!==e.auth||a.execute?.public!==false||
   e.service!==null&&a.execute?.service_role!==e.service)mismatchedFunctions.push(e.signature);
 }
 const actualPolicies=new Map(snapshot.policies.map(x=>[x?.name,x]));
 for(const e of expected.policies){
  const a=actualPolicies.get(e.name);
  if(!exact(a,['name','command','permissive','roles','usingSha','checkSha'])||
   !(a.command===null&&a.permissive===null&&a.roles===null&&a.usingSha===null&&a.checkSha===null||
   ['a','d','w','r','*'].includes(a.command)&&bool(a.permissive)&&Array.isArray(a.roles)&&a.roles.every(r=>typeof r==='string')&&sha(a.usingSha)&&sha(a.checkSha)))throw Error('Malformed storage policy metadata.');
  if(a.command!==e.command||a.permissive!==e.permissive||JSON.stringify(a.roles)!==JSON.stringify(e.roles)||a.usingSha!==e.usingSha||a.checkSha!==e.checkSha)mismatchedPolicies.push(e.name);
 }
 if(mismatchedFunctions.length)findings.push('predecessor_function_drift');
 if(mismatchedPolicies.length||snapshot.storageRls!==true||snapshot.storagePolicyCount<expected.policies.length)findings.push('storage_policy_drift');
 if(snapshot.providerSchemas.length)findings.push('unrecorded_provider_schema');
 if(counts.some(k=>snapshot.legacyCounts[k]!==0))findings.push('legacy_records_require_review');
 const timestamp=Date.parse(snapshot.capturedAt);
 if(timestamp>now||now-timestamp>3600000)findings.push('inspection_stale_or_future');
 return {format:1,reviewState:findings.length?'blocked':'preflight_matches_review_only',capturedAt:snapshot.capturedAt,targetProject:predecessor.targetProject,
  schemaHash:snapshot.schemaHash,ledger:predecessor.ledger,matchingSignatures:predecessor.matchingSignatures,requiredSignatures:predecessor.requiredSignatures,
  checkedFunctions:expected.functions.length,mismatchedFunctions,checkedPolicies:expected.policies.length,mismatchedPolicies,
  storageRls:snapshot.storageRls,storagePolicyCount:snapshot.storagePolicyCount,providerSchemas:snapshot.providerSchemas,legacyCounts:snapshot.legacyCounts,
  findings,proposedSteps:findings.length?[]:predecessor.proposedSteps,
  excluded:predecessor.excluded,remainingGates:predecessor.remainingGates,backupVerified:false,snapshotProvenanceVerified:false,hostedExecutionApproved:false,publicationApproved:false,deviceReady:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [mode,input,...rest]=process.argv.slice(2);
  if(mode==='--sql'&&!input)process.stdout.write(providerHostedPreflightSql()+'\n');
  else if(mode==='--review'&&input&&!rest.length){
   const stat=statSync(input);if(!stat.isFile()||stat.size>262144)throw Error('Invalid snapshot file.');
   const report=reviewProviderHostedPreflight(JSON.parse(readFileSync(input,'utf8')));
   process.stdout.write(JSON.stringify(report,null,2)+'\n');process.exitCode=report.findings.length?2:0;
  }else throw Error('Invalid command.');
 }catch{console.error('Provider hosted preflight: invalid source or snapshot. No execution authorized.');process.exitCode=1;}
}
