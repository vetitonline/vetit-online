// Local/build-system entry point only. Does not link a Vercel project,
// deploy, fetch credentials, change hosted configuration or set runtime flags.
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {cleanCheckoutRevision} from './test-build-revision.mjs';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {publicKeyReadiness} from '../src/lib/supabase/local-test-readiness.js';

export function testApiBuildEnvironment(env,revision){
 if(env.VETIT_NATIVE_TEST_API_ONLY!=='true'||env.PUBLIC_SUPABASE_URL!==TEST_SUPABASE_ORIGIN||
    !['public-format-project-unverified','test-anon-format-signature-unverified'].includes(publicKeyReadiness(env.PUBLIC_SUPABASE_PUBLISHABLE_KEY))||
    !/^[a-f0-9]{40}$/.test(revision)||
    env.VERCEL_GIT_COMMIT_SHA&&env.VERCEL_GIT_COMMIT_SHA!==revision)throw Error('Explicit isolated Test build and matching clean source revision required.');
 return{...env,VETIT_TEST_BUILD_REVISION:revision};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  if(process.argv.length!==2)throw Error('No build arguments accepted.');
  const revision=cleanCheckoutRevision();
  const env=testApiBuildEnvironment(process.env,revision);
  const root=fileURLToPath(new URL('../',import.meta.url));
  const require=createRequire(import.meta.url);
  const astro=join(require.resolve('astro/package.json'),'..','bin','astro.mjs');
  const result=spawnSync(process.execPath,[astro,'build'],{cwd:root,stdio:'inherit',env});
  if(result.error)throw Error('Build unavailable.');
  process.exitCode=result.status??1;
 }catch{console.error('Isolated Test API build not started. Verify the clean committed checkout and approved Test environment. No credentials disclosed.');process.exitCode=1;}
}
