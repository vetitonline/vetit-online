import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as schema from '../src/lib/seller/onboarding.js';
import * as verificationCopy from '../src/lib/seller/verification-copy.js';
import * as server from '../src/lib/seller/onboarding.server.js';
import {requestSellerOnboarding} from '../src/lib/seller/onboarding-client.js';
import {createNativeSellerOnboarding} from '../mobile/src/seller-onboarding.js';
import * as authToken from '../src/lib/supabase/auth-token.js';
import * as security from '../src/lib/api/request-security.js';
import * as jsonBody from '../src/lib/api/json-body.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),other=id(2),business=id(3),origin='https://test.example.invalid',token='synthetic.header.signature';
const fields={display_name:'  Synthetic Farm  ',legal_name:'Synthetic Legal Name',business_type:'farm',public_email:'SALES@example.invalid',public_phone:'+91 98765 43210',website_url:'https://example.invalid'};
const safeFields={...fields,display_name:'Synthetic Farm',public_email:'sales@example.invalid'};
const ready={state:'can_create',business:null};
const existing={state:'existing',business:{id:business,displayName:'Synthetic Farm',businessType:'farm',verificationStatus:'pending',verificationContactPresent:true}};
const receipt={...existing,outcome:'created'};
const member={profile_id:actor,business_id:business,member_role:'owner',membership_status:'active'};
const businessRow={id:business,display_name:'Synthetic Farm',business_type:'farm',verification_status:'pending',country_code:'IN',is_active:true,archived_at:null,legal_name:'DO_NOT_RETURN',public_email:'sales@example.invalid',public_phone:null};
function database({members=[],row=businessRow,rpcError=null,receiptOverride=null,afterCreate=true,countOverride,beforeUpdate,updateError,updateReceipt}={}){
 let ownership=[...members],record=row?{...row}:null;const log=[];
 const client={from(table){
  const q={},filters=[];let patch;
  for(const op of ['select','eq','is','limit'])q[op]=(...args)=>{log.push([table,op,...args]);if(op==='eq'||op==='is')filters.push(args);return q;};
  q.update=value=>{log.push([table,'update',value]);patch=value;return q;};
  q.then=(resolve,reject)=>Promise.resolve({data:ownership.slice(0,2),count:countOverride??ownership.length,error:null}).then(resolve,reject);
  q.maybeSingle=async()=>{
   if(!patch)return {data:record,error:null};
   if(beforeUpdate)beforeUpdate(record);
   if(updateError)return {data:null,error:updateError};
   if(!record||filters.some(([key,value])=>record[key]!==value))return {data:null,error:null};
   record={...record,...patch};
   return {data:updateReceipt??{id:record.id,public_email:record.public_email,public_phone:record.public_phone},error:null};
  };
  return q;
 },async rpc(name,args){
   log.push(['rpc',name,args]);if(rpcError)return{data:null,error:rpcError};
   const outcome=ownership.length?'reused':'created';
   if(afterCreate&&!ownership.length)ownership=[member];
   return{data:receiptOverride??{apiVersion:2,businessId:business,outcome},error:null};
 }};
 return{client,log};
}
test('business input uses shared validation and rejects identity, verification, duplicate or unsafe fields',()=>{
 assert.deepEqual(schema.normalizeSellerOnboardingDetails(fields),safeFields);
 for(const input of [{...fields,business_id:business},{...fields,userId:other},{...fields,verification_status:'verified'},{...fields,website_url:'https://user:pw@example.invalid'},{...fields,public_email:'x'},{...fields,public_phone:'1'},{...fields,business_type:'clinic'},{...fields,display_name:'\u0000 bad'},{...fields,legal_name:4},{}]){
  assert.throws(()=>schema.normalizeSellerOnboardingDetails(input),schema.SellerOnboardingError);
 }
 assert.deepEqual(schema.normalizeSellerOnboardingDetails({display_name:'தமிழ் பண்ணை',business_type:'farm'}),{display_name:'தமிழ் பண்ணை',business_type:'farm',legal_name:'',public_email:'',public_phone:'',website_url:''});
});
test('ownership state is actor-bound and restricted or multiple owners cannot create replacements',async()=>{
 assert.deepEqual(await server.loadSellerOnboarding(database().client,actor),ready);
 const f=database({members:[member]});assert.deepEqual(await server.loadSellerOnboarding(f.client,actor,{includeVerificationContact:true}),existing);
 assert.ok(f.log.some(row=>row[0]==='business_memberships'&&row[1]==='eq'&&row[2]==='profile_id'&&row[3]===actor));
 assert.ok(!f.log.some(row=>row[0]==='business_memberships'&&row[1]==='eq'&&row[2]==='membership_status'));
 for(const options of [{members:[{...member,membership_status:'removed'}]},{members:[member,{...member,business_id:id(4)}]},{members:[member],row:{...businessRow,is_active:false}},{members:[member],row:{...businessRow,verification_status:'suspended'}},{members:[member],row:{...businessRow,archived_at:'2026-12-23'}},{members:[member],row:{...businessRow,country_code:'GB'}}]){
  assert.deepEqual(await server.loadSellerOnboarding(database(options).client,actor),{state:'review_required',business:null});
 }
 await assert.rejects(server.loadSellerOnboarding(database({members:[{...member,profile_id:other}]}).client,actor));
 await assert.rejects(server.loadSellerOnboarding(database({countOverride:1}).client,actor));
});
test('owner-scoped contact presence is a boolean only; email or phone satisfies presence, not verification',async()=>{
 for(const [email,phone,expected] of [[null,null,false],['   ','',false],['seller@example.invalid',null,true],[null,'+91 1234567890',true]]){
  const f=database({members:[member],row:{...businessRow,public_email:email,public_phone:phone}});
  const result=await server.loadSellerOnboarding(f.client,actor,{includeVerificationContact:true});
  assert.equal(result.business.verificationContactPresent,expected);
  assert.equal(result.business.verificationStatus,'pending');
  assert.doesNotMatch(JSON.stringify(result),/example\\.invalid|1234567890|public_email|public_phone/);
  assert.ok(f.log.some(r=>r[0]==='businesses'&&r[1]==='select'&&r[2].includes('public_email,public_phone')));
 }
 const old={...existing,business:{...existing.business}};
 delete old.business.verificationContactPresent;
 assert.deepEqual(schema.projectSellerOnboardingStatus(old),old,'older API must not fabricate missing contact');
 const providerOwner=database({members:[member],row:{...businessRow,public_email:undefined,public_phone:undefined}});
 assert.deepEqual(await server.loadSellerOnboarding(providerOwner.client,actor),old,'provider owner scope keeps the existing projection');
 assert.ok(!providerOwner.log.some(r=>r[0]==='businesses'&&r[1]==='select'&&r[2].includes('public_email')));
 await assert.rejects(server.loadSellerOnboarding(providerOwner.client,actor,{includeVerificationContact:true}),'contact-specific read refuses missing columns');
 assert.throws(()=>schema.projectSellerOnboardingStatus({...existing,business:{...existing.business,verificationContactPresent:'false'}}));
 assert.equal(schema.sellerVerificationContactPresent({website_url:'https://example.invalid'}),false);
 assert.equal(schema.sellerVerificationContactPresent({public_phone:'   '}),false);
});
test('new and reused receipts require v2 transaction plus verified owner readback; no fallback or private fields',async()=>{
 const f=database();
 assert.deepEqual(await server.createSellerOnboarding(f.client,actor,fields),receipt);
 const again=await server.createSellerOnboarding(f.client,actor,fields);
 assert.equal(again.outcome,'reused');assert.equal(again.business.id,business);
 assert.deepEqual(f.log.filter(x=>x[0]==='rpc').map(x=>x[1]),['onboard_seller_business_v2','onboard_seller_business_v2']);
 assert.deepEqual(f.log.find(x=>x[0]==='rpc')[2],{p_display_name:safeFields.display_name,p_legal_name:safeFields.legal_name,p_business_type:'farm',p_public_email:safeFields.public_email,p_public_phone:safeFields.public_phone,p_website_url:safeFields.website_url});
 assert.doesNotMatch(JSON.stringify(again),/DO_NOT_RETURN|legal_name|public_phone|sales@example/);
 for(const options of [{afterCreate:false},{receiptOverride:{apiVersion:2,businessId:id(9),outcome:'created'}},{receiptOverride:{apiVersion:1,businessId:business,outcome:'created'}},{rpcError:{code:'PGRST202'}},{rpcError:{code:'42501'}},{rpcError:{code:'21000'}}]){
  const broken=database(options);await assert.rejects(server.createSellerOnboarding(broken.client,actor,fields));
  assert.equal(broken.log.filter(x=>x[0]==='rpc').length,1);
  assert.ok(broken.log.filter(x=>x[0]==='rpc').every(x=>x[1]==='onboard_seller_business_v2'));
 }
});
function api(auth,client){
 const code=ts.transpileModule(readFileSync(new URL('../src/pages/api/seller/onboarding.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
 assert.deepEqual(code.diagnostics?.filter(d=>d.category===ts.DiagnosticCategory.Error)??[],[]);
 const deps={'../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>auth.value==='authenticated'?{state:auth.value,user:{id:actor},supabase:client}:{state:auth.value}},
  '../../../lib/supabase/auth-token.js':authToken,'../../../lib/api/request-security.js':security,'../../../lib/api/json-body.js':jsonBody,'../../../lib/seller/onboarding.server.js':server};
 const exports={};new Function('require','exports',code.outputText)(name=>{assert.ok(name in deps,name);return deps[name];},exports);return exports;
}
const req=(method='GET',path='/api/seller/onboarding',body,headers={})=>new Request(origin+path,{method,headers:{authorization:'Bearer '+token,...(['POST','PATCH'].includes(method)?{'content-type':'application/json'}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
test('actual API and device gateway deny unauthorized or cross-site writes, bound body size, and return private no-store receipts',async()=>{
 const f=database(),auth={value:'unauthenticated'},routes=api(auth,f.client),ctx=request=>({request,cookies:{}});
 assert.equal((await routes.GET(ctx(req()))).status,401);
 assert.equal((await routes.POST(ctx(req('POST',undefined,fields)))).status,401);assert.equal(f.log.length,0);
 auth.value='authenticated';
 assert.equal((await routes.GET(ctx(req('GET',undefined,undefined,{'x-vetit-expected-user':other})))).status,401);
 assert.equal((await routes.POST(ctx(req('POST',undefined,fields,{'x-vetit-expected-user':other})))).status,401);
 assert.equal(f.log.length,0);
 assert.equal((await routes.POST(ctx(req('POST',undefined,fields,{'sec-fetch-site':'cross-site'})))).status,403);
 assert.equal((await routes.POST(ctx(req('POST',undefined,fields,{'content-type':'text/plain'})))).status,415);
 assert.equal((await routes.POST(ctx(req('POST',undefined,{...fields,display_name:'x'.repeat(17000)})))).status,413);
 assert.equal((await routes.POST(ctx(req('POST','/api/seller/onboarding?businessId='+other,fields)))).status,400);
 assert.equal((await routes.POST(ctx(req('POST',undefined,{...fields,businessId:other})))).status,400);
 assert.equal(f.log.length,0);
 const get=await routes.GET(ctx(req()));assert.equal(get.headers.get('cache-control'),'private, no-store');assert.deepEqual(await get.json(),{apiVersion:1,data:ready});
 const post=await routes.POST(ctx(req('POST',undefined,fields)));assert.equal(post.status,200);assert.deepEqual(await post.json(),{apiVersion:1,data:receipt});
 for(const method of ['GET','POST']){
  assert.equal(nativeTestApiRejection(req(method)),undefined);
  assert.equal(nativeTestApiRejection(new Request(origin+'/api/seller/onboarding',{method,headers:{cookie:'a=b'}}))?.status,401);
  assert.equal(nativeTestApiRejection(req(method,'/api/seller/onboarding?userId='+other))?.status,400);
 }
 assert.equal(nativeTestApiRejection(req('DELETE'))?.status,404);
 assert.equal(nativeTestApiRejection(req('PATCH')),undefined);
});
test('native client sends explicit verified bearer to Test only and projects just the confirmed status',async()=>{
 const args={apiBaseUrl:origin,testApiOrigin:origin,accessToken:token,expectedUserId:actor};
 const calls=[];
 const get=await requestSellerOnboarding({...args,fetchImpl:async(url,init)=>{calls.push([url,init]);return Response.json({apiVersion:1,data:{...ready,private:'DO_NOT_RETURN'}});}});
 assert.deepEqual(get,ready);
 const created=await requestSellerOnboarding({...args,details:fields,fetchImpl:async(url,init)=>{calls.push([url,init]);return Response.json({apiVersion:1,data:{...receipt,business:{...receipt.business,legal_name:'DO_NOT_RETURN'}}});}});
 assert.deepEqual(created,receipt);
 for(const [url,init] of calls){assert.equal(url,origin+'/api/seller/onboarding');assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.equal(init.headers.authorization,'Bearer '+token);assert.equal(init.headers['x-vetit-expected-user'],actor);}
 assert.equal(calls[0][1].method,'GET');assert.equal(calls[1][1].method,'POST');assert.deepEqual(JSON.parse(calls[1][1].body),safeFields);
 await assert.rejects(requestSellerOnboarding({...args,expectedUserId:'invalid',fetchImpl:()=>assert.fail('must not fetch')}));
 await assert.rejects(requestSellerOnboarding({...args,apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online',fetchImpl:()=>assert.fail('must not fetch')}));
 await assert.rejects(requestSellerOnboarding({...args,details:fields,fetchImpl:async()=>Response.json({apiVersion:1,data:{state:'existing',business:existing.business,outcome:'approved'}})}));
});
function session(){
 let owner=actor;const listeners=new Set();
 return{snapshot:()=>owner?{userId:owner}:null,getSession:async()=>({userId:owner,accessToken:token}),subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);},change(value){owner=value;for(const listener of listeners)listener(owner?{userId:owner}:null);}};
}
function controller(options={}){
 const s=options.session??session(),states=[],writes=[],reads=[];
 const host=createNativeSellerOnboarding({session:s,apiBaseUrl:origin,testApiOrigin:origin,render:state=>states.push(state),
  request:async args=>{if(args.details){writes.push(args);return receipt;}reads.push(args);return ready;},...options});
 return{host,s,states,writes,reads};
}
test('native controller requires explicit review and confirms once, with no duplicate sends',async()=>{
 const f=controller();await f.host.load();assert.equal(f.states.at(-1).data.state,'can_create');
 await f.host.confirm();assert.equal(f.writes.length,0);
 assert.equal(f.host.prepare(fields),true);assert.equal(f.states.at(-1).phase,'review');assert.equal(f.writes.length,0);
 const one=f.host.confirm(),two=f.host.confirm();await Promise.all([one,two]);assert.equal(f.writes.length,1);
 assert.deepEqual(f.writes[0].details,safeFields);assert.equal(f.writes[0].expectedUserId,actor);assert.deepEqual(f.states.at(-1).receipt,receipt);
 assert.equal(f.host.prepare(fields),false);f.host.dispose();
});
test('uncertain creation refreshes only read status; account switch/background cannot publish stale receipt',async()=>{
 let after=false,writes=0;
 const f=controller({request:async args=>{if(!args.details)return after?existing:ready;writes++;after=true;throw Error('lost receipt');}});
 await f.host.load();f.host.prepare(fields);await f.host.confirm();assert.equal(f.states.at(-1).phase,'uncertain');
 await f.host.confirm();assert.equal(writes,1);await f.host.load();assert.deepEqual(f.states.at(-1).data,existing);assert.equal(writes,1);f.host.dispose();
 for(const mode of ['switch','clear','dispose']){
  let resolve;
  const s=session(),g=controller({session:s,request:args=>args.details?new Promise(r=>{resolve=r;}):Promise.resolve(ready)});
  await g.host.load();g.host.prepare(fields);const pending=g.host.confirm();await drainNativeTasks();
  if(mode==='switch')s.change(other);else g.host[mode]();
  const length=g.states.length;resolve(receipt);await pending;await drainNativeTasks();assert.equal(g.states.length,length);assert.notEqual(g.states.at(-1).receipt?.business?.id,business);g.host.dispose();
 }
});
test('verification and network timeout cannot dispatch a late write',async()=>{
 let resolve;const s=session(),f=controller({session:s,timeoutMs:10});
 await f.host.load();f.host.prepare(fields);s.getSession=()=>new Promise(r=>{resolve=r;});
 await f.host.confirm();assert.equal(f.states.at(-1).phase,'error');
 resolve({userId:actor,accessToken:token});await drainNativeTasks();assert.equal(f.writes.length,0);f.host.dispose();
});
for(const platform of ['ios','android'])test('actual native onboarding component reviews and confirms a profile in app on '+platform,async()=>{
 const s=session();let writes=0,confirmed=0;
 const ui=mountNativeComponent('NativeSellerOnboarding.tsx','NativeSellerOnboarding',{session:s,apiBaseUrl:origin,testApiOrigin:origin,language:'en',onConfirmed:()=>confirmed++},
  {'./seller-onboarding.js':{createNativeSellerOnboarding:opts=>createNativeSellerOnboarding({...opts,request:async args=>{if(args.details){writes++;assert.equal(args.details.business_type,'farm');return receipt;}return ready;}})},
   '../../src/lib/seller/onboarding.js':schema,'../../src/lib/seller/verification-copy.js':verificationCopy},{Platform:{OS:platform}});
 try{
  await drainNativeTasks();ui.render();ui.input('Business display name','Synthetic Farm');ui.button('Farm or livestock business').props.onPress();ui.render();
  ui.button('Review seller profile').props.onPress();ui.render();assert.match(ui.text(),/Check your details/);assert.match(ui.text(),/A public business email or phone is required before verification/);assert.equal(writes,0);
  ui.button('Confirm and create profile').props.onPress();await drainNativeTasks();ui.render();
  assert.equal(writes,1);assert.equal(confirmed,1);assert.match(ui.text(),/Pending verification/);assert.deepEqual(ui.openedLinks,[]);
  ui.appState('background');assert.doesNotMatch(ui.text(),/Synthetic Farm/);
 }finally{ui.unmount();}
});

test('a rejected but still active sole owner can recover the review target without creating a replacement',async()=>{
 const rejected={...existing,business:{...existing.business,verificationStatus:'rejected'}};
 const f=database({members:[member],row:{...businessRow,verification_status:'rejected'}});
 assert.deepEqual(await server.loadSellerOnboarding(f.client,actor,{includeVerificationContact:true}),rejected);
 assert.throws(()=>schema.projectSellerOnboardingReceipt({...rejected,outcome:'reused'}));
 await assert.rejects(server.createSellerOnboarding(f.client,actor,fields));
 assert.equal(f.log.filter(x=>x[0]==='rpc').length,1);
});
for(const platform of ['ios','android'])test('actual '+platform+' profile exposes review only for its current actor-owned business',async()=>{
 const s=session(),targets=[];
 let response=existing;
 const ui=mountNativeComponent('NativeSellerOnboarding.tsx','NativeSellerOnboarding',{
  session:s,apiBaseUrl:origin,testApiOrigin:origin,language:'en',
  renderReview:business=>{targets.push(business);return 'Native verification review';}
 },{'./seller-onboarding.js':{createNativeSellerOnboarding:opts=>createNativeSellerOnboarding({...opts,request:async()=>response})},'../../src/lib/seller/onboarding.js':schema,'../../src/lib/seller/verification-copy.js':verificationCopy},{Platform:{OS:platform}});
 try{
  await drainNativeTasks();ui.render();assert.equal(targets.length,0);
  ui.button('View business verification').props.onPress();ui.render();
  assert.deepEqual(targets.at(-1),existing.business);assert.match(ui.text(),/Native verification review/);
  ui.button('Close verification').props.onPress();ui.render();assert.doesNotMatch(ui.text(),/Native verification review/);
  response={...existing,business:{...existing.business,verificationStatus:'rejected'}};
  ui.button('Refresh seller profile').props.onPress();await drainNativeTasks();ui.render();
  assert.match(ui.text(),/Not verified — view application review/);assert.doesNotMatch(ui.text(),/Verification rejected/);assert.equal(ui.button('Review seller profile'),undefined);
  ui.button('View business verification').props.onPress();ui.render();assert.equal(targets.at(-1).verificationStatus,'rejected');
  const prior=targets.length; s.change(other);ui.render();
  assert.equal(ui.button('View business verification'),undefined);assert.doesNotMatch(ui.text(),/Synthetic Farm/);assert.equal(targets.length,prior);
  response={state:'review_required',business:null};ui.appState('active');await drainNativeTasks();ui.render();
  assert.equal(ui.button('View business verification'),undefined);
  assert.deepEqual(ui.openedLinks,[]);
 }finally{ui.unmount();}
});

for(const platform of ['ios','android'])test('missing verification contact has an explicit actor-bound correction path on '+platform,async()=>{
 const s=session(),opened=[];
 let response={...existing,business:{...existing.business,verificationContactPresent:false}};
 const ui=mountNativeComponent('NativeSellerOnboarding.tsx','NativeSellerOnboarding',{
  session:s,apiBaseUrl:origin,testApiOrigin:origin,language:'en',onEditContact:id=>opened.push(id)
 },{'./seller-onboarding.js':{createNativeSellerOnboarding:opts=>createNativeSellerOnboarding({...opts,request:async()=>response})},'../../src/lib/seller/onboarding.js':schema,'../../src/lib/seller/verification-copy.js':verificationCopy},{Platform:{OS:platform}});
 try{
  await drainNativeTasks();ui.render();
  assert.match(ui.text(),/A public business email or phone is required before verification/);
  assert.deepEqual(opened,[]);
  const edit=ui.button('Edit contact details on website');assert.ok(edit);edit.props.onPress();assert.deepEqual(opened,[business]);
  response=existing;ui.button('Refresh seller profile').props.onPress();await drainNativeTasks();ui.render();
  assert.equal(ui.button('Edit contact details on website'),undefined);
  assert.doesNotMatch(ui.text(),/A public business email or phone is required/);
  s.change(other);edit.props.onPress();assert.deepEqual(opened,[business],'old button must not target switched account');ui.render();
  assert.doesNotMatch(ui.text(),/Synthetic Farm/);
 }finally{ui.unmount();}
});
test('contact guidance is available in one selected language and native handoff is same-origin only',()=>{
 assert.match(verificationCopy.sellerVerificationContactCopy('hi').guidance,/सत्यापन/);
 assert.doesNotMatch(verificationCopy.sellerVerificationContactCopy('hi').guidance,/Before verification/);
 const account=readFileSync(new URL('../mobile/src/NativeAccount.tsx',import.meta.url),'utf8');
 assert.match(account,/onEditContact=\{webOrigin===apiOrigin\?businessId=>openWeb\('\/seller#business-'\+businessId\):undefined\}/);
});

const missing={...existing,business:{...existing.business,verificationContactPresent:false}};
const missingRow={...businessRow,public_email:null,public_phone:null};
const correction={businessId:business,public_email:' SALES@example.invalid ',public_phone:''};
const normalizedCorrection={...correction,public_email:'sales@example.invalid'};
const contactReceipt={...existing,outcome:'contact_added'};
const corrections=f=>f.log.filter(x=>x[1]==='update');
test('contact correction rejects forged, empty, malformed or mixed fields and accepts either public contact',()=>{
 assert.deepEqual(schema.normalizeSellerContactCorrection(correction),normalizedCorrection);
 assert.deepEqual(schema.normalizeSellerContactCorrection({businessId:business,public_email:'',public_phone:' +91 98765 43210 '}),{businessId:business,public_email:'',public_phone:'+91 98765 43210'});
 for(const v of [{...correction,public_email:''},{...correction,public_email:'x'},{...correction,public_phone:'1'},{...correction,businessId:'bad'},{...correction,verification_status:'verified'},{...correction,public_phone:4},{...correction,public_email:'a@example.invalid\n'},{}])assert.throws(()=>schema.normalizeSellerContactCorrection(v));
});
test('contact correction only updates missing columns for the exact current pending/rejected owner business',async()=>{
 for(const verification_status of ['pending','rejected']){
  const f=database({members:[member],row:{...missingRow,verification_status,public_phone:'  '}});
  const receipt=await server.correctSellerVerificationContact(f.client,actor,correction);
  assert.equal(receipt.outcome,'contact_added');assert.equal(receipt.business.verificationStatus,verification_status);assert.equal(receipt.business.verificationContactPresent,true);
  assert.doesNotMatch(JSON.stringify(receipt),/example.invalid|public_email|public_phone/);
  assert.deepEqual(corrections(f),[['businesses','update',{public_email:'sales@example.invalid',public_phone:null}]]);
  for(const expected of [['id',business],['country_code','IN'],['is_active',true],['verification_status',verification_status],['public_phone','  ']])assert.ok(f.log.some(x=>x[0]==='businesses'&&x[1]==='eq'&&x[2]===expected[0]&&x[3]===expected[1]));
  for(const key of ['archived_at','public_email'])assert.ok(f.log.some(x=>x[0]==='businesses'&&x[1]==='is'&&x[2]===key&&x[3]===null));
  await assert.rejects(server.correctSellerVerificationContact(f.client,actor,correction),{status:409});assert.equal(corrections(f).length,1);
  assert.ok(!f.log.some(x=>x[0]==='rpc'));
 }
 for(const options of [{members:[]},{members:[{...member,membership_status:'removed'}]},{members:[member,{...member,business_id:id(4)}]},{row:{...missingRow,verification_status:'verified'}},{row:{...missingRow,is_active:false}},{row:{...missingRow,country_code:'GB'}},{row:{...missingRow,public_phone:'+91 1234567890'}}]){
  const f=database({members:[member],row:missingRow,...options});await assert.rejects(server.correctSellerVerificationContact(f.client,actor,correction));assert.equal(corrections(f).length,0);
 }
 const wrong=database({members:[member],row:missingRow});await assert.rejects(server.correctSellerVerificationContact(wrong.client,actor,{...correction,businessId:other}),{status:403});assert.equal(corrections(wrong).length,0);
});
test('conditional update cannot overwrite a competing contact, verification decision or claim an unconfirmed receipt',async()=>{
 for(const beforeUpdate of [row=>row.public_email='existing@example.invalid',row=>row.verification_status='verified',row=>row.is_active=false,row=>row.archived_at='2027-01-01']){
  const f=database({members:[member],row:missingRow,beforeUpdate});
  await assert.rejects(server.correctSellerVerificationContact(f.client,actor,correction),{status:409});assert.equal(corrections(f).length,1);
 }
 const denied=database({members:[member],row:missingRow,updateError:{code:'42501'}});await assert.rejects(server.correctSellerVerificationContact(denied.client,actor,correction),{status:403});
 const mismatch=database({members:[member],row:missingRow,updateReceipt:{id:other,public_email:'sales@example.invalid',public_phone:null}});await assert.rejects(server.correctSellerVerificationContact(mismatch.client,actor,correction),{status:503});
});
test('actual PATCH route requires matching verified bearer, rejects query/extra body and returns only confirmed contact presence',async()=>{
 const f=database({members:[member],row:missingRow}),auth={value:'authenticated'},routes=api(auth,f.client);
 const call=(body=correction,headers={},path='/api/seller/onboarding')=>routes.PATCH({request:req('PATCH',path,body,headers),cookies:{}});
 for(const [body,headers,path,status] of [[correction,{},undefined,401],[correction,{'x-vetit-expected-user':other},undefined,401],[correction,{'x-vetit-expected-user':actor,'sec-fetch-site':'cross-site'},undefined,403],[correction,{'x-vetit-expected-user':actor,authorization:'',origin},undefined,401],[{...correction,role:'admin'},{'x-vetit-expected-user':actor},undefined,400],[{...correction,public_email:'x'.repeat(3000)},{'x-vetit-expected-user':actor},undefined,413],[correction,{'x-vetit-expected-user':actor},'/api/seller/onboarding?businessId='+other,400]]){
  assert.equal((await call(body,headers,path)).status,status);
 }
 assert.equal(corrections(f).length,0);
 const response=await call(correction,{'x-vetit-expected-user':actor});assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'private, no-store');assert.deepEqual(await response.json(),{apiVersion:1,data:contactReceipt});assert.equal(corrections(f).length,1);
 assert.equal(nativeTestApiRejection(req('PATCH','/api/seller/onboarding?businessId='+other))?.status,400);
});
test('native contact transport PATCH is exact Test-only, no cookies, no unbound or unconfirmed receipt',async()=>{
 const args={apiBaseUrl:origin,testApiOrigin:origin,accessToken:token,expectedUserId:actor,contactCorrection:correction};
 const result=await requestSellerOnboarding({...args,fetchImpl:async(url,init)=>{
  assert.equal(url,origin+'/api/seller/onboarding');assert.equal(init.method,'PATCH');assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.headers['x-vetit-expected-user'],actor);assert.deepEqual(JSON.parse(init.body),normalizedCorrection);
  return Response.json({apiVersion:1,data:contactReceipt});
 }});
 assert.deepEqual(result,contactReceipt);
 for(const data of [receipt,{...contactReceipt,business:{...existing.business,id:other}},{...contactReceipt,business:missing.business}])await assert.rejects(requestSellerOnboarding({...args,fetchImpl:async()=>Response.json({apiVersion:1,data})}));
 await assert.rejects(requestSellerOnboarding({...args,details:fields,fetchImpl:()=>assert.fail('must not send mixed write')}));
 await assert.rejects(requestSellerOnboarding({...args,apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online',fetchImpl:()=>assert.fail('must not send production')}));
});
for(const platform of ['ios','android'])test('actual '+platform+' missing-contact correction reviews and saves in-app without a website handoff',async()=>{
 const s=session(),writes=[],opened=[];let response=missing;
 const ui=mountNativeComponent('NativeSellerOnboarding.tsx','NativeSellerOnboarding',{
  session:s,apiBaseUrl:origin,testApiOrigin:origin,language:'en',onEditContact:id=>opened.push(id)
 },{'./seller-onboarding.js':{createNativeSellerOnboarding:opts=>createNativeSellerOnboarding({...opts,request:async args=>{if(args.contactCorrection){writes.push(args);response=existing;return contactReceipt;}return response;}})},'../../src/lib/seller/onboarding.js':schema,'../../src/lib/seller/verification-copy.js':verificationCopy},{Platform:{OS:platform}});
 try{
  await drainNativeTasks();ui.render();ui.button('Add public business contact').props.onPress();ui.render();
  ui.button('Review public contact').props.onPress();ui.render();assert.match(ui.text(),/Enter a valid public business email or phone/);
  ui.input('Public email (optional)','SALES@example.invalid');ui.button('Review public contact').props.onPress();ui.render();
  assert.match(ui.text(),/sales@example.invalid/);assert.equal(writes.length,0);
  const confirm=ui.button('Confirm and save contact');confirm.props.onPress();confirm.props.onPress();await drainNativeTasks();ui.render();
  assert.equal(writes.length,1);assert.deepEqual(writes[0].contactCorrection,normalizedCorrection);assert.match(ui.text(),/Contact saved/);
  assert.doesNotMatch(ui.text(),/sales@example.invalid/);assert.equal(ui.button('Add public business contact'),undefined);
  assert.deepEqual(opened,[]);assert.deepEqual(ui.openedLinks,[]);
  s.change(other);ui.render();confirm.props.onPress();assert.equal(writes.length,1);
 }finally{ui.unmount();}
});
test('uncertain contact write never automatically resends; refresh checks persisted presence only',async()=>{
 let sent=0,current=missing;const f=controller({request:async args=>{if(args.contactCorrection){sent++;current=existing;throw Error('lost receipt');}return current;}});
 await f.host.load();assert.equal(f.host.prepareContact(correction),true);await f.host.confirmContact();assert.equal(f.states.at(-1).phase,'uncertain');
 await f.host.confirmContact();assert.equal(sent,1);await f.host.load();assert.deepEqual(f.states.at(-1).data,existing);assert.equal(f.states.at(-1).receipt,null);assert.equal(f.host.prepareContact(correction),false);f.host.dispose();
});
