// Private configuration values are never returned. Public Test metadata is
// deliberately restricted to a syntax-checked revision and fixed status.
import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {publicKeyReadiness} from '../supabase/local-test-readiness.js';

export const NATIVE_TEST_API_ORIGIN='https://vetit-native-test-api.vercel.app';
export const TEST_REVISION_HEADER='X-Vetit-Test-Revision';
export const isBuildRevision=value=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value);

export function resolveTestBuildRevision(providerRevision,bakedRevision){
  const revisions=[providerRevision,bakedRevision].filter(v=>v!==undefined&&v!==null&&v!=='');
  if(!revisions.length||revisions.some(v=>!isBuildRevision(v))||new Set(revisions).size!==1)return null;
  return revisions[0];
}
export function testRuntimeStatus({enabled,config,revision}={}){
  if(enabled!==true)return{status:404,body:{error:'Not found'}};
  const configured=config?.url===TEST_SUPABASE_ORIGIN&&
    ['public-format-project-unverified','test-anon-format-signature-unverified'].includes(publicKeyReadiness(config?.publishableKey));
  return {status:configured&&isBuildRevision(revision)?200:503,
    body:{apiVersion:1,environment:'isolated-test',state:!configured?'not_configured':!isBuildRevision(revision)?'revision_unavailable':'configured',
      revision:configured&&isBuildRevision(revision)?revision:null}};
}
export function runtimeStatusResponse(request,input){
  const url=new URL(request.url);
  if(request.method!=='GET'||url.search||url.pathname!=='/api/test-readiness')return Response.json({error:'Not found'},{status:404,headers:{'Cache-Control':'no-store'}});
  const status=testRuntimeStatus(input);
  return Response.json(status.body,{status:status.status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
