// Explicit one-shot operator entry point. No implicit .env, credentials, job,
// approval, environment selection or network access on import.
import {pathToFileURL} from 'node:url';
import {assertTestSupabaseUrl} from '../src/lib/supabase/test-endpoints.js';
import {runTestSellerScreening} from '../src/lib/moderation/test-screening-provider.server.js';

const required=(env,name)=>{
  const value=env[name];
  if(typeof value!=='string'||!value||value!==value.trim())throw new Error('Required Test screening configuration is missing.');
  return value;
};
const envName=field=>'VETIT_TEST_SCREENING_'+field;
function serviceRoleKey(env,projectUrl){
  const key=required(env,'VETIT_TEST_SUPABASE_SERVICE_ROLE_KEY');
  if(key.length>4096||/\s/.test(key))throw new Error('Invalid Test service role configuration.');
  if(/^sb_secret_[A-Za-z0-9_-]{16,}$/.test(key))return key;
  // Legacy JWT claim check is a local misrouting guard only; Supabase verifies
  // the signature and authorisation. Opaque secret keys have no local project claim.
  try{
    const parts=key.split('.');
    const claim=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));
    if(parts.length===3&&parts.every(p=>/^[A-Za-z0-9_-]+$/.test(p))&&
      claim.role==='service_role'&&claim.ref===new URL(projectUrl).hostname.split('.')[0])return key;
  }catch{}
  throw new Error('Invalid Test service role configuration.');
}
export async function runApprovedTestScreening(env,{createClient,fetchImpl}={}){
  if(env?.VETIT_TEST_SCREENING_RUN_APPROVED!=='YES')throw new Error('Explicit Test screening run approval is required.');
  const projectUrl=required(env,'VETIT_TEST_SUPABASE_URL');
  assertTestSupabaseUrl(projectUrl);
  const key=serviceRoleKey(env,projectUrl);
  const field=name=>required(env,envName(name));
  const target={caseId:field('CASE_ID'),businessId:field('BUSINESS_ID'),policyId:field('POLICY_ID'),
    policyVersion:field('POLICY_VERSION'),revision:field('REVISION')};
  const check=name=>({path:field(name+'_PATH'),token:field(name+'_TOKEN')});
  const config={enabled:true,approvedOrigin:field('APPROVED_ORIGIN'),issuer:field('ISSUER'),
    checks:{content:check('CONTENT'),legal:check('LEGAL')}};
  const factory=createClient??(await import('@supabase/supabase-js')).createClient;
  const client=factory(projectUrl,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  return runTestSellerScreening({projectUrl,client,target,config,fetchImpl});
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try {
    if(process.argv.length!==2)throw new Error('No command-line arguments supported.');
    const result=await runApprovedTestScreening(process.env);
    // Redacted statuses only. A failed check is intentionally not a success.
    console.log(JSON.stringify(result));
    if(result.state!=='recorded'||result.checks.length!==2||result.checks.some(c=>c.status!=='passed'))process.exitCode=2;
  }catch{
    console.error('Test screening stopped. Inspect approved configuration and existing case status before retrying. No automatic approval was requested.');
    process.exitCode=1;
  }
}
