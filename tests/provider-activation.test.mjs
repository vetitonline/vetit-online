import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as contract from '../src/lib/seller/provider-activation.js';
import * as server from '../src/lib/seller/provider-activation.server.js';
import * as security from '../src/lib/api/request-security.js';
import * as jsonBody from '../src/lib/api/json-body.js';
import {requestProviderActivation} from '../src/lib/seller/provider-activation-client.js';
import {bindProviderActivationForm} from '../src/lib/seller/provider-activation-browser.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import {createNativeProviderActivation} from '../mobile/src/provider-activation.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),actor=id(1),reviewer=id(2),business=id(3),location=id(4),requestId=id(5),other=id(6);
const origin='https://test.example.invalid',token='synthetic.header.signature',revision='a'.repeat(64),decisionRevision='b'.repeat(64),changedRevision='c'.repeat(64);
const details={businessId:business,businessName:'Synthetic grooming',businessType:'company',providerType:'groomer',biography:'Synthetic description',contactEmail:'fixture@example.invalid',contactPhone:'',locationId:location,addressLine1:'Synthetic private street',addressLine2:'Suite 2',locality:'Test area',city:'Pune',stateRegion:'Maharashtra',postalCode:'411001',countryCode:'IN',latitude:18.52,longitude:73.85,timezone:'Asia/Kolkata'};
const requestedAt='2026-12-24T06:00:00+00:00',decidedAt='2026-12-24T06:20:00+00:00',expiresAt='2026-12-24T07:00:00+00:00';
const missing={status:'missing',id:null,expiresAt:null},passed=n=>({status:'passed',id:id(n),expiresAt});
const pending={requestId,state:'pending',requestedAt,decidedAt:null,reason:'',details,revision,decisionRevision,checks:{credentials:missing,location:missing,profile:missing},blockers:[],canApprove:false};
const ready={...pending,checks:{credentials:passed(10),location:passed(11),profile:passed(12)},canApprove:true};
const owner={state:'available',businessId:business,details,revision,profileStatus:'draft',credentialStatus:'pending',locationPublic:false,blockers:[],canRequest:true,request:null};
const submitted={...owner,canRequest:false,request:pending};
const reqCommand={action:'request',businessId:business,locationId:location,expectedRevision:revision,consent:true};
const approve={action:'approve',requestId,expectedRevision:decisionRevision,reason:''};
const reject={action:'reject',requestId,expectedRevision:decisionRevision,reason:'Clarify location'};
const approved={...ready,state:'approved',decidedAt,decisionRevision:changedRevision,canApprove:false};
const rejected={...pending,state:'rejected',decidedAt,reason:reject.reason,decisionRevision:changedRevision,canApprove:false};
const reviewerUser={id:reviewer,app_metadata:{vetit_reviewer:true}};
const reviewOnly={...ready,canApprove:false};
const ownerUser={id:actor,app_metadata:{}};
const queue=c=>({items:c?[c]:[],hasMore:false});
const clone=v=>structuredClone(v);
function database({currentOwner=owner,currentCase=ready,hasOwner=true,error=null,badReceipt=false,badReadback=false}={}){
 let ownerData=clone(currentOwner),caseData=clone(currentCase),changed=false;const calls=[];
 const membership=()=>hasOwner?[{profile_id:actor,business_id:business,member_role:'owner',membership_status:'active'}]:[];
 const company=()=>({id:business,display_name:details.businessName,business_type:details.businessType,verification_status:'verified',is_active:true,archived_at:null,country_code:'IN'});
 const client={from(table){assert.ok(['business_memberships','businesses'].includes(table));const q={};
  for(const op of ['select','eq','limit'])q[op]=(...args)=>{calls.push({table,op,args});return q;};
  q.then=(resolve,reject)=>Promise.resolve({data:membership(),count:membership().length,error:null}).then(resolve,reject);
  q.maybeSingle=async()=>({data:company(),error:null});return q;
 },async rpc(name,args){
  calls.push({name,args});if(error)return{error:{code:error}};
  if(name==='read_provider_activation_v1')return{data:changed&&badReadback?owner:ownerData};
  if(name==='read_provider_activation_queue_v1')return{data:queue(caseData.state==='pending'?caseData:null)};
  if(name==='read_provider_activation_case_v1')return{data:changed&&badReadback?ready:caseData};
  if(name==='request_provider_activation_v1'){
   changed=true;ownerData=clone(submitted);return{data:badReceipt?owner:ownerData};
  }
  if(name==='decide_provider_activation_v1'){
   changed=true;caseData={...(args.p_action==='approve'?approved:rejected),reason:args.p_reason};return{data:badReceipt?ready:caseData};
  }
  throw Error('Unexpected RPC '+name);
 }};
 return {client,calls,mutations:()=>calls.filter(c=>['request_provider_activation_v1','decide_provider_activation_v1'].includes(c.name))};
}
function routes(f,auth){
 const source=readFileSync(new URL('../src/pages/api/seller/provider-activation.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const mods={'../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>auth.user?{state:'authenticated',user:auth.user,supabase:f.client}:{state:'unauthenticated'}},'../../../lib/api/request-security.js':security,'../../../lib/api/json-body.js':jsonBody,'../../../lib/seller/provider-activation.js':contract,'../../../lib/seller/provider-activation.server.js':server};
 const exp={};new Function('require','exports',compiled)(n=>{assert.ok(n in mods,n);return mods[n];},exp);return exp;
}
const path='/api/seller/provider-activation';
const req=(method='GET',body,headers={},suffix='')=>new Request(origin+path+suffix,{method,headers:{authorization:'Bearer '+token,'x-vetit-expected-user':actor,...(method==='POST'?{'content-type':'application/json'}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
const ctx=request=>({request,cookies:{}});
test('exact projection excludes unexpected private fields; cannot forge consent, state, checks or target',()=>{
 assert.deepEqual(contract.projectOwnerActivation({...owner,details:{...details,identityDocument:'secret'},secret:'secret'}),owner);
 assert.equal(contract.projectActivationCase(ready).canApprove,true);
 assert.equal(contract.projectActivationDetails({...details,businessType:'clinic'}).businessType,'clinic');
 assert.equal(contract.projectActivationCase({...ready,checks:{...ready.checks,credentials:{...ready.checks.credentials,rawDocument:'secret'}}}).checks.credentials.rawDocument,undefined);
 for(const input of [{...reqCommand,consent:false},{...reqCommand,credentialStatus:'verified'},{...reqCommand,expectedRevision:'bad'},{...approve,evidence:'passed'},{...reject,reason:' '},{...approve,requestId:'bad'},{...approve,reason:'a\u0000b'}])assert.throws(()=>contract.normalizeActivationCommand(input));
 for(const v of [{...ready,checks:pending.checks},{...pending,canApprove:true},{...approved,decidedAt:null},{...rejected,reason:''},{...ready,details:{...details,latitude:91}},{...ready,checks:{...ready.checks,credentials:{status:'missing',id:id(10),expiresAt}}}])assert.throws(()=>contract.projectActivationCase(v));
 for(const v of [{...owner,locationPublic:true},{...owner,request:pending},{...owner,details:{...details,businessId:other}},{...owner,profileStatus:'published'}])assert.throws(()=>contract.projectOwnerActivation(v));
 assert.throws(()=>contract.projectActivationReceipt({...submitted,request:{...pending,details:{...details,addressLine1:'Unknown'}}},reqCommand));
 assert.throws(()=>contract.projectActivationQueue({items:[approved],hasMore:false}));
 assert.throws(()=>contract.validateActivationCommand(approve,pending),e=>e.status===422);
 assert.throws(()=>contract.validateActivationCommand({...approve,expectedRevision:changedRevision},ready),e=>e.status===409);
 assert.deepEqual(contract.validateActivationCommand(reqCommand,owner),reqCommand);
 assert.deepEqual(contract.validateActivationCommand(reject,pending),reject);
});
test('server reads only verified owner scope and requires a separate confirmed readback for request and decision',async()=>{
 const f=database();assert.deepEqual(await server.loadOwnerActivation(f.client,actor),owner);
 assert.deepEqual(await server.changeActivation(f.client,ownerUser,reqCommand),submitted);
 assert.deepEqual(f.mutations(),[{name:'request_provider_activation_v1',args:{p_business:business,p_location:location,p_revision:revision,p_consent:true}}]);
 assert.equal(f.calls.filter(c=>c.name==='read_provider_activation_v1').length,3);
 await assert.rejects(server.changeActivation(f.client,ownerUser,reqCommand),e=>e.status===422);
 assert.deepEqual(await server.loadOwnerActivation(database({hasOwner:false}).client,actor),{state:'setup_required',businessId:null});
 for(const opts of [{badReceipt:true},{badReadback:true},{error:'PGRST202'}])await assert.rejects(server.changeActivation(database(opts).client,ownerUser,reqCommand));
 for(const user of [ownerUser,{id:reviewer,app_metadata:{vetit_admin:true}},{id:reviewer,app_metadata:{},user_metadata:{vetit_reviewer:true}}]){
  const g=database();await assert.rejects(server.loadActivationView(g.client,user,{kind:'queue'}),e=>e.status===403);await assert.rejects(server.changeActivation(g.client,user,approve),e=>e.status===403);assert.equal(g.calls.length,0);
 }
 const g=database();assert.deepEqual(await server.loadActivationView(g.client,reviewerUser,{kind:'queue'}),queue(ready));
 assert.deepEqual(await server.changeActivation(g.client,reviewerUser,approve),approved);
 assert.deepEqual(g.mutations(),[{name:'decide_provider_activation_v1',args:{p_request:requestId,p_revision:decisionRevision,p_action:'approve',p_reason:''}}]);
 assert.equal(g.calls.filter(c=>c.name==='read_provider_activation_case_v1').length,2);
 assert.deepEqual(await server.changeActivation(database({currentCase:pending}).client,reviewerUser,reject),rejected);
 const h=database({currentCase:pending});await assert.rejects(server.changeActivation(h.client,reviewerUser,approve),e=>e.status===422);assert.equal(h.mutations().length,0);
 await assert.rejects(server.changeActivation(database({badReadback:true}).client,reviewerUser,approve));
});
test('actual route and native boundary reject anonymous, wrong actor, forged evidence, cross-site and mixed queries',async()=>{
 const f=database(),auth={user:null},r=routes(f,auth);
 assert.equal((await r.GET(ctx(req()))).status,401);auth.user=ownerUser;
 for(const method of ['GET','POST']){
  assert.equal((await r[method](ctx(req(method,method==='POST'?reqCommand:undefined,{'x-vetit-expected-user':other})))).status,401);
  const missingActor=req(method,method==='POST'?reqCommand:undefined);missingActor.headers.delete('x-vetit-expected-user');assert.equal((await r[method](ctx(missingActor))).status,401);
 }
 for(const suffix of ['?view=queue&request='+requestId,'?view=case','?view=case&request=bad','?view=queue&view=queue','?businessId='+business]){
  assert.equal(nativeTestApiRejection(req('GET',undefined,{},suffix)).status,400);
  assert.equal((await r.GET(ctx(req('GET',undefined,{},suffix)))).status,400);
 }
 assert.equal((await r.GET(ctx(req('GET',undefined,{},'?view=queue')))).status,403);
 assert.equal((await r.POST(ctx(req('POST',reqCommand,{'sec-fetch-site':'cross-site'})))).status,403);
 assert.equal((await r.POST(ctx(req('POST',{...reqCommand,mode:'attest'})))).status,400);
 assert.equal((await r.POST(ctx(req('POST',{...reqCommand,reason:'x'.repeat(9000)})))).status,413);
 assert.equal((await r.POST(ctx(req('POST',reqCommand,{},'?view=queue')))).status,400);
 assert.equal(f.calls.length,0);
 const read=await r.GET(ctx(req()));assert.equal(read.headers.get('cache-control'),'private, no-store');assert.deepEqual((await read.json()).data,owner);
 const result=await r.POST(ctx(req('POST',reqCommand)));assert.equal(result.status,200);assert.deepEqual((await result.json()).data,submitted);
 auth.user=reviewerUser;const headers={'x-vetit-expected-user':reviewer};
 assert.deepEqual((await (await r.GET(ctx(req('GET',undefined,headers,'?view=case&request='+requestId)))).json()).data,ready);
 assert.deepEqual((await (await r.POST(ctx(req('POST',approve,headers)))).json()).data,approved);
 assert.equal(nativeTestApiRejection(new Request(origin+path,{headers:{cookie:'session=x'}})).status,401);
});
function session(userId=actor,reviewerHint=false){
 let current={userId,reviewerHint};const listeners=new Set();
 return{snapshot:()=>current,getSession:async()=>({userId:current?.userId,accessToken:token}),subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);},change(v){current=v;for(const fn of listeners)fn(v);}};
}
function nativeFetch(r,calls){
 return async(url,init)=>{calls.push(init);assert.equal(new URL(url).origin,origin);assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');const request=new Request(url,init);return nativeTestApiRejection(request)??r[request.method](ctx(request));};
}
test('native client cannot send to live or wrong-origin targets, and case receipt must match requested target',async()=>{
 const f=database(),calls=[],r=routes(f,{user:ownerUser}),fetchImpl=nativeFetch(r,calls),opts={apiBaseUrl:origin,testApiOrigin:origin,accessToken:token,expectedUserId:actor,fetchImpl};
 assert.deepEqual(await requestProviderActivation(opts),owner);
 assert.deepEqual(await requestProviderActivation({...opts,command:reqCommand}),submitted);
 await assert.rejects(requestProviderActivation({...opts,apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online'}));
 await assert.rejects(requestProviderActivation({...opts,expectedUserId:'bad'}));
 assert.equal(calls.length,2);
 await assert.rejects(requestProviderActivation({...opts,view:{kind:'case',requestId:other},fetchImpl:async()=>Response.json({apiVersion:1,data:ready})}));
});
test('native uncertain mutation is not replayed and an account or reviewer role change clears sensitive state',async()=>{
 const s=session(),states=[];let sent=0,committed=false;
 const c=createNativeProviderActivation({session:s,apiBaseUrl:origin,testApiOrigin:origin,render:v=>states.push(v),request:async args=>{if(!args.command)return committed?submitted:owner;sent++;committed=true;throw Error('lost receipt');}});
 await c.load();assert.equal(c.prepare({...reqCommand,consent:false}),false);assert.equal(c.prepare(reqCommand),true);
 await Promise.all([c.confirm(),c.confirm()]);assert.equal(sent,1);assert.equal(states.at(-1).phase,'uncertain');await c.confirm();await c.load();assert.equal(sent,1);assert.deepEqual(states.at(-1).data,submitted);c.dispose();
 let resolve;const d=createNativeProviderActivation({session:s,apiBaseUrl:origin,testApiOrigin:origin,render:v=>states.push(v),request:args=>args.command?new Promise(r=>resolve=r):Promise.resolve(owner)});
 await d.load();d.prepare(reqCommand);const task=d.confirm();await drainNativeTasks();s.change({userId:other,reviewerHint:false});resolve(submitted);await task;assert.equal(states.at(-1).data,null);d.dispose();
 const staff=session(reviewer,true),e=createNativeProviderActivation({session:staff,apiBaseUrl:origin,testApiOrigin:origin,reviewer:true,render:v=>states.push(v),request:async()=>queue(ready)});
 await e.load();assert.equal(e.prepare(approve),true);staff.change({userId:reviewer,reviewerHint:false});await e.confirm();assert.equal(states.at(-1).data,null);assert.equal(states.at(-1).phase,'signin');e.dispose();
});
for(const os of ['ios','android'])test('actual '+os+' provider owner and reviewer components use the same actor-bound API, explicit review and readback',async()=>{
 const f=database(),auth={user:ownerUser},r=routes(f,auth),calls=[],fetchImpl=nativeFetch(r,calls),modules={'./provider-activation.js':{createNativeProviderActivation:opts=>createNativeProviderActivation({...opts,request:args=>requestProviderActivation({...args,fetchImpl})})},'../../src/lib/seller/provider-activation.js':contract};
 const settle=async ui=>{for(let i=0;i<4;i++){await new Promise(r=>setImmediate(r));await drainNativeTasks();ui.render();}};
 const ownerUi=mountNativeComponent('NativeProviderActivation.tsx','NativeProviderActivation',{session:session(),apiBaseUrl:origin,testApiOrigin:origin},modules,{Platform:{OS:os}});
 try{
  await settle(ownerUi);assert.match(ownerUi.text(),/Synthetic private street, Suite 2/);assert.equal(ownerUi.button('Review publication request').props.disabled,true);
  ownerUi.nodes().find(n=>n.type==='Pressable'&&n.props.accessibilityRole==='checkbox').props.onPress();ownerUi.render();
  ownerUi.button('Review publication request').props.onPress();ownerUi.render();assert.match(ownerUi.text(),/Confirm reviewed action/);assert.equal(f.mutations().length,0);
  const confirm=ownerUi.button('Confirm reviewed action');confirm.props.onPress();confirm.props.onPress();await settle(ownerUi);assert.match(ownerUi.text(),/Latest request: pending/);assert.equal(f.mutations().length,1);
  ownerUi.appState('background');assert.doesNotMatch(ownerUi.text(),/Synthetic private street/);assert.deepEqual(ownerUi.openedLinks,[]);
 }finally{ownerUi.unmount();}
 auth.user=reviewerUser;
 const staffUi=mountNativeComponent('NativeProviderActivation.tsx','NativeProviderActivation',{session:session(reviewer,true),apiBaseUrl:origin,testApiOrigin:origin,reviewer:true},modules,{Platform:{OS:os}});
 try{
  await settle(staffUi);assert.match(staffUi.text(),/Provider credentials: passed/);assert.equal(staffUi.button('Review rejection').props.disabled,true);assert.equal(staffUi.button('Review approval').props.disabled,false);
  staffUi.button('Review approval').props.onPress();staffUi.render();assert.match(staffUi.text(),/This does not publish a service/);
  assert.equal(f.mutations().length,1);staffUi.button('Confirm reviewed action').props.onPress();await settle(staffUi);
  assert.match(staffUi.text(),/No pending provider requests/);assert.equal(f.mutations().length,2);assert.deepEqual(staffUi.openedLinks,[]);
 }finally{staffUi.unmount();}
});
test('actual web forms use private SSR and lock actions after success or uncertain receipt',async()=>{
 for(const name of ['seller','admin']){
  const page=readFileSync(new URL('../src/pages/'+name+'/provider-activation.astro',import.meta.url),'utf8');
  assert.match(page,/private, no-store/);assert.match(page,/authenticateApiRequest/);assert.match(page,/bindProviderActivationForm/);assert.match(page,/ActivationDetails/);
 }
 for(const mode of ['owner','reviewer'])for(const success of [true,false]){
  const handlers={},elements={};for(const key of ['fields','review','review-text','status','confirm','cancel','refresh'])elements[key]={hidden:true,disabled:false,textContent:'',focus(){},addEventListener(event,fn){handlers[key+':'+event]=fn;}};
  let writes=0;const consent={checked:false},reason={value:''};
  const form={dataset:{mode,actor,business,location,request:requestId,revision:mode==='owner'?revision:decisionRevision,canApprove:'true'},querySelector(s){if(s==='[name=consent]')return consent;if(s==='[name=reason]')return reason;return elements[s.slice(6,-1)];},addEventListener(event,fn){handlers[event]=fn;}};
  const command=mode==='owner'?reqCommand:reject,action=command.action;
  bindProviderActivationForm(form,{fetchImpl:async(url,init)=>{writes++;assert.equal(url,path);assert.equal(init.credentials,'same-origin');assert.equal(init.headers['x-vetit-expected-user'],actor);assert.deepEqual(JSON.parse(init.body),command);return Response.json({apiVersion:1,data:success?(mode==='owner'?submitted:rejected):owner});}});
  const submit=()=>handlers.submit({preventDefault(){},submitter:{value:action}});
  submit();await handlers['confirm:click']();assert.equal(writes,0);assert.equal(elements.review.hidden,true);
  consent.checked=true;reason.value=reject.reason;submit();assert.equal(elements.review.hidden,false);assert.equal(writes,0);
  await Promise.all([handlers['confirm:click'](),handlers['confirm:click']()]);assert.equal(writes,1);assert.equal(elements.fields.disabled,true);assert.equal(elements.refresh.hidden,false);
  assert.match(elements.status.textContent,success?/saved and confirmed/:/could not be confirmed/);submit();await handlers['confirm:click']();assert.equal(writes,1);
 }
});

test('review-only evidence-ready projection stays visible but does not manufacture publish authority',()=>{
 assert.deepEqual(contract.projectReviewerActivationCase(reviewOnly),reviewOnly);
 assert.deepEqual(contract.projectActivationQueue(queue(reviewOnly)),queue(reviewOnly));
 assert.equal(contract.isActivationApprovalPermissionLimited(reviewOnly),true);
 assert.equal(contract.isActivationApprovalPermissionLimited(pending),false);
 assert.equal(contract.isActivationApprovalPermissionLimited(ready),false);
 assert.throws(()=>contract.projectActivationCase(reviewOnly));
 assert.throws(()=>contract.projectOwnerActivation({...submitted,request:reviewOnly}));
 for(const forged of [{...pending,canApprove:true},{...ready,blockers:['DETAILS_CHANGED']},{...approved,canApprove:true}])assert.throws(()=>contract.projectReviewerActivationCase(forged));
 assert.throws(()=>contract.validateActivationCommand(approve,reviewOnly),e=>e.status===422);
 assert.deepEqual(contract.validateActivationCommand(reject,reviewOnly),reject);
});
test('verified scoped reviewer needs no global admin flag; route and native case read respect database permissions',async()=>{
 const f=database({currentCase:reviewOnly}),r=routes(f,{user:reviewerUser});
 const headers={'x-vetit-expected-user':reviewer},suffix='?view=case&request='+requestId;
 const get=await r.GET(ctx(req('GET',undefined,headers,'?view=queue')));
 assert.equal(get.status,200);assert.deepEqual((await get.json()).data,queue(reviewOnly));
 const direct=await r.GET(ctx(req('GET',undefined,headers,suffix)));
 assert.equal(direct.status,200);assert.deepEqual((await direct.json()).data,reviewOnly);
 const opts={apiBaseUrl:origin,testApiOrigin:origin,accessToken:token,expectedUserId:reviewer,fetchImpl:nativeFetch(r,[])};
 assert.deepEqual(await requestProviderActivation({...opts,view:{kind:'case',requestId}}),reviewOnly);
 const denial=await r.POST(ctx(req('POST',approve,headers)));assert.equal(denial.status,422);assert.equal(f.mutations().length,0);
 const rejection=await r.POST(ctx(req('POST',reject,headers)));assert.equal(rejection.status,200);assert.equal((await rejection.json()).data.state,'rejected');
 assert.equal(f.mutations().length,1);assert.equal(f.mutations()[0].args.p_action,'reject');
 for(const user of [reviewerUser,{id:reviewer,app_metadata:{vetit_reviewer:true,vetit_admin:true}}]){
  const denied=database({error:'42501'}),route=routes(denied,{user});
  assert.equal((await route.GET(ctx(req('GET',undefined,headers,'?view=queue')))).status,403);
  assert.equal((await route.GET(ctx(req('GET',undefined,headers,suffix)))).status,403);
  assert.equal((await route.POST(ctx(req('POST',reject,headers)))).status,403);
  assert.equal(denied.mutations().length,0);
 }
});
for(const os of ['ios','android'])test('actual '+os+' review-only component shows complete evidence, disables approval and confirms only a permitted rejection',async()=>{
 const f=database({currentCase:reviewOnly}),r=routes(f,{user:reviewerUser}),fetchImpl=nativeFetch(r,[]);
 const modules={'./provider-activation.js':{createNativeProviderActivation:opts=>createNativeProviderActivation({...opts,request:args=>requestProviderActivation({...args,fetchImpl})})},'../../src/lib/seller/provider-activation.js':contract};
 const ui=mountNativeComponent('NativeProviderActivation.tsx','NativeProviderActivation',{session:session(reviewer,true),apiBaseUrl:origin,testApiOrigin:origin,reviewer:true},modules,{Platform:{OS:os}});
 const settle=async()=>{for(let i=0;i<4;i++){await new Promise(r=>setImmediate(r));await drainNativeTasks();ui.render();}};
 try{
  await settle();assert.match(ui.text(),/Provider credentials: passed/);
  assert.match(ui.text(),/Approval requires publication permission for this business/);
  const disabled=ui.button('Review approval');assert.equal(disabled.props.disabled,true);
  disabled.props.onPress();ui.render();assert.equal(f.mutations().length,0);
  const reason=ui.nodes().find(n=>n.type==='TextInput'&&n.props.accessibilityLabel?.startsWith('Decision reason for '));assert.ok(reason);
  reason.props.onChangeText(reject.reason);ui.render();
  assert.equal(ui.button('Review rejection').props.disabled,false);
  ui.button('Review rejection').props.onPress();ui.render();
  assert.match(ui.text(),/Confirm reviewed action/);assert.equal(f.mutations().length,0);
  ui.button('Confirm reviewed action').props.onPress();await settle();
  assert.match(ui.text(),/No pending provider requests/);
  assert.equal(f.mutations().length,1);assert.equal(f.mutations()[0].args.p_action,'reject');
 }finally{ui.unmount();}
});
test('web scoped reviewer form rejects forged approval before fetch and allows reviewed rejection',async()=>{
 const page=readFileSync(new URL('../src/pages/admin/provider-activation.astro',import.meta.url),'utf8');
 assert.match(page,/isActivationApprovalPermissionLimited\(item\)/);
 assert.match(page,/disabled=\{!item.canApprove\}/);
 const handlers={},elements={};for(const key of ['fields','review','review-text','status','confirm','cancel','refresh'])elements[key]={hidden:true,disabled:false,textContent:'',focus(){},addEventListener(event,fn){handlers[key+':'+event]=fn;}};
 const reason={value:reject.reason};
 const form={dataset:{mode:'reviewer',actor:reviewer,request:requestId,revision:decisionRevision,canApprove:'false'},querySelector(s){return s==='[name=reason]'?reason:elements[s.slice(6,-1)];},addEventListener(event,fn){handlers[event]=fn;}};
 let writes=0;bindProviderActivationForm(form,{fetchImpl:async(url,init)=>{writes++;assert.equal(url,path);assert.deepEqual(JSON.parse(init.body),reject);return Response.json({apiVersion:1,data:rejected});}});
 handlers.submit({preventDefault(){},submitter:{value:'approve'}});await handlers['confirm:click']();
 assert.equal(writes,0);assert.equal(elements.review.hidden,true);
 handlers.submit({preventDefault(){},submitter:{value:'reject'}});assert.equal(elements.review.hidden,false);
 await handlers['confirm:click']();assert.equal(writes,1);assert.match(elements.status.textContent,/saved and confirmed/);
});
