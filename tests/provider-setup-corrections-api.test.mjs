import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as contract from '../src/lib/seller/provider-setup-corrections.js';
import * as server from '../src/lib/seller/provider-setup-corrections.server.js';
import {requestProviderSetupCorrection} from '../src/lib/seller/provider-setup-corrections-client.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),other=id(2),businessId=id(3),locationId=id(4);
const target={businessId,locationId},revision='a'.repeat(64),next='b'.repeat(64),origin='https://test.invalid',path='/api/seller/provider-setup-correction',token='synthetic.header.signature';
const query='?'+new URLSearchParams(target);
const details={providerType:'groomer',biography:'Private synthetic profile',addressLine1:'',locality:'',city:'Pune',stateRegion:'Maharashtra',postalCode:'411001',latitude:null,longitude:null};
const command={...target,expectedRevision:revision,details};
const preview={apiVersion:1,scope:'private_setup_only',...target,revision,details,outcome:'preview'};
const saved={...preview,revision:next,outcome:'updated'};
const request=(method='GET',suffix=method==='GET'?query:'',body=command,headers={})=>new Request(origin+path+suffix,{method,headers:{'x-vetit-expected-user':actor,authorization:'Bearer '+token,...(method==='PATCH'?{'content-type':'application/json'}:{}),...headers},...(method==='PATCH'?{body:JSON.stringify(body)}:{})});
function harness({enabled=true,changeActor=false,readError=false,writeError=null,who=actor}={}){
 let verifies=0,reads=0,writes=0;
 const opts={enabled,authenticate:async()=>({state:'authenticated',user:{id:changeActor&&++verifies>1?other:who}}),invoke:async(auth,name,args)=>{
  assert.equal(auth.user.id,actor);
  if(name==='edit_provider_setup_correction_v1'){writes++;assert.deepEqual(args,{p_business:businessId,p_location:locationId,p_expected:revision,p_details:details});return writeError?{data:null,error:{code:writeError}}:{data:saved,error:null};}
  assert.equal(name,'read_provider_setup_correction_v1');assert.deepEqual(args,{p_business:businessId,p_location:locationId});reads++;return readError?{data:null,error:{code:'42501'}}:{data:writes?{...saved,outcome:'preview'}:preview,error:null};
 }};
 return {opts,handle:r=>server.handleProviderSetupCorrection(r,opts),counts:()=>({reads,writes})};
}
test('default-off, exact method/query, authentication, actor, origin and bounded payload before RPC',async()=>{
 const disabled=harness({enabled:false});assert.equal((await disabled.handle(request())).status,404);assert.deepEqual(disabled.counts(),{reads:0,writes:0});
 const h=harness();
 for(const [r,code] of [[request('GET','?businessId='+businessId),400],[request('GET',query+'&locationId='+locationId),400],[request('POST',''),405],[request('PATCH','?anything=1'),400],[request('PATCH','',{...command,activate:true}),400],[request('PATCH','',{...command,details:{...details,biography:'a'.repeat(9000)}}),413],[request('PATCH','',command,{'sec-fetch-site':'cross-site'}),403],[request('PATCH','',command,{authorization:'',origin:'https://foreign.invalid'}),403],[request('PATCH','',command,{'content-type':'text/plain'}),415],[request('GET',query,command,{'x-vetit-expected-user':other}),401],[request('GET',query,command,{'x-vetit-expected-user':''}),401]])assert.equal((await h.handle(r)).status,code);
 assert.deepEqual(h.counts(),{reads:0,writes:0});
 const r=await h.handle(request());assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.deepEqual(await r.json(),{apiVersion:1,state:'available',item:preview});
 assert.deepEqual(h.counts(),{reads:1,writes:0});
});
test('one write, separately authenticated exact readback; conflict and uncertain outcome do not retry',async()=>{
 const h=harness();const r=await h.handle(request('PATCH'));assert.equal(r.status,200);assert.deepEqual((await r.json()).item,saved);assert.deepEqual(h.counts(),{reads:1,writes:1});
 for(const opts of [{changeActor:true},{readError:true}]){
  const f=harness(opts);const r=await f.handle(request('PATCH'));assert.equal(r.status,503);assert.equal((await r.json()).state,'confirmation_required');assert.equal(f.counts().writes,1);assert.equal(f.counts().reads,opts.readError?1:0);
 }
 const stale=harness({writeError:'40001'});assert.equal((await stale.handle(request('PATCH'))).status,409);assert.deepEqual(stale.counts(),{reads:0,writes:1});
});
test('browser and native client use safe transport, exact envelope and no automatic write retry',async()=>{
 const h=harness();
 const browser=async(url,init)=>{assert.ok(url.startsWith(path));assert.equal(init.credentials,'same-origin');assert.equal(init.headers.authorization,undefined);assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');return h.handle(new Request(origin+url,{...init,headers:{...init.headers,origin}}));};
 const native=async(url,init)=>{assert.ok(url.startsWith(origin+path));assert.equal(init.credentials,'omit');assert.equal(init.headers.authorization,'Bearer '+token);return h.handle(new Request(url,init));};
 assert.deepEqual(await requestProviderSetupCorrection({target,expectedUserId:actor,fetchImpl:browser}),preview);
 assert.deepEqual(await requestProviderSetupCorrection({command,expectedUserId:actor,apiBaseUrl:origin,testApiOrigin:origin,accessToken:token,fetchImpl:native}),saved);
 assert.deepEqual(h.counts(),{reads:2,writes:1});
 await assert.rejects(requestProviderSetupCorrection({target,expectedUserId:actor,apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online',accessToken:token,fetchImpl:native}));
 let sends=0;await assert.rejects(requestProviderSetupCorrection({command,expectedUserId:actor,fetchImpl:async()=>{sends++;throw Error('connection lost');}}),e=>e.state==='confirmation_required');assert.equal(sends,1);
 await assert.rejects(requestProviderSetupCorrection({command,expectedUserId:actor,fetchImpl:async()=>Response.json({apiVersion:1,state:'available',item:{...saved,details:{...details,city:'Mumbai'}}})}),e=>e.state==='confirmation_required');
});
test('actual route and exact native gateway use the protected correction contract',async()=>{
 const source=readFileSync(new URL('../src/pages/api/seller/provider-setup-correction.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(source.replaceAll('import.meta.env','env'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const h=harness(),auth={state:'authenticated',user:{id:actor},supabase:{rpc:(name,args)=>h.opts.invoke({user:{id:actor}},name,args)}};
 const modules={'../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>auth},'../../../lib/seller/provider-setup-corrections.js':contract,'../../../lib/seller/provider-setup-corrections.server.js':server};
 const exp={};new Function('require','exports','env',compiled)(n=>modules[n],exp,{PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_PROVIDER_SETUP_CORRECTIONS:'true'});
 assert.equal(exp.POST,undefined);assert.equal((await exp.GET({request:request(),cookies:{}})).status,200);
 assert.equal((await exp.PATCH({request:request('PATCH'),cookies:{}})).status,200);
 assert.equal(nativeTestApiRejection(request()),undefined);assert.equal(nativeTestApiRejection(request('PATCH')),undefined);
 assert.equal(nativeTestApiRejection(request('GET',query+'&x=1')).status,400);
 assert.equal(nativeTestApiRejection(request('PATCH','?x=1')).status,400);
 assert.equal(nativeTestApiRejection(request('GET',query,command,{authorization:''})).status,401);
 assert.equal(nativeTestApiRejection(request('POST','')).status,404);
});
test('actual web correction form has no no-script submission, explicit preview, one confirmed write and uncertain lock',async()=>{
 const source=readFileSync(new URL('../src/pages/seller/provider-correction.astro',import.meta.url),'utf8');
 assert.match(source,/<fieldset data-fields disabled>/);assert.match(source,/data-revision=\{snapshot.revision\}/);assert.doesNotMatch(source,/set:html|name="publishedStatus"/);
 const compiled=ts.transpileModule(source.match(/<script>([\s\S]+?)<\/script>/)[1],{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const setup=await import('../src/lib/seller/provider-setup.js');
 for(const success of [true,false]){
  let writes=0;
  const handlers={},windowHandlers={},elements={};
  for(const key of ['fields','review','summary','status','confirm','edit','refresh'])elements[key]={hidden:true,disabled:true,textContent:'',focus(){},addEventListener(name,fn){handlers[key+':'+name]=fn;}};
  const form={dataset:{actor,business:businessId,location:locationId,revision},querySelector:s=>elements[s.slice(6,-1)],addEventListener(name,fn){handlers[name]=fn;}};
  const window={setTimeout,clearTimeout,addEventListener:(name,fn)=>windowHandlers[name]=fn,removeEventListener:(name,fn)=>{if(windowHandlers[name]===fn)delete windowHandlers[name];}};
  class FormData{*[Symbol.iterator](){yield* Object.entries({...details,latitude:'',longitude:''});}}
  const modules={'../../lib/seller/provider-setup.js':setup,'../../lib/seller/provider-setup-corrections.js':contract,'../../lib/seller/provider-setup-corrections-client.js':{requestProviderSetupCorrection:async opts=>{writes++;assert.equal(opts.expectedUserId,actor);assert.deepEqual(opts.command,command);if(!success)throw Error('unconfirmed');return saved;}}};
  new Function('require','exports','document','FormData','window',compiled)(n=>modules[n],{},{querySelector:()=>form},FormData,window);
  assert.equal(elements.fields.disabled,false);handlers.input();assert.ok(windowHandlers.beforeunload);
  let prevented=false;handlers.submit({preventDefault(){prevented=true;}});assert.equal(prevented,true);assert.equal(writes,0);assert.match(elements.summary.textContent,/Pune/);
  await Promise.all([handlers['confirm:click'](),handlers['confirm:click']()]);assert.equal(writes,1);assert.equal(elements.refresh.hidden,false);assert.equal(elements.fields.disabled,true);
  assert.match(elements.status.textContent,success?/Private corrections confirmed/:/Correction not confirmed/);
  assert.equal(Boolean(windowHandlers.beforeunload),!success);await handlers['confirm:click']();assert.equal(writes,1);
 }
});
