// Read-only metadata inspection. No database client, network, credentials, mutation,
// migration execution, publication or approval. Run SQL separately in identified Test.
import {readFileSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const proposal='supabase/test-project/development/';
const foundation='supabase/test-project/appointment-lifecycle.proposal.sql';
const auth=['authenticated'], both=['anon','authenticated'], worker=['service_role'];
const rpc=(signature,roles=auth,definer=false)=>({signature:'public.'+signature,roles,definer});
const stage=(id,path,sha256,dependencies,rpcs,restriction='review_required')=>({id,path,sha256,dependencies,rpcs,restriction});
export const stages=Object.freeze([
 stage('appointment-lifecycle',foundation,'d0c5e70582ba87d135fb6ddc25e5ccbb053d92ab9eb2f84eea5d83d8474e3f2f',[],[
  rpc('appointment_lifecycle_command(jsonb)',auth,true),rpc('appointment_lifecycle_dashboard(uuid)',auth,true),rpc('appointment_lifecycle_policy(uuid)',both,true),rpc('appointment_lifecycle_tick()',worker,true),rpc('book_my_appointment(uuid,text)',auth,true)]),
 stage('provider-setup',proposal+'provider-setup-v1.proposal.sql','be8ef69dbc3de162fc9a1849cf811140739a053b49e7d8d13e00ae19f770ebe5',[],[
  rpc('create_provider_setup_v1(uuid,text,text,text,text,text,text,text,double precision,double precision)')]),
 stage('provider-service-draft',proposal+'provider-service-draft-v1.proposal.sql','6ecddbe783ca67ed87db4d12dabf17cfda896421f52ae51f04d372c1d674389e',['provider-setup'],[
  rpc('create_provider_service_draft_v1(uuid,text,text,uuid,uuid[],bigint,integer,uuid,text)')]),
 stage('provider-service-edit',proposal+'provider-service-edit-v1.proposal.sql','41c90353cf76ef400d73d42a1a46a35e67949afc187579417ac19891b265c6e4',['provider-service-draft'],[
  rpc('read_provider_service_drafts_v1(uuid)'),rpc('edit_provider_service_draft_v1(uuid,uuid,text,text,text,uuid,uuid[],bigint,integer,uuid,text)')]),
 stage('provider-service-photos',proposal+'provider-service-photos-scoped-v2.proposal.sql','d0dc131f45636ef527d8423b17c479f3a807393bc89fde917156dc679242e3cf',['provider-service-edit'],[
  rpc('read_provider_service_photos_v1(uuid,uuid)'),rpc('reserve_provider_service_photo_v1(uuid,uuid,text,uuid,text)'),rpc('can_upload_provider_service_photo_v1(text)',auth,true)]),
 stage('provider-service-review',proposal+'provider-service-review-scoped-v2.proposal.sql','f52dad3d4304ef0069d9f0b941838e3f12105cb59222b8f180f8d4a9852d0f05',['provider-service-photos'],[
  rpc('read_provider_service_reviews_v1(uuid)'),rpc('change_provider_service_review_v1(uuid,uuid,text,text)')]),
 stage('provider-activation',proposal+'provider-activation-scoped-v2.proposal.sql','a9203e48d23815ed277ddfea11c1e03a30d457e6a1355b43484e8d0e51539b48',['provider-service-review'],[
  rpc('read_provider_activation_v1(uuid)'),rpc('request_provider_activation_v1(uuid,uuid,text,boolean)'),rpc('read_provider_activation_queue_v1()'),rpc('read_provider_activation_case_v1(uuid)'),rpc('decide_provider_activation_v1(uuid,text,text,text)'),rpc('attest_provider_activation_v1(uuid,text,text,text,text,timestamptz)',worker)]),
 stage('provider-availability',proposal+'provider-availability-scoped-v2.proposal.sql','ba1169988ea542e1a0d1fcef066d75addc28c45586c8e0e2f838b7dc937e735e',['appointment-lifecycle','provider-activation'],[
  rpc('appointment_provider_availability(uuid)'),rpc('appointment_provider_batch_probe(uuid,jsonb)'),rpc('appointment_provider_calendar(uuid,date,timestamptz,uuid,uuid)')]),
 stage('provider-setup-corrections',proposal+'provider-setup-corrections-v1.proposal.sql','eb05236bbd4ac1360ca9518ce41cf4904dc6f1476381c30ec5269968a83defd5',['provider-setup'],[
  rpc('read_provider_setup_correction_v1(uuid,uuid)'),rpc('edit_provider_setup_correction_v1(uuid,uuid,text,jsonb)')],'disposable_loopback_only'),
]);
const roles=['anon','authenticated','service_role','public'];
// Availability replaces these existing lifecycle wrappers with guarded invokers.
const availabilityReplaces=new Set(['public.appointment_lifecycle_command(jsonb)','public.appointment_lifecycle_policy(uuid)','public.book_my_appointment(uuid,text)']);
const expected=stages.flatMap(s=>s.rpcs);
export const signatureList=Object.freeze(expected.map(r=>r.signature));
const sha=v=>createHash('sha256').update(v).digest('hex');
export function verifyProviderSources(read=path=>readFileSync(new URL('../'+path,import.meta.url))){
 return stages.map(s=>{
  let state='missing';
  try{state=sha(read(s.path))===s.sha256?'exact_source_match':'source_changed';}catch{}
  return {id:s.id,path:s.path,sha256:s.sha256,state,restriction:s.restriction};
 });
}
export function providerPilotSql(){
 // The fixed signatures are source-controlled, not accepted from the shell or snapshot.
 return `WITH expected(signature) AS (VALUES
 ${signatureList.map(s=>" ('"+s+"')").join(',\n')}),
 resolved AS (
 SELECT signature, to_regprocedure(signature) AS fn FROM expected
 )
 SELECT jsonb_build_object('format',1,'functions',jsonb_agg(
 jsonb_build_object('signature',r.signature,'present',p.oid IS NOT NULL,
 'securityDefiner',p.prosecdef,'emptySearchPath',CASE WHEN p.oid IS NOT NULL THEN
 coalesce(p.proconfig,ARRAY[]::text[]) && ARRAY['search_path=""','search_path='] END,
 'execute',CASE WHEN p.oid IS NOT NULL THEN jsonb_build_object(
 'anon',has_function_privilege('anon',p.oid,'EXECUTE'),
 'authenticated',has_function_privilege('authenticated',p.oid,'EXECUTE'),
 'service_role',has_function_privilege('service_role',p.oid,'EXECUTE'),
 'public',EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')) END)
 ORDER BY r.signature)) AS snapshot FROM resolved r LEFT JOIN pg_proc p ON p.oid=r.fn;`;
}
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,keys)=>object(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const bool=v=>typeof v==='boolean';
function validRow(v){
 return exact(v,['signature','present','securityDefiner','emptySearchPath','execute'])&&signatureList.includes(v.signature)&&bool(v.present)&&
 (v.present?bool(v.securityDefiner)&&bool(v.emptySearchPath)&&exact(v.execute,roles)&&roles.every(r=>bool(v.execute[r])):v.securityDefiner===null&&v.emptySearchPath===null&&v.execute===null);
}
export function reviewProviderPilot(snapshot,{readSource}={}){
 if(!exact(snapshot,['format','functions'])||snapshot.format!==1||!Array.isArray(snapshot.functions)||snapshot.functions.length!==expected.length||
 !snapshot.functions.every(validRow)||new Set(snapshot.functions.map(r=>r.signature)).size!==expected.length)throw Error('Invalid or incomplete provider capability snapshot.');
 const source=verifyProviderSources(readSource),rows=new Map(snapshot.functions.map(r=>[r.signature,r]));
 const availabilityPresent=stages.find(s=>s.id==='provider-availability').rpcs.every(r=>rows.get(r.signature).present);
 const results=stages.map(s=>{
  const functions=s.rpcs.map(e=>{
   const row=rows.get(e.signature);
   const findings=[];
   if(!row.present)findings.push('missing_signature');
   else{
    const expectedDefiner=availabilityPresent&&availabilityReplaces.has(e.signature)?false:e.definer;
    if(row.securityDefiner!==expectedDefiner)findings.push('security_mode_mismatch');
    if(!row.emptySearchPath)findings.push('search_path_not_empty');
    if(roles.some(role=>row.execute[role]!==e.roles.includes(role)))findings.push('execute_grant_mismatch');
   }
   return {signature:e.signature,findings};
  });
  const present=functions.filter(f=>!f.findings.includes('missing_signature')).length;
  const state=present===0?'missing':present<functions.length?'partial':functions.some(f=>f.findings.length)?'permission_or_security_mismatch':'metadata_matches_review_required';
  const sourceState=source.find(x=>x.id===s.id).state;
  return {id:s.id,dependencies:s.dependencies,restriction:s.restriction,sourceState,state,functions};
 });
 for(const r of results)r.prerequisitesMissing=r.dependencies.filter(d=>results.find(x=>x.id===d).state!=='metadata_matches_review_required'||results.find(x=>x.id===d).sourceState!=='exact_source_match');
 return {format:1,source,stages:results,requiredSignatures:expected.length,matchingSignatures:results.flatMap(x=>x.functions).filter(f=>f.findings.length===0).length,
  snapshotProvenanceVerified:false,hostedExecutionApproved:false,publicationApproved:false,
  readiness:'review_only_not_activation'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [mode,input,...rest]=process.argv.slice(2);
  if(mode==='--sql'&&!input){process.stdout.write(providerPilotSql()+'\n');}
  else if(mode==='--review'&&input&&!rest.length){
   const stat=statSync(input);if(!stat.isFile()||stat.size>262144)throw Error('Invalid snapshot file.');
   const report=reviewProviderPilot(JSON.parse(readFileSync(input,'utf8')));
   process.stdout.write(JSON.stringify(report,null,2)+'\n');
   process.exitCode=report.stages.some(s=>s.state!=='metadata_matches_review_required'||s.sourceState!=='exact_source_match')?2:0;
  }else throw Error('Invalid command.');
 }catch{process.stderr.write('Provider pilot readiness: invalid input or unavailable source. No execution authorized.\n');process.exitCode=1;}
}
