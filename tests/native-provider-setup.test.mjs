import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as contract from '../src/lib/seller/provider-setup.js';
import * as server from '../src/lib/seller/provider-setup.server.js';
import * as security from '../src/lib/api/request-security.js';
import * as jsonBody from '../src/lib/api/json-body.js';
import {requestProviderSetup} from '../src/lib/seller/provider-setup-client.js';
import {createNativeProviderSetup} from '../mobile/src/provider-setup.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),other=id(2),business=id(3),location=id(4),origin='https://test.example.invalid',token='synthetic.header.signature';
const details={businessId:business,providerType:'groomer',biography:'Gentle grooming',addressLine1:'Test street',locality:'Test area',city:'Pune',stateRegion:'Maharashtra',postalCode:'411001',latitude:18.52,longitude:73.85};
const owner={id:business,displayName:'Synthetic business',businessType:'company',verificationStatus:'pending'};
const ready={state:'can_create',business:owner,profile:null,locations:[]};
const profile={providerType:details.providerType,biography:details.biography,credentialStatus:'pending',publishedStatus:'draft'};
const loc={id:location,...Object.fromEntries(['addressLine1','locality','city','stateRegion','postalCode','latitude','longitude'].map(key=>[key,details[key]])),isActive:true,isPublic:false};
const existing={state:'existing',business:owner,profile,locations:[loc]};
const receipt={...existing,locationId:location,outcome:'created'};
const empty=state=>({state,business:null,profile:null,locations:[]});
function database({membership=true,ownerStatus='pending',profileExists=false,locationsExist=profileExists,moderationCase=null,badReceipt=false,errorCode=null,otherOwner=false}={}){
 let hasProfile=profileExists,hasLocation=locationsExist;const calls=[];
 const rows=table=>{
  if(table==='business_memberships')return membership?[{profile_id:otherOwner?other:actor,business_id:business,member_role:'owner',membership_status:'active'}]:[];
  if(table==='businesses')return[{id:business,display_name:owner.displayName,business_type:owner.businessType,verification_status:ownerStatus,is_active:true,archived_at:null,country_code:'IN'}];
  if(table==='provider_profiles')return hasProfile?[{business_id:business,provider_type:details.providerType,biography:details.biography,credential_verification_status:'pending',published_status:'draft',contact_phone:'DO_NOT_RETURN'}]:[];
  if(table==='provider_locations')return hasLocation?[{id:location,business_id:business,address_line1:details.addressLine1,locality:details.locality,city:details.city,state_region:details.stateRegion,postal_code:details.postalCode,latitude:details.latitude,longitude:details.longitude,is_public:false,is_active:true,country_code:'IN',timezone:'Asia/Kolkata',private:'DO_NOT_RETURN'}]:[];
  throw Error('Unexpected table');
 };
 return {calls,client:{from(table){const q={};for(const op of ['select','eq','order','limit'])q[op]=(...args)=>{calls.push({table,op,args});return q;};
  q.then=(resolve,reject)=>Promise.resolve({data:rows(table),count:rows(table).length,error:null}).then(resolve,reject);
  q.maybeSingle=async()=>({data:rows(table)[0]??null,error:null});return q;},
  async rpc(name,args){calls.push({name,args});if(name==='moderation_status')return{data:{case:moderationCase,events:[]}};if(name!=='create_provider_setup_v1')throw Error('Unexpected RPC');
   if(errorCode)return{error:{code:errorCode}};
   const outcome=hasProfile?'reused':'created';hasProfile=true;hasLocation=true;return{data:{apiVersion:1,businessId:business,locationId:badReceipt?other:location,outcome}};}
 }};
}
test('provider setup accepts India details only and denies forged verification, coordinates or business identity fields',()=>{
 assert.deepEqual(contract.normalizeProviderSetup({...details,city:' Pune ',latitude:'18.52',longitude:'73.85'}),details);
 assert.deepEqual(contract.normalizeProviderSetup({...details,latitude:'',longitude:''}),{...details,latitude:null,longitude:null});
 for(const value of [{...details,businessId:'invalid'},{...details,providerType:'admin'},{...details,publishedStatus:'published'},{...details,is_public:true},{...details,countryCode:'GB'},{...details,postalCode:'000000'},{...details,latitude:91},{...details,longitude:Infinity},{...details,latitude:'',longitude:'3'},{...details,city:'x'},{...details,biography:4},{...details,addressLine1:'bad\u0000'}])assert.throws(()=>contract.normalizeProviderSetup(value));
});
test('read requires exact owner, distinguishes missing business, pending review and existing private profile',async()=>{
 assert.deepEqual(await server.loadProviderSetup(database({membership:false}).client,actor),empty('needs_business'));
 assert.deepEqual(await server.loadProviderSetup(database().client,actor),ready);
 assert.deepEqual(await server.loadProviderSetup(database({profileExists:true}).client,actor),existing);
 for(const opts of [{ownerStatus:'verified'},{locationsExist:true},{moderationCase:{caseId:id(8),version:1,state:'pending',reasons:[],correction:''}}])
  assert.deepEqual(await server.loadProviderSetup(database(opts).client,actor),empty('review_required'));
 await assert.rejects(server.loadProviderSetup(database({otherOwner:true}).client,actor));
 assert.equal((await server.loadProviderSetup(database({moderationCase:{caseId:id(8),version:1,state:'corrections',reasons:[],correction:''}}).client,actor)).state,'can_create');
});
test('creation uses only the atomic private-profile RPC, exact business and complete post-write readback',async()=>{
 const f=database();assert.deepEqual(await server.createProviderSetup(f.client,actor,details),receipt);
 assert.equal((await server.createProviderSetup(f.client,actor,details)).outcome,'reused');
 assert.equal(f.calls.filter(x=>x.name==='create_provider_setup_v1').length,2);
 assert.deepEqual(f.calls.find(x=>x.name==='create_provider_setup_v1').args,{p_business:business,p_provider_type:'groomer',p_biography:'Gentle grooming',p_address_line1:'Test street',p_locality:'Test area',p_city:'Pune',p_state_region:'Maharashtra',p_postal_code:'411001',p_latitude:18.52,p_longitude:73.85});
 assert.doesNotMatch(JSON.stringify(receipt),/DO_NOT_RETURN|contact_phone/);
 for(const options of [{badReceipt:true},{errorCode:'PGRST202'},{errorCode:'42501'}]){const g=database(options);await assert.rejects(server.createProviderSetup(g.client,actor,details));assert.equal(g.calls.filter(x=>x.name==='create_provider_setup_v1').length,1);}
 for(const input of [{...details,businessId:other},{...details,city:'Mumbai'}])await assert.rejects(server.createProviderSetup(database().client,actor,input));
 assert.throws(()=>contract.projectProviderSetupReceipt({...receipt,locations:[{...loc,isPublic:true}]},details));
});
function routes(f,auth){
 const source=readFileSync(new URL('../src/pages/api/seller/provider-setup.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const mods={'../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>auth.value==='authenticated'?{state:auth.value,user:{id:actor},supabase:f.client}:{state:auth.value}},'../../../lib/api/request-security.js':security,'../../../lib/api/json-body.js':jsonBody,'../../../lib/seller/provider-setup.server.js':server};
 const exp={};new Function('require','exports',compiled)(n=>{assert.ok(n in mods,n);return mods[n];},exp);return exp;
}
const request=(method='GET',body,headers={},path='/api/seller/provider-setup')=>new Request(origin+path,{method,headers:{authorization:'Bearer '+token,...(method==='POST'?{'content-type':'application/json'}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
test('actual API and native gateway require verified bearer, exact actor, bounded JSON and same-origin writes',async()=>{
 const f=database(),auth={value:'unauthenticated'},r=routes(f,auth),ctx=request=>({request,cookies:{}});
 assert.equal((await r.GET(ctx(request()))).status,401);assert.equal((await r.POST(ctx(request('POST',details)))).status,401);auth.value='authenticated';
 for(const method of ['GET','POST']){
  assert.equal(nativeTestApiRejection(request(method)),undefined);
  assert.equal(nativeTestApiRejection(new Request(origin+'/api/seller/provider-setup',{method,headers:{cookie:'x=y'}}))?.status,401);
  assert.equal(nativeTestApiRejection(request(method,undefined,{},'/api/seller/provider-setup?user='+other))?.status,400);
  assert.equal((await r[method](ctx(request(method,method==='POST'?details:undefined,{'x-vetit-expected-user':other})))).status,401);
 }
 assert.equal((await r.POST(ctx(request('POST',details,{'sec-fetch-site':'cross-site'})))).status,403);
 assert.equal((await r.POST(ctx(request('POST',{...details,biography:'x'.repeat(17000)})))).status,413);
 assert.equal((await r.POST(ctx(request('POST',{...details,publishedStatus:'published'})))).status,400);
 assert.equal(f.calls.length,0);
 const read=await r.GET(ctx(request()));assert.equal(read.headers.get('cache-control'),'private, no-store');assert.deepEqual((await read.json()).data,ready);
 const write=await r.POST(ctx(request('POST',details)));assert.equal(write.status,200);assert.deepEqual((await write.json()).data,receipt);
});
function session(){
 let userId=actor;const listeners=new Set();return{snapshot:()=>userId?{userId}:null,getSession:async()=>({userId,accessToken:token}),subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);},change(v){userId=v;for(const fn of listeners)fn(v?{userId:v}:null);}};
}
test('native transport never sends cookies, redirects or tokens outside Test; actual API confirms the complete private profile',async()=>{
 const f=database(),r=routes(f,{value:'authenticated'}),calls=[];
 const fetchImpl=async(url,init)=>{calls.push(init);assert.equal(url,origin+'/api/seller/provider-setup');assert.equal(init.headers['x-vetit-expected-user'],actor);assert.equal(init.headers.authorization,'Bearer '+token);assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');const req=new Request(url,init);return nativeTestApiRejection(req)??r[req.method]({request:req,cookies:{}});};
 const opts={apiBaseUrl:origin,testApiOrigin:origin,accessToken:token,expectedUserId:actor,fetchImpl};
 assert.deepEqual(await requestProviderSetup(opts),ready);assert.deepEqual(await requestProviderSetup({...opts,details}),receipt);
 await assert.rejects(requestProviderSetup({...opts,expectedUserId:'invalid'}));await assert.rejects(requestProviderSetup({...opts,apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online'}));assert.equal(calls.length,2);
});
test('uncertain write only recovers by read and late responses cannot leak across accounts',async()=>{
 const s=session(),states=[];let writes=0,committed=false;
 const c=createNativeProviderSetup({session:s,apiBaseUrl:origin,testApiOrigin:origin,render:v=>states.push(v),request:async args=>{if(!args.details)return committed?existing:ready;writes++;committed=true;throw Error('lost receipt');}});
 await c.load();assert.equal(c.prepare({...details,businessId:other}),false);assert.equal(c.prepare(details),true);
 await Promise.all([c.confirm(),c.confirm()]);assert.equal(writes,1);assert.equal(states.at(-1).phase,'uncertain');
 await c.confirm();await c.load();assert.equal(writes,1);assert.deepEqual(states.at(-1).data,existing);c.dispose();
 let resolve;const d=createNativeProviderSetup({session:s,apiBaseUrl:origin,testApiOrigin:origin,render:v=>states.push(v),request:async args=>args.details?new Promise(r=>resolve=r):ready});
 await d.load();d.prepare(details);const pending=d.confirm();await drainNativeTasks();s.change(other);resolve(receipt);await pending;assert.equal(states.at(-1).data,null);d.dispose();
});
for(const os of ['ios','android'])test('actual '+os+' provider form reviews explicit details then confirms one private profile',async()=>{
 const s=session(),f=database(),r=routes(f,{value:'authenticated'});
 const fetchImpl=async(url,init)=>{const req=new Request(url,init);return nativeTestApiRejection(req)??r[req.method]({request:req,cookies:{}});};
 const ui=mountNativeComponent('NativeProviderSetup.tsx','NativeProviderSetup',{session:s,apiBaseUrl:origin,testApiOrigin:origin,language:'en',onSeller:()=>{}},{
 './provider-setup.js':{createNativeProviderSetup:opts=>createNativeProviderSetup({...opts,request:args=>requestProviderSetup({...args,fetchImpl})})},'../../src/lib/seller/provider-setup.js':contract},{Platform:{OS:os}});
 const settle=async()=>{for(let i=0;i<3;i++){await new Promise(r=>setImmediate(r));await drainNativeTasks();ui.render();}};
 try{
  await settle();ui.button('Grooming').props.onPress();ui.render();
  for(const [label,value] of [['Description (optional)',details.biography],['Business street address (optional)',details.addressLine1],['Area (optional)',details.locality],['City',details.city],['State or union territory',details.stateRegion],['Six-digit PIN code',details.postalCode],['Latitude (optional)',String(details.latitude)],['Longitude (optional)',String(details.longitude)]])ui.input(label,value);
  ui.button('Review provider setup').props.onPress();ui.render();assert.match(ui.text(),/Check provider details/);assert.equal(f.calls.filter(x=>x.name==='create_provider_setup_v1').length,0);
  const confirm=ui.button('Confirm private provider setup');confirm.props.onPress();confirm.props.onPress();await settle();
  assert.match(ui.text(),/Private provider profile and location confirmed/);assert.equal(f.calls.filter(x=>x.name==='create_provider_setup_v1').length,1);assert.deepEqual(ui.openedLinks,[]);
  ui.appState('background');assert.doesNotMatch(ui.text(),/Synthetic business/);
 }finally{ui.unmount();}
});
test('actual web setup reviews before saving; duplicate and uncertain writes remain locked until refresh',async()=>{
 const source=readFileSync(new URL('../src/pages/seller/provider.astro',import.meta.url),'utf8');
 assert.match(source,/Cache-Control','private, no-store/);assert.match(source,/authenticateApiRequest/);
 const compiled=ts.transpileModule(source.match(/<script>([\s\S]+?)<\/script>/)[1],{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 for(const success of [true,false]){
  const handlers={},elements={};for(const key of ['fields','review','summary','status','confirm','edit','refresh'])elements[key]={hidden:true,disabled:false,textContent:'',focus(){},addEventListener(event,fn){handlers[key+':'+event]=fn;}};
  const form={dataset:{business,actor},querySelector:key=>elements[key.slice(6,-1)],addEventListener(event,fn){handlers[event]=fn;}};
  const document={querySelector:()=>form};let writes=0;
  const fields=Object.entries(details).filter(([k])=>k!=='businessId').map(([k,v])=>[k,String(v)]);
  class MockFormData{*[Symbol.iterator](){yield* fields;}}
  const fetchImpl=async(url,options)=>{writes++;assert.equal(url,'/api/seller/provider-setup');assert.equal(options.headers['x-vetit-expected-user'],actor);assert.deepEqual(JSON.parse(options.body),details);return new Response(JSON.stringify({apiVersion:1,data:success?receipt:{...receipt,locations:[]}}));};
  new Function('require','exports','document','FormData','window','fetch',compiled)(()=>contract,{},document,MockFormData,{setTimeout,clearTimeout},fetchImpl);
  handlers.submit({preventDefault(){}});assert.equal(writes,0);assert.equal(elements.review.hidden,false);assert.match(elements.summary.textContent,/Pune/);
  await Promise.all([handlers['confirm:click'](),handlers['confirm:click']()]);assert.equal(writes,1);
  assert.match(elements.status.textContent,success?/Private provider profile and location confirmed/:/Refresh the profile before attempting/);
  assert.equal(elements.refresh.hidden,false);assert.equal(elements.fields.disabled,true);await handlers['confirm:click']();assert.equal(writes,1);
 }
});
