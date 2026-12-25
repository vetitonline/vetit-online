import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as status from '../src/lib/api/test-runtime-status.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import {probeTestRuntime} from '../scripts/check-test-runtime.mjs';
import {cleanCheckoutRevision} from '../scripts/test-build-revision.mjs';
import {testApiBuildEnvironment} from '../scripts/build-native-test-api.mjs';

const revision='a'.repeat(40),old='b'.repeat(40),origin=status.NATIVE_TEST_API_ORIGIN;
const config={url:'https://apfyfmokcynqiaxqvvxx.supabase.co',publishableKey:'sb_publishable_synthetic_only_for_tests'};
const families=['dogs','cats','fish','cattle','rabbits'];
const animals=families.map(slug=>({id:slug,slug,label:slug}));
const taxonomy={animals,categories:[{id:'category',slug:'category',label:'Category',parentId:null,species:families}]};
const cat={apiVersion:1,state:'available',marketCode:'IN',products:[],taxonomy,pagination:{page:1,pageSize:1,total:0,pageCount:1,hasPrevious:false,hasNext:false,truncated:false}};
const window={...cat,apiVersion:2,window:{pageSize:1,hasPrevious:false,hasNext:false,previousCursor:null,nextCursor:null}};
const services={apiVersion:1,state:'available',services:[],categories:[{slug:'grooming',name:'Grooming',parentSlug:null,requiresProfessionalVerification:false,requiresLegalReview:false}],truncated:false};
const response=(body,code=200,rev=revision)=>Response.json(body,{status:code,headers:{[status.TEST_REVISION_HEADER]:rev}});
function middleware({enabled=true,baked=revision,provider=revision,selectedConfig=config}={}){
 const source=readFileSync(new URL('../src/middleware.ts',import.meta.url),'utf8').replaceAll('import.meta.env','buildEnv');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const deps={'astro:middleware':{defineMiddleware:fn=>fn},'./lib/auth/navigation.js':{isProtectedPath:()=>false},'./lib/api/native-test-boundary':{nativeTestApiRejection},'./lib/supabase/config':{getSupabasePublicConfig:()=>selectedConfig},'./lib/api/test-runtime-status.js':status};
 const exports={};
 new Function('require','exports','process','buildEnv',js)(name=>{assert.ok(deps[name],name);return deps[name];},exports,{env:{VETIT_NATIVE_TEST_API_ONLY:String(enabled),VERCEL_GIT_COMMIT_SHA:provider}},{VETIT_TEST_BUILD_REVISION:baked});
 return exports.onRequest;
}
function fixture(options={}){
 const calls=[];
 const run=middleware(options);
 const fetchImpl=async(url,init)=>{
  const target=new URL(url);calls.push(target.pathname);
  assert.equal(target.origin,origin);assert.equal(init.credentials,'omit');assert.equal(init.method,'GET');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.equal(init.headers.authorization,undefined);
  const request=new Request(url,{method:init.method,headers:init.headers});
  return run({request,url:target},async()=>{
   if(target.pathname==='/api/catalog')return response(cat);
   if(target.pathname==='/api/catalog/window')return response(window);
   if(target.pathname==='/api/services')return response(services);
   throw Error('Private/admin handler reached!');
  });
 };
 return{calls,fetchImpl};
}

test('exact Test metadata is nonsecret and denies non-Test configuration or conflicting revision',async()=>{
 assert.equal(status.resolveTestBuildRevision(revision,revision),revision);
 assert.equal(status.resolveTestBuildRevision(undefined,revision),revision);
 assert.equal(status.resolveTestBuildRevision(revision,old),null);
 assert.equal(status.resolveTestBuildRevision('bad',undefined),null);
 assert.equal(status.resolveTestBuildRevision(undefined,undefined),null);
 for(const selectedConfig of [null,{...config,url:'https://other.invalid'},{...config,publishableKey:'sb_secret_synthetic'}]){
  const r=status.testRuntimeStatus({enabled:true,config:selectedConfig,revision});
  assert.equal(r.status,503);assert.equal(r.body.revision,null);
  assert.equal(JSON.stringify(r).includes('synthetic'),false);
 }
 const r=await middleware()({request:new Request(origin+'/api/test-readiness'),url:new URL(origin+'/api/test-readiness')},()=>assert.fail());
 assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');
 assert.equal(r.headers.get(status.TEST_REVISION_HEADER),revision);
 assert.deepEqual(await r.json(),{apiVersion:1,environment:'isolated-test',state:'configured',revision});
 for(const [enabled,path,method] of [[false,'/api/test-readiness','GET'],[true,'/api/test-readiness?extra=1','GET'],[true,'/api/test-readiness','POST']]){
  const u=new URL(path,origin),res=await middleware({enabled})({request:new Request(u,{method}),url:u},()=>assert.fail());
  assert.equal(res.status,404);
 }
});

test('one read-only probe uses the actual middleware gates and shared client contracts',async()=>{
 const f=fixture();const report=await probeTestRuntime({expectedRevision:revision,fetchImpl:f.fetchImpl});
 assert.equal(report.runtimeVerified,true);assert.equal(report.physicalDeviceVerified,false);assert.equal(report.authenticatedRoleVerified,false);
 assert.deepEqual(f.calls,['/api/test-readiness','/api/catalog','/api/catalog/window','/api/services','/admin','/api/auth/otp','/api/moderation-session','/api/buyer/orders']);
 assert.equal(report.checks[1].fixtureAvailability,'empty_sample');assert.equal(report.checks[3].fixtureAvailability,'empty_sample');
 assert.equal(report.checks[1].animals,5);assert.equal(report.checks[7].status,401);
 assert.equal(JSON.stringify(report).includes('synthetic_only'),false);
});

test('missing, old, inconsistent or non-Test metadata stops all subsequent probes',async()=>{
 for(const options of [{enabled:false},{provider:old,baked:old},{provider:old},{selectedConfig:{...config,url:'https://not-test.invalid'}}]){
  const f=fixture(options),report=await probeTestRuntime({expectedRevision:revision,fetchImpl:f.fetchImpl});
  assert.equal(report.runtimeVerified,false);assert.equal(report.checks[0].state,'blocked');assert.deepEqual(f.calls,['/api/test-readiness']);
 }
 const r=await probeTestRuntime({expectedRevision:revision,fetchImpl:async()=>response({apiVersion:1,environment:'isolated-test',state:'configured',revision},200,old)});
 assert.equal(r.checks[0].reason,'deployment_revision_mismatch');
});
test('stale cached catalogue, missing species, incorrect boundary and malformed services cannot certify readiness',async()=>{
 const cases=[
  ['/api/catalog',()=>response(cat,200,old),'response_revision_mismatch'],
  ['/api/catalog/window',()=>response({...window,taxonomy:{...taxonomy,animals:animals.slice(0,4)}}),'launch_taxonomy_missing'],
  ['/api/buyer/orders',()=>response({private:'do not print'},200),'unexpected_boundary_status'],
  ['/api/services',()=>response({...services,services:[{}]}),'invalid_or_unavailable'],
 ];
 for(const [path,replacement,reason] of cases){
  const f=fixture();const report=await probeTestRuntime({expectedRevision:revision,fetchImpl:(url,init)=>new URL(url).pathname===path?replacement():f.fetchImpl(url,init)});
  assert.equal(report.runtimeVerified,false);assert.ok(report.checks.some(c=>c.state==='failed'&&c.reason===reason),JSON.stringify(report));assert.equal(JSON.stringify(report).includes('do not print'),false);
 }
});
test('metadata refuses redirects, HTML, oversize bodies and bounded hung fetch',async()=>{
 const failures=[
  [()=>new Response(null,{status:302,headers:{location:'https://vetit.online'}}),'redirect_or_wrong_origin'],
  [()=>new Response('<html>Sign in</html>',{headers:{'content-type':'text/html'}}),'non_json_response'],
  [()=>new Response('x'.repeat(550000),{headers:{'content-type':'application/json'}}),'response_too_large'],
  [()=>new Promise(()=>{}),'timeout'],
 ];
 for(const [reply,reason] of failures){
  const report=await probeTestRuntime({expectedRevision:revision,deadlineMs:25,fetchImpl:async()=>reply()});
  assert.equal(report.checks[0].reason,reason);assert.equal(report.checks.length,1);
 }
 await assert.rejects(()=>probeTestRuntime({expectedRevision:'short',fetchImpl:()=>assert.fail()}));
});
test('build label derives only from a clean exact git checkout',()=>{
 const run=(command,args,options)=>{assert.equal(command,'git');assert.equal(options.stdio[0],'ignore');return args[0]==='rev-parse'?revision+'\n':'';};
 assert.equal(cleanCheckoutRevision(run),revision);
 assert.throws(()=>cleanCheckoutRevision((_cmd,args)=>args[0]==='rev-parse'?revision:' M mobile/App.tsx'));
 assert.throws(()=>cleanCheckoutRevision(()=> 'invalid'));
});

test('prebuilt stamp rejects non-Test, wrong source and forbidden key before invoking any build',()=>{
 const env={VETIT_NATIVE_TEST_API_ONLY:'true',PUBLIC_SUPABASE_URL:config.url,PUBLIC_SUPABASE_PUBLISHABLE_KEY:config.publishableKey,VETIT_TEST_BUILD_REVISION:old};
 assert.equal(testApiBuildEnvironment(env,revision).VETIT_TEST_BUILD_REVISION,revision);
 assert.equal(env.VETIT_TEST_BUILD_REVISION,old);
 for(const candidate of [{...env,VETIT_NATIVE_TEST_API_ONLY:'false'},{...env,PUBLIC_SUPABASE_URL:'https://wrong.invalid'},{...env,PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_secret_do_not_use'},{...env,VERCEL_GIT_COMMIT_SHA:old}]){
  assert.throws(()=>testApiBuildEnvironment(candidate,revision));
 }
 assert.throws(()=>testApiBuildEnvironment(env,'not-a-sha'));
});
