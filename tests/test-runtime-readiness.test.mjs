import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as status from '../src/lib/api/test-runtime-status.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import * as formDocumentSecurity from '../src/lib/api/form-document-security.js';
import {probeTestRuntime,testRuntimeExitCode,parseTestRuntimeArgs} from '../scripts/check-test-runtime.mjs';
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
 const deps={'astro:middleware':{defineMiddleware:fn=>fn},'./lib/auth/navigation.js':{isProtectedPath:()=>false},'./lib/api/form-document-security.js':formDocumentSecurity,'./lib/api/native-test-boundary':{nativeTestApiRejection},'./lib/supabase/config':{getSupabasePublicConfig:()=>selectedConfig},'./lib/api/test-runtime-status.js':status};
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
   if(target.pathname==='/api/catalog')return response(options.pageProduct?{...cat,products:[options.pageProduct],pagination:{...cat.pagination,total:1}}:cat);
   if(target.pathname==='/api/catalog/window')return response(options.windowProduct?{...window,products:[options.windowProduct]}:window);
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

test('public runtime success does not schedule device acceptance when sample data is missing',async()=>{
 const product={id:'synthetic-product',slug:'synthetic-product',title:'Synthetic bowl',description:'Fixture',
  category:'Category',categorySlug:'category',categoryId:'category',sellerName:'Synthetic seller',species:['dogs'],
  priceMinor:49900,priceIsFrom:false,currencyCode:'INR',imageUrl:null,imageAlt:null};
 const service={id:'10000000-0000-4000-8000-000000000001',businessId:'synthetic-business',title:'Synthetic grooming',description:'Fixture',
  categorySlug:'grooming',categoryName:'Grooming',mode:null,city:'Pune',locality:null,pricePaise:50000,currencyCode:'INR',durationMinutes:30,
  appointmentRequired:true,providerName:'Fixture provider',providerSlug:null,distanceKm:null};
 for(const [productPage,productWindow,servicePage] of [[false,false,false],[true,false,true],[true,true,false],[true,true,true]]){
  const f=fixture();
  const fetchImpl=(url,init)=>{
   const path=new URL(url).pathname;
   if(path==='/api/catalog'&&productPage)return response({...cat,products:[product],pagination:{...cat.pagination,total:1}});
   if(path==='/api/catalog/window'&&productWindow)return response({...window,products:[product]});
   if(path==='/api/services'&&servicePage)return response({...services,services:[service]});
   return f.fetchImpl(url,init);
  };
  const r=await probeTestRuntime({expectedRevision:revision,fetchImpl});
  const ready=productPage&&productWindow&&servicePage;
  assert.equal(r.runtimeVerified,true,JSON.stringify(r));assert.equal(r.populatedSamplesVerified,ready);assert.equal(r.scope,'full');assert.equal(r.serviceScopeIncluded,true);assert.equal(r.selectedRuntimeVerified,true);assert.equal(r.selectedSamplesVerified,ready);
  assert.equal(r.nextAction,ready?'verify_exact_fixtures_auth_and_matching_builds':'prepare_approved_test_fixtures');
  assert.equal(testRuntimeExitCode(r),ready?0:3);
  assert.deepEqual(r.publicSamples,{catalogue:productPage?'sample_present':'empty_sample',catalogueWindow:productWindow?'sample_present':'empty_sample',services:servicePage?'sample_present':'empty_sample'});
  for(const key of ['exactFixturesVerified','protectedBrowserVerified','nativeBundleVerified','physicalDeviceVerified','authenticatedRoleVerified'])assert.equal(r[key],false);
  assert.doesNotMatch(JSON.stringify(r),/Synthetic bowl|Synthetic grooming|synthetic-business/);
 }
 const blocked=fixture({enabled:false}),r=await probeTestRuntime({expectedRevision:revision,fetchImpl:blocked.fetchImpl});
 assert.equal(testRuntimeExitCode(r),2);assert.equal(r.nextAction,'resolve_runtime_blockers');assert.equal(r.populatedSamplesVerified,false);
 assert.deepEqual(r.publicSamples,{catalogue:'not_verified',catalogueWindow:'not_verified',services:'not_verified'});assert.equal(blocked.calls.length,1);
});

test('the explicitly selected product-only runtime checks both catalogues and all four private boundaries without any service query',async()=>{
 const product={id:'synthetic-product',slug:'synthetic-product',title:'Synthetic bowl',description:'Fixture',
  category:'Category',categorySlug:'category',categoryId:'category',sellerName:'Synthetic seller',species:['dogs'],
  priceMinor:49900,priceIsFrom:false,currencyCode:'INR',imageUrl:null,imageAlt:null};
 const scope='initial-products';
 for(const [page,window] of [[true,true],[false,true],[true,false],[false,false]]){
  const f=fixture({pageProduct:page?product:null,windowProduct:window?product:null});
  const r=await probeTestRuntime({expectedRevision:revision,fetchImpl:f.fetchImpl,scope});
  assert.deepEqual(f.calls,['/api/test-readiness','/api/catalog','/api/catalog/window','/admin','/api/auth/otp','/api/moderation-session','/api/buyer/orders']);
  assert.equal(r.scope,scope);assert.equal(r.serviceScopeIncluded,false);assert.equal(r.selectedRuntimeVerified,true);
  assert.equal(r.selectedSamplesVerified,page&&window);assert.equal(testRuntimeExitCode(r),page&&window?0:3);
  assert.equal(r.nextAction,page&&window?'verify_exact_product_fixtures_auth_and_matching_builds':'prepare_approved_product_fixtures');
  assert.equal(r.publicSamples.services,'not_verified');
  for(const key of ['runtimeVerified','populatedSamplesVerified','exactFixturesVerified','protectedBrowserVerified','nativeBundleVerified','physicalDeviceVerified','authenticatedRoleVerified'])assert.equal(r[key],false,key);
  assert.doesNotMatch(JSON.stringify(r),/Synthetic bowl|Synthetic seller|synthetic-product/);
 }
});

test('product-only mode still blocks old metadata, stale catalogue and unauthorized boundary responses',async()=>{
 const scope='initial-products';
 const stale=fixture({baked:old,provider:old});
 let r=await probeTestRuntime({expectedRevision:revision,fetchImpl:stale.fetchImpl,scope});
 assert.deepEqual(stale.calls,['/api/test-readiness']);assert.equal(r.selectedRuntimeVerified,false);assert.equal(testRuntimeExitCode(r),2);
 const f=fixture();
 r=await probeTestRuntime({expectedRevision:revision,scope,fetchImpl:(url,init)=>new URL(url).pathname==='/api/buyer/orders'?response({private:'no disclosure'},200):f.fetchImpl(url,init)});
 assert.equal(r.selectedRuntimeVerified,false);assert.equal(r.selectedSamplesVerified,false);assert.equal(testRuntimeExitCode(r),2);
 assert.ok(r.checks.some(x=>x.name==='orders_boundary'&&x.reason==='unexpected_boundary_status'));
 assert.doesNotMatch(JSON.stringify(r),/no disclosure/);
 const g=fixture();
 r=await probeTestRuntime({expectedRevision:revision,scope,fetchImpl:(url,init)=>new URL(url).pathname==='/api/catalog/window'?response(window,200,old):g.fetchImpl(url,init)});
 assert.equal(r.selectedRuntimeVerified,false);assert.equal(testRuntimeExitCode(r),2);
 assert.ok(r.checks.some(x=>x.name==='catalogue_window'&&x.reason==='response_revision_mismatch'));
});

test('scope is explicit, default remains full, malformed or broadened arguments stop before network',async()=>{
 assert.equal(parseTestRuntimeArgs([]),'full');
 assert.equal(parseTestRuntimeArgs(['--scope=initial-products']),'initial-products');
 for(const args of [['initial-products'],['--scope=full'],['--scope=expanded'],['--scope=initial-products','--scope=initial-products'],['--scope=initial-products','--host=https://vetit.online']])assert.throws(()=>parseTestRuntimeArgs(args));
 await assert.rejects(()=>probeTestRuntime({expectedRevision:revision,scope:'whatever',fetchImpl:()=>assert.fail()}));
 assert.equal(testRuntimeExitCode({scope:'initial-products',serviceScopeIncluded:true,selectedRuntimeVerified:true,selectedSamplesVerified:true}),2);
 assert.equal(testRuntimeExitCode({scope:'unknown',runtimeVerified:true,populatedSamplesVerified:true}),2);
});
