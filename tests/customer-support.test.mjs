import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {readBoundedBody} from '../src/lib/api/read-bounded-body.ts';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import * as mod from '../src/lib/support/intake.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const {supportCommand,supportResponse,requestSupport,createSupportWorkspace,normalizeSupportQueue,normalizeSupportHistory,supportCursor}=mod;
const account='80000000-0000-4000-8000-000000000001',other='80000000-0000-4000-8000-000000000002',clientRequestId='80000000-0000-4000-8000-000000000003',caseId='80000000-0000-4000-8000-000000000004',origin='https://isolated-test.example.invalid',url=origin+'/api/account/support';
const command={clientRequestId,topic:'order',message:'Synthetic test case description'},receipt={clientRequestId,caseId,topic:'order',createdAt:'2026-12-25T12:00:00.123456+00:00'},received={state:'received',accountId:account,...receipt},caseRow={...receipt,caseStatus:'received',caseVersion:0,latestUpdate:null},history={state:'available',accountId:account,rows:[caseRow]},empty={...history,rows:[]};
const eventId='80000000-0000-4000-8000-000000000005',updateMessage='Support review: <literal text> only',updatedAt='2026-12-25T13:00:00.123456+00:00',updatedCase={...caseRow,caseVersion:1,caseStatus:'escalated',latestUpdate:{message:updateMessage,updatedAt}},updatedHistory={...history,rows:[updatedCase]};
const auth={state:'authenticated',user:{id:account}},getIdentity=async()=>({userId:account,accessToken:'synthetic.header.signature'});
const get=(query='',actor=account)=>new Request(url+query,{headers:actor?{'x-vetit-expected-user':actor}:{}});
const post=(body=command,headers={},query='')=>new Request(url+query,{method:'POST',headers:{'content-type':'application/json','x-vetit-expected-user':account,origin,...headers},body:JSON.stringify(body)});
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('default-off exact Test scope, strictly bounded plain text, private minimal receipt projection',()=>{
 assert.equal(mod.supportEnabled(TEST_SUPABASE_ORIGIN,'true'),true);
 for(const u of [undefined,'https://vetit.online','https://other.invalid'])assert.equal(mod.supportEnabled(u,'true'),false);
 assert.equal(mod.supportEnabled(TEST_SUPABASE_ORIGIN,'false'),false);assert.equal(mod.nativeSupportEnabled(TEST_SUPABASE_ORIGIN,'true','a'.repeat(40)),true);assert.equal(mod.nativeSupportEnabled(TEST_SUPABASE_ORIGIN,'true',undefined),false);
 assert.deepEqual(supportCommand(command),command);
 for(const invalid of [{...command,accountId:other},{...command,topic:'arbitrary'},{...command,message:'short'},{...command,message:'x'.repeat(501)},{...command,message:'control\nchar text'},{...command,message:' '+command.message},{...command,clientRequestId:'bad'}])assert.throws(()=>supportCommand(invalid));
 assert.deepEqual(normalizeSupportHistory({...history,rows:[{...caseRow,message:'PRIVATE',email:'PRIVATE'}]},account),history);
 assert.throws(()=>normalizeSupportHistory(history,other));assert.throws(()=>normalizeSupportHistory({...history,rows:[caseRow,caseRow]},account));
 const q={caseId,accountId:account,topic:'order',createdAt:receipt.createdAt,message:command.message,caseStatus:'received',latestUpdate:null,assignment:{version:0,ownership:'unassigned'}};
 assert.deepEqual(normalizeSupportQueue({state:'available',rows:[{...q,email:'PRIVATE',clientRequestId}],more:false}),{rows:[q],more:false});
 assert.throws(()=>normalizeSupportQueue({state:'available',rows:[q,q],more:false}));
 assert.deepEqual(supportCursor(new URLSearchParams({afterAt:q.createdAt,afterId:caseId})),{p_after_at:q.createdAt,p_after_id:caseId,p_view:'active'});
 assert.throws(()=>supportCursor(new URLSearchParams({afterId:caseId})));
});
test('API rejects disabled, wrong account, injected scope, oversized and cross-origin requests before RPC',async()=>{
 let calls=0;const invoke=async()=>{calls++;return{data:received,error:null};};
 for(const [req,user,enabled,status] of [[get(),auth,false,503],[get(),{state:'unauthenticated'},true,401],[get('',other),auth,true,401],[get('?caseId='+caseId),auth,true,400],[post({...command,accountId:other}),auth,true,400],[post({...command,message:'x'.repeat(5000)}),auth,true,413],[post(command,{origin:'https://other.invalid'}),auth,true,403],[post(command,{'sec-fetch-site':'cross-site'}),auth,true,403],[post(command,{'content-type':'text/plain'}),auth,true,415]]){
  const r=await supportResponse(req,user,enabled,invoke);assert.equal(r.status,status);assert.equal(r.headers.get('cache-control'),'private, no-store');
 }
 assert.equal(calls,0);
 const res=await supportResponse(post(),auth,true,async c=>{assert.deepEqual(c,command);return{data:{...received,message:command.message,email:'PRIVATE'},error:null};});
 assert.deepEqual(await res.json(),{apiVersion:1,...received});
 assert.equal((await supportResponse(post(),auth,true,async()=>({data:{...received,clientRequestId:other}}))).status,503);
 assert.equal((await supportResponse(post(),auth,true,async()=>({data:{state:'limited'}}))).status,429);
 assert.equal((await supportResponse(post(),auth,true,async()=>({data:{state:'conflict'}}))).status,409);
 assert.equal((await supportResponse(get(),auth,true,async()=>({data:{...history,accountId:other}}))).status,503);
});
test('client exact endpoint, private bearer and scope; no message echoed in receipt',async()=>{
 const options={baseUrl:origin,expectedUserId:account,accessToken:'synthetic.header.signature',fetchImpl:async(u,init)=>{
  assert.equal(u,url);assert.equal(init.cache,'no-store');assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.headers['x-vetit-expected-user'],account);
  if(init.method==='POST')assert.deepEqual(JSON.parse(init.body),command);
  return Response.json({apiVersion:1,...(init.method==='POST'?{...received,message:command.message}:history)});
 }};
 assert.deepEqual(await requestSupport(options),history);assert.deepEqual(await requestSupport({...options,command}),received);
 await assert.rejects(requestSupport({...options,baseUrl:'https://vetit.online'}));
 await assert.rejects(requestSupport({...options,command,fetchImpl:async()=>Response.json({apiVersion:1,...received,accountId:other})}));
});
test('workspace requires explicit confirmation; idempotent retry after uncertain readback, clears private state',async()=>{
 const states=[],calls=[];let rows=empty,fail=true,ids=0;
 const host=createSupportWorkspace({baseUrl:origin,getIdentity,requestId:()=>{ids++;return clientRequestId;},render:s=>states.push(s),request:async options=>{
  calls.push(options);if(options.command){assert.deepEqual(options.command,command);if(fail)throw Error();rows=history;return received;}return rows;
 }});
 await host.submit('order',command.message,true);assert.equal(calls.length,0);await host.load();await host.submit('order',command.message,false);assert.equal(calls.length,1);
 await Promise.all([host.submit('order',command.message,true),host.submit('order',command.message,true)]);assert.equal(calls.length,2);assert.equal(states.at(-1).phase,'uncertain');
 await host.retry();assert.equal(calls.length,2);await host.load();assert.equal(states.at(-1).retry,true);
 fail=false;await host.retry();assert.equal(ids,1);assert.deepEqual(states.at(-1),{phase:'ready',rows:[caseRow],retry:false,limited:false});
 host.clear();assert.equal(states.at(-1).phase,'idle');host.dispose();
});
test('receipt mismatch, identity change, rate limited and late response paths fail safely',async()=>{
 let current=account;const states=[],host=createSupportWorkspace({baseUrl:origin,getIdentity:async()=>({userId:current}),requestId:()=>clientRequestId,render:s=>states.push(s),request:async o=>o.command?received:empty});
 await host.load();await host.submit('order',command.message,true);assert.equal(states.at(-1).phase,'uncertain');
 current=other;await host.load();assert.equal(states.at(-1).phase,'uncertain');host.dispose();
 const limitedStates=[],limited=createSupportWorkspace({baseUrl:origin,getIdentity,requestId:()=>clientRequestId,render:s=>limitedStates.push(s),request:async o=>o.command?{state:'limited'}:empty});
 await limited.load();await limited.submit('order',command.message,true);assert.equal(limitedStates.at(-1).limited,true);assert.equal(limitedStates.at(-1).retry,false);limited.dispose();
 let release;const lateStates=[],late=createSupportWorkspace({baseUrl:origin,getIdentity,requestId:()=>clientRequestId,render:s=>lateStates.push(s),request:async()=>new Promise(r=>{release=r;})});
 const pending=late.load();await drainNativeTasks();late.clear();release(history);await pending;assert.equal(lateStates.at(-1).phase,'idle');late.dispose();
});
for(const platform of ['ios','android'])test('actual native support screen submits explicit verified case and clears private history '+platform,async()=>{
 let cases=empty,calls=0;const session={snapshot:()=>({userId:account}),getSession:getIdentity,subscribe:()=>()=>{}};
 const ui=mountNativeComponent('NativeSupport.tsx','NativeSupport',{session,apiBaseUrl:origin,testApiOrigin:origin,requestId:()=>clientRequestId},{
 '../../src/lib/support/intake.js':{...mod,createSupportWorkspace:o=>createSupportWorkspace({...o,request:async input=>{calls++;if(input.command){assert.deepEqual(input.command,command);cases=history;return received;}return cases;}})}
 },{Platform:{OS:platform}});
 await drainNativeTasks();ui.render();assert.equal(ui.button('Submit support request').props.disabled,true);
 ui.button('Orders').props.onPress();ui.render();ui.input(mod.supportCopy('en').message,command.message);
 assert.equal(ui.button('Submit support request').props.disabled,true);
 ui.button('☐ I have checked my description for sensitive information.').props.onPress();ui.render();assert.equal(ui.button('Submit support request').props.disabled,false);
 ui.button('Submit support request').props.onPress();await drainNativeTasks();ui.render();assert.equal(calls,3);assert.match(ui.text(),new RegExp(caseId));
 cases=updatedHistory;ui.button('Check recent requests').props.onPress();await drainNativeTasks();ui.render();assert.match(ui.text(),/Referred for further review/);assert.ok(ui.text().includes(updateMessage));assert.doesNotMatch(ui.text(),new RegExp(eventId));
 ui.appState('background');assert.doesNotMatch(ui.text(),new RegExp(caseId));assert.ok(!ui.text().includes(updateMessage));ui.unmount();
});
test('actual browser support script verifies then renders plain-text receipt and clears on background',async()=>{
 const source=read('src/pages/support.astro'),compiled=ts.transpileModule(source.match(/<script>([\s\S]*?)<\/script>/)[1],{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const elements=new Map(['workspace','status','history','form','topic','message','confirm','submit','retry','refresh'].map(id=>['support-'+id,{textContent:'',value:'',checked:false,hidden:false,disabled:false,children:[],handlers:{},replaceChildren(){this.children=[];},append(v){this.children.push(v);},addEventListener(name,fn){this.handlers[name]=fn;}}]));
 for(const id of ['parcel-support-status','parcel-support-verify'])elements.set(id,{textContent:'',hidden:true,disabled:false,handlers:{},addEventListener(name,fn){this.handlers[name]=fn;}});
 const events={},document={hidden:false,getElementById:id=>elements.get(id),createElement:()=>({textContent:'',value:''}),addEventListener(name,fn){events[name]=fn;}},window={addEventListener(name,fn){events[name]=fn;}},location={origin,hash:''};
 let cases=empty,calls=0;
 const injected={...mod,createSupportWorkspace:o=>createSupportWorkspace({...o,getIdentity,request:async input=>{calls++;if(input.command){if(input.command.action==='followup'){assert.deepEqual(input.command,followCommand);cases=followedHistory;return followedResult;}assert.deepEqual(input.command,command);cases=history;return received;}return cases;}})};
 const parcelContext=await import('../src/lib/support/parcel-context.js');
 new Function('require','exports','document','window','location','crypto','fetch',compiled)(name=>name.includes('parcel-context')?parcelContext:injected,{},document,window,location,{randomUUID:()=>clientRequestId},()=>{throw Error('unexpected fetch');});
 await drainNativeTasks();const topic=elements.get('support-topic'),message=elements.get('support-message'),confirm=elements.get('support-confirm'),form=elements.get('support-form'),button=elements.get('support-submit'),list=elements.get('support-history');
 assert.equal(button.disabled,true);topic.value='order';message.value=command.message;form.handlers.input();assert.equal(button.disabled,true);confirm.checked=true;form.handlers.change();assert.equal(button.disabled,false);
 form.handlers.submit({preventDefault(){}});await drainNativeTasks();assert.equal(calls,3);assert.match(list.children[0].textContent,new RegExp(caseId));assert.doesNotMatch(list.children[0].textContent,/Synthetic test case description/);
 cases=updatedHistory;elements.get('support-refresh').handlers.click();await drainNativeTasks();assert.match(list.children[0].textContent,/Referred for further review/);assert.ok(list.children[0].textContent.includes(updateMessage));assert.doesNotMatch(list.children[0].textContent,new RegExp(eventId));
 topic.value='case:'+caseId;message.value=replyMessage;confirm.checked=true;form.handlers.change();assert.equal(button.disabled,false);assert.equal(button.textContent,'Send follow-up');form.handlers.submit({preventDefault(){}});await drainNativeTasks();assert.match(list.children[0].textContent,/Customer follow-up received/);assert.ok(list.children[0].textContent.includes(replyMessage));
 document.hidden=true;events.visibilitychange();assert.equal(list.children.length,0);
 assert.match(read('src/pages/admin/support-requests.astro'),/\{row\.message\}/);assert.doesNotMatch(read('src/pages/admin/support-requests.astro'),/set:html/);
});

test('actual support route and native gateway independently verify the owner before proposed RPC',async()=>{
 const source=read('src/pages/api/account/support.ts').replaceAll('import.meta.env','env'),compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const env={PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_SUPPORT_INTAKE:'true'},exports={},db={};let verified=0,rpcs=0,enabledAuth=true;
 const deps={
  '../../../lib/support/intake.js':mod,
  '../../../lib/supabase/api-auth':{authenticateApiRequest:async request=>{verified++;assert.match(request.headers.get('authorization'),/^Bearer /);return enabledAuth?{...auth,supabase:db}:{state:'unauthenticated'};}},
  '../../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async (client,name,args)=>{rpcs++;assert.equal(client,db);if(name==='vetit_submit_support_case'){assert.deepEqual(args,{p_client_request_id:clientRequestId,p_topic:command.topic,p_message:command.message});return{data:received,error:null};}if(name==='vetit_followup_support_case'){assert.deepEqual(args,{p_case_id:caseId,p_expected_version:1,p_message:replyMessage});return{data:followedResult,error:null};}assert.equal(name,'vetit_my_support_cases');assert.deepEqual(args,{});return{data:history,error:null};}}
 };
 new Function('require','exports','env',compiled)(name=>{assert.ok(deps[name]);return deps[name];},exports,env);
 const fetchImpl=async(target,init)=>{const req=new Request(target,init);return nativeTestApiRejection(req)??exports[req.method]({request:req,cookies:{}});};
 const options={baseUrl:origin,expectedUserId:account,accessToken:'synthetic.header.signature',fetchImpl};
 assert.deepEqual(await requestSupport(options),history);assert.deepEqual(await requestSupport({...options,command}),received);assert.equal(verified,2);assert.equal(rpcs,2);
 assert.deepEqual(await requestSupport({...options,command:followCommand}),followedResult);assert.equal(verified,3);assert.equal(rpcs,3);
 enabledAuth=false;await assert.rejects(requestSupport({...options,command:followCommand}));assert.equal(verified,4);assert.equal(rpcs,3);
 env.VETIT_TEST_SUPPORT_INTAKE='false';await assert.rejects(requestSupport(options));assert.equal(verified,4);assert.equal(rpcs,3);
});

test('customer history projects latest status and plain-text reply without staff identity or event token; malformed status fails closed',()=>{
 const input={...updatedCase,latestUpdate:{...updatedCase.latestUpdate,eventId,staffId:other,email:'PRIVATE'}};
 assert.deepEqual(normalizeSupportHistory({...history,rows:[input]},account),updatedHistory);
 assert.throws(()=>normalizeSupportHistory({...history,rows:[{...caseRow,caseStatus:'resolved'}]},account));
 assert.throws(()=>normalizeSupportHistory({...history,rows:[{...caseRow,latestUpdate:{message:updateMessage,updatedAt}}]},account));
 assert.throws(()=>normalizeSupportHistory({...history,rows:[{...updatedCase,caseStatus:'paid'}]},account));
 assert.deepEqual(mod.supportTransitions('received'),['acknowledged','escalated']);assert.deepEqual(mod.supportTransitions('acknowledged'),['escalated','resolved']);assert.deepEqual(mod.supportTransitions('escalated'),['resolved']);assert.deepEqual(mod.supportTransitions('resolved'),[]);assert.deepEqual(mod.supportTransitions('reopened'),['acknowledged','escalated']);assert.equal(mod.supportFollowupAllowed('resolved'),true);assert.equal(mod.supportFollowupAllowed('customer_replied'),false);
 const row={caseId,accountId:account,topic:'order',message:command.message,createdAt:receipt.createdAt,caseStatus:'escalated',latestUpdate:{message:updateMessage,updatedAt,eventId},assignment:{version:1,ownership:'mine'}};
 assert.deepEqual(normalizeSupportQueue({state:'available',rows:[{...row,latestUpdate:{...row.latestUpdate,staffId:other}}],more:false}),{rows:[row],more:false});
 assert.deepEqual(supportCursor(new URLSearchParams('view=resolved')),{p_after_at:null,p_after_id:null,p_view:'resolved'});
 for(const query of ['view=other','view=active&view=resolved','view=resolved&afterId='+caseId,'view=resolved&afterId='+caseId+'&afterId='+caseId])assert.throws(()=>supportCursor(new URLSearchParams(query)));
});
const staffAuth={state:'authenticated',user:{id:other,app_metadata:{vetit_admin:true}}};
const staffBody={caseId,expectedActor:other,assignmentVersion:'1',previousEventId:'',status:'escalated',message:updateMessage,confirmed:'yes'};
const staffForm=(body=staffBody,headers={},query='')=>new Request(origin+'/admin/support-requests'+query,{method:'POST',headers:{origin,'content-type':'application/x-www-form-urlencoded',...headers},body:new URLSearchParams(body)});
const updatedResponse={state:'updated',caseId,previousEventId:null,assignmentVersion:1,caseStatus:'escalated',latestUpdate:{eventId,updatedAt,message:updateMessage}};
test('staff form denies missing role, cross-site, stale actor, invalid note and injected fields before RPC',async()=>{
 let calls=0;const invoke=async()=>{calls++;return{data:updatedResponse,error:null};};
 for(const [req,who,enabled,status] of [
  [staffForm(),staffAuth,false,503],[staffForm(),auth,true,403],[staffForm(),{state:'authenticated',user:{id:other,user_metadata:{vetit_admin:true}}},true,403],
  [staffForm(staffBody,{origin:'https://other.invalid'}),staffAuth,true,403],[staffForm(staffBody,{'sec-fetch-site':'cross-site'}),staffAuth,true,403],
  [staffForm({...staffBody,expectedActor:account}),staffAuth,true,401],[staffForm({...staffBody,confirmed:'no'}),staffAuth,true,400],
  [staffForm({...staffBody,status:'refund'}),staffAuth,true,400],[staffForm({...staffBody,message:'x'.repeat(501)}),staffAuth,true,400],
  [staffForm({...staffBody,message:'short'}),staffAuth,true,400],[staffForm({...staffBody,message:'x'.repeat(9000)}),staffAuth,true,400],[staffForm({...staffBody,accountId:account}),staffAuth,true,400],[staffForm(staffBody,{},'?view=resolved'),staffAuth,true,400],
  [staffForm({...staffBody,assignmentVersion:'0'}),staffAuth,true,400],[staffForm({...staffBody,assignmentVersion:'01'}),staffAuth,true,400],[staffForm({...staffBody,previousEventId:'bad'}),staffAuth,true,400]])assert.equal((await mod.reviewSupportForm(req,who,enabled,readBoundedBody,invoke)).status,status);
 assert.equal(calls,0);
 const outcome=await mod.reviewSupportForm(staffForm(),staffAuth,true,readBoundedBody,async args=>{assert.deepEqual(args,{p_case_id:caseId,p_previous_event_id:null,p_status:'escalated',p_message:updateMessage,p_assignment_version:1});return{data:updatedResponse,error:null};});
 assert.deepEqual(outcome,{status:200,state:'updated',view:'active'});
 for(const data of [{...updatedResponse,assignmentVersion:2},{...updatedResponse,caseId:account},{...updatedResponse,previousEventId:eventId},{...updatedResponse,latestUpdate:{...updatedResponse.latestUpdate,message:'Wrong customer reply'}},{...updatedResponse,caseStatus:'resolved'}])assert.equal((await mod.reviewSupportForm(staffForm(),staffAuth,true,readBoundedBody,async()=>({data}))).status,503);
 for(const state of ['stale','assigned_elsewhere','assignment_required'])assert.equal((await mod.reviewSupportForm(staffForm(),staffAuth,true,readBoundedBody,async()=>({data:{state}}))).status,409);
 assert.equal((await mod.reviewSupportForm(staffForm(),staffAuth,true,readBoundedBody,async()=>({data:{state:'restricted'}}))).status,403);
});
test('actual admin support route uses verified role and compare-and-append token, redirects only after validated update',async()=>{
 const source=read('src/pages/admin/support-requests.astro'),code=source.match(/^---\n([\s\S]*?)\n---/)[1].replaceAll('import.meta.env','env');
 const compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const run=async(req,who=staffAuth,enabled=true,data=updatedResponse)=>{
  let writes=0,reads=0,verifications=0;const db={},headers=new Map(),Astro={request:req,url:new URL(req.url),cookies:{},response:{status:200,headers:{set:(k,v)=>headers.set(k,v)}},redirect:(path,status)=>({path,status})};
  const deps={'../../lib/support/intake.js':mod,'../../lib/api/read-bounded-body':{readBoundedBody},'../../lib/supabase/api-auth':{authenticateApiRequest:async()=>{verifications++;return{...who,supabase:db};}},'../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async(client,name,args)=>{assert.equal(client,db);if(name==='vetit_staff_update_support_case'){writes++;assert.deepEqual(args,{p_case_id:caseId,p_previous_event_id:null,p_status:'escalated',p_message:updateMessage,p_assignment_version:1});return{data,error:null};}reads++;assert.equal(name,'vetit_admin_support_queue');assert.equal(args.p_view,'active');return{data:{state:'available',rows:[],more:false},error:null};}}};
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  const result=await new AsyncFunction('require','exports','Astro','env',compiled+';return {queue,submissionUnconfirmed};')(name=>deps[name]??{}, {},Astro,{PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_SUPPORT_INTAKE:enabled?'true':'false'});
  assert.equal(headers.get('Cache-Control'),'private, no-store');assert.equal(headers.get('X-Robots-Tag'),'noindex, nofollow');
  return{result,status:Astro.response.status,writes,reads,verifications};
 };
 assert.deepEqual(await run(staffForm()),{result:{path:'/admin/support-requests',status:303},status:200,writes:1,reads:0,verifications:1});
 const stale=await run(staffForm(),staffAuth,true,{state:'stale'});assert.equal(stale.status,409);assert.equal(stale.result.submissionUnconfirmed,true);assert.equal(stale.writes,1);
 const denied=await run(staffForm(),auth);assert.equal(denied.status,403);assert.equal(denied.writes,0);assert.equal(denied.reads,0);
 const disabled=await run(staffForm(),staffAuth,false);assert.equal(disabled.status,404);assert.equal(disabled.verifications,0);
 assert.match(source,/name="previousEventId"/);assert.match(source,/name="confirmed"/);assert.doesNotMatch(source,/set:html/);
});

const replyMessage='Synthetic customer follow-up text',followCommand={action:'followup',caseId,expectedVersion:1,message:replyMessage},followedCase={...updatedCase,caseVersion:2,caseStatus:'customer_replied',latestUpdate:{message:replyMessage,updatedAt}},followedHistory={...history,rows:[followedCase]},followedResult={state:'updated',accountId:account,caseId,caseVersion:2,caseStatus:'customer_replied',latestUpdate:followedCase.latestUpdate};
test('customer follow-up API binds exact owner and version, projects no event or actor, rejects stale and forged status',async()=>{
 let calls=0;const rpc=async c=>{calls++;assert.deepEqual(c,followCommand);return{data:{...followedResult,latestUpdate:{...followedResult.latestUpdate,eventId,actorId:other}},error:null};};
 assert.deepEqual(await (await supportResponse(post(followCommand),auth,true,rpc)).json(),{apiVersion:1,...followedResult});
 for(const invalid of [{...followCommand,expectedVersion:0},{...followCommand,expectedVersion:1.5},{...followCommand,caseId:'bad'},{...followCommand,status:'resolved'},{...followCommand,accountId:other},{...followCommand,message:'short'}])assert.equal((await supportResponse(post(invalid),auth,true,rpc)).status,400);
 assert.equal(calls,1);
 for(const data of [{...followedResult,accountId:other},{...followedResult,caseVersion:3},{...followedResult,caseStatus:'resolved'},{...followedResult,latestUpdate:{...followedResult.latestUpdate,message:'Wrong reply text'}}])assert.equal((await supportResponse(post(followCommand),auth,true,async()=>({data}))).status,503);
 assert.equal((await supportResponse(post(followCommand),auth,true,async()=>({data:{state:'stale'}}))).status,409);
 assert.equal((await supportResponse(post(followCommand),auth,true,async()=>({data:{state:'not_found'}}))).status,404);
});
test('customer workspace follows only a loaded eligible case and handles uncertain same-version retry without stale replay',async()=>{
 let cases=updatedHistory,calls=[],states=[],fail=true;
 const h=createSupportWorkspace({baseUrl:origin,getIdentity,requestId:()=>clientRequestId,render:s=>states.push(s),request:async o=>{calls.push(o);if(o.command){assert.deepEqual(o.command,followCommand);if(fail)throw Error();cases=followedHistory;return followedResult;}return cases;}});
 await h.followup(caseId,replyMessage,true);assert.equal(calls.length,0);await h.load();await h.followup(other,replyMessage,true);await h.followup(caseId,replyMessage,false);assert.equal(calls.length,1);
 await Promise.all([h.followup(caseId,replyMessage,true),h.followup(caseId,replyMessage,true)]);assert.equal(calls.length,2);assert.equal(states.at(-1).phase,'uncertain');
 await h.retry();assert.equal(calls.length,2);await h.load();assert.equal(states.at(-1).retry,true);
 fail=false;await h.retry();assert.deepEqual(states.at(-1),{phase:'ready',rows:[followedCase],retry:false,limited:false});const count=calls.length;await h.followup(caseId,replyMessage,true);assert.equal(calls.length,count);h.dispose();
});
test('ambiguous follow-up clears retry on newer case version rather than replaying a stale action',async()=>{
 let cases=updatedHistory,states=[],writes=0;
 const h=createSupportWorkspace({baseUrl:origin,getIdentity,requestId:()=>clientRequestId,render:s=>states.push(s),request:async o=>{if(o.command){writes++;throw Error();}return cases;}});
 await h.load();await h.followup(caseId,replyMessage,true);assert.equal(states.at(-1).phase,'uncertain');
 cases={...history,rows:[{...updatedCase,caseVersion:3,caseStatus:'resolved'}]};await h.load();assert.equal(states.at(-1).retry,false);await h.retry();assert.equal(writes,1);h.dispose();
});
for(const platform of ['ios','android'])test('native customer can reopen resolved case with explicit current version '+platform,async()=>{
 const resolvedCase={...updatedCase,caseStatus:'resolved'},reopenCase={...followedCase,caseStatus:'reopened'},reopenResult={...followedResult,caseStatus:'reopened'};let cases={...history,rows:[resolvedCase]},writes=0;
 const session={snapshot:()=>({userId:account}),getSession:getIdentity,subscribe:()=>()=>{}};
 const ui=mountNativeComponent('NativeSupport.tsx','NativeSupport',{session,apiBaseUrl:origin,testApiOrigin:origin,requestId:()=>clientRequestId},{'../../src/lib/support/intake.js':{...mod,createSupportWorkspace:o=>createSupportWorkspace({...o,request:async input=>{if(input.command){writes++;assert.deepEqual(input.command,followCommand);cases={...history,rows:[reopenCase]};return reopenResult;}return cases;}})}},{Platform:{OS:platform}});
 await drainNativeTasks();ui.render();ui.button('Select case to reopen').props.onPress();ui.render();ui.input(mod.supportCopy('en').message,replyMessage);
 assert.equal(ui.button('Reopen case').props.disabled,true);ui.button('☐ I have checked my description for sensitive information.').props.onPress();ui.render();assert.equal(ui.button('Reopen case').props.disabled,false);
 ui.button('Reopen case').props.onPress();await drainNativeTasks();ui.render();assert.equal(writes,1);assert.match(ui.text(),/Reopened — awaiting review/);assert.ok(ui.text().includes(replyMessage));assert.equal(ui.button('Select case to reopen'),undefined);ui.unmount();
});

const assignmentBody={action:'claim',caseId,expectedActor:other,expectedAssignmentVersion:'0',reason:'',confirmed:'yes'};
const assignmentForm=(body=assignmentBody,headers={},query='')=>new Request(origin+'/admin/support-case'+query,{method:'POST',headers:{origin,'content-type':'application/x-www-form-urlencoded',...headers},body:new URLSearchParams(body)});
const claimReceipt={state:'updated',caseId,actorId:other,previousVersion:0,action:'claim',assignment:{version:1,ownership:'mine'}};
const supervisorAuth={...staffAuth,user:{...staffAuth.user,app_metadata:{vetit_admin:true,vetit_support_supervisor:true}}};
test('assignment projection, queue scopes, and ownership actions are strict and expose no staff identifiers',()=>{
 assert.deepEqual(mod.normalizeSupportAssignment({version:2,ownership:'other',actorId:other,assignee:other,reason:'PRIVATE'}),{version:2,ownership:'other'});
 for(const value of [null,{version:0,ownership:'mine'},{version:-1,ownership:'unassigned'},{version:'1',ownership:'mine'},{version:2,ownership:'unknown'},{version:2147483648,ownership:'other'}])assert.throws(()=>mod.normalizeSupportAssignment(value));
 for(const view of mod.SUPPORT_QUEUE_VIEWS)assert.deepEqual(supportCursor(new URLSearchParams({view,afterAt:receipt.createdAt,afterId:caseId})),{p_after_at:receipt.createdAt,p_after_id:caseId,p_view:view});
 assert.equal(mod.supportAssignmentAction({version:0,ownership:'unassigned'},'received',false,false),'claim');
 assert.equal(mod.supportAssignmentAction({version:0,ownership:'unassigned'},'resolved',false,true),null);
 assert.equal(mod.supportAssignmentAction({version:1,ownership:'mine'},'resolved',false,false),'release');
 assert.equal(mod.supportAssignmentAction({version:1,ownership:'other'},'escalated',false,false),null);
 assert.equal(mod.supportAssignmentAction({version:1,ownership:'other'},'escalated',false,true),'supervisor_release');
 assert.equal(mod.supportAssignmentAction({version:0,ownership:'unassigned'},'received',true,true),null);
 assert.equal(mod.supportAssignmentLabel({version:1,ownership:'other'}),'Assigned to another staff member');
});
test('staff assignment form requires verified admin, same-origin, actor, explicit confirmation and exact version; rejects arbitrary assignees',async()=>{
 let calls=0;const invoke=async()=>{calls++;return{data:claimReceipt,error:null};};
 for(const [req,who,enabled,status] of [
  [assignmentForm(),staffAuth,false,503],[assignmentForm(),auth,true,403],
  [assignmentForm(),{state:'authenticated',user:{id:other,user_metadata:{vetit_admin:true,vetit_support_supervisor:true}}},true,403],
  [assignmentForm(assignmentBody,{origin:'https://other.invalid'}),staffAuth,true,403],
  [assignmentForm(assignmentBody,{'sec-fetch-site':'cross-site'}),staffAuth,true,403],
  [assignmentForm({...assignmentBody,expectedActor:account}),staffAuth,true,401],
  [assignmentForm({...assignmentBody,confirmed:'no'}),staffAuth,true,400],
  [assignmentForm({...assignmentBody,action:'transfer',assignee:account}),staffAuth,true,400],
  [assignmentForm({...assignmentBody,assignee:account}),staffAuth,true,400],
  [assignmentForm({...assignmentBody,expectedAssignmentVersion:'01'}),staffAuth,true,400],
  [assignmentForm({...assignmentBody,expectedAssignmentVersion:'-1'}),staffAuth,true,400],
  [assignmentForm({...assignmentBody,expectedAssignmentVersion:'2147483647'}),staffAuth,true,400],
  [assignmentForm({...assignmentBody,reason:'Synthetic reason'}),staffAuth,true,400],
  [assignmentForm({...assignmentBody,action:'supervisor_release',reason:'Synthetic handoff reason'}),staffAuth,true,403],
  [assignmentForm({...assignmentBody,action:'supervisor_release',reason:'short'}),supervisorAuth,true,400],
  [assignmentForm(assignmentBody,{},'?view=case'),staffAuth,true,400],
  [assignmentForm(assignmentBody,{'content-type':'text/plain'}),staffAuth,true,415],
 ])assert.equal((await mod.reviewSupportAssignmentForm(req,who,enabled,readBoundedBody,invoke)).status,status);
 assert.equal(calls,0);
 assert.deepEqual(await mod.reviewSupportAssignmentForm(assignmentForm(),staffAuth,true,readBoundedBody,async args=>{
  assert.deepEqual(args,{p_case_id:caseId,p_expected_assignment_version:0,p_action:'claim',p_reason:null});return{data:claimReceipt,error:null};
 }),{status:200,state:'updated',caseId});
 for(const state of ['stale','assigned','invalid_transition'])assert.equal((await mod.reviewSupportAssignmentForm(assignmentForm(),staffAuth,true,readBoundedBody,async()=>({data:{state}}))).status,409);
 for(const data of [{...claimReceipt,actorId:account},{...claimReceipt,caseId:account},{...claimReceipt,previousVersion:1},{...claimReceipt,assignment:{version:2,ownership:'mine'}},{...claimReceipt,assignment:{version:1,ownership:'unassigned'}},{...claimReceipt,action:'release'}])assert.equal((await mod.reviewSupportAssignmentForm(assignmentForm(),staffAuth,true,readBoundedBody,async()=>({data}))).status,503);
 assert.equal(nativeTestApiRejection(new Request(origin+'/admin/support-case',{method:'POST',headers:{authorization:'Bearer synthetic.header.signature'}})).status,404);
});
test('release requires the same checked assignment version and supervisor reason is accepted only with trusted claim',async()=>{
 for(const [action,reason,who] of [['release','',staffAuth],['supervisor_release','Synthetic supervisor handoff',supervisorAuth]]){
  const body={...assignmentBody,action,reason,expectedAssignmentVersion:'5'};
  const response={...claimReceipt,previousVersion:5,action,assignment:{version:6,ownership:'unassigned'}};
  const result=await mod.reviewSupportAssignmentForm(assignmentForm(body),who,true,readBoundedBody,async args=>{
   assert.deepEqual(args,{p_case_id:caseId,p_expected_assignment_version:5,p_action:action,p_reason:reason||null});return{data:response,error:null};
  });assert.deepEqual(result,{status:200,state:'updated',caseId});
 }
});
test('actual admin case route redirects only after a verified claim and does not expose forms without ownership authority',async()=>{
 const source=read('src/pages/admin/support-case.astro'),code=source.match(/^---\n([\s\S]*?)\n---/)[1].replaceAll('import.meta.env','env');
 const compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const historyLib=await import('../src/lib/support/history.js');
 const detail={state:'available',accountId:account,caseId,topic:'order',createdAt:receipt.createdAt,caseVersion:0,caseStatus:'received',initialMessage:command.message,events:[],more:false};
 const run=async(req,who=staffAuth,enabled=true,data=claimReceipt,assignment={version:0,ownership:'unassigned'})=>{
  let writes=0,reads=0,verifications=0;const db={},headers=new Map(),Astro={request:req,url:new URL(req.url),cookies:{},response:{status:200,headers:{set:(k,v)=>headers.set(k,v)}},redirect:(path,status)=>({path,status})};
  const deps={'../../lib/support/intake.js':mod,'../../lib/support/history.js':historyLib,'../../lib/api/read-bounded-body':{readBoundedBody},'../../lib/supabase/api-auth':{authenticateApiRequest:async()=>{verifications++;return{...who,supabase:db};}},'../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async(client,name,args)=>{
   assert.equal(client,db);if(name==='vetit_staff_assign_support_case'){writes++;assert.deepEqual(args,{p_case_id:caseId,p_expected_assignment_version:0,p_action:'claim',p_reason:null});return{data,error:null};}
   reads++;assert.equal(name,'vetit_admin_support_case_thread');assert.deepEqual(args,{p_case_id:caseId,p_before_version:null});return{data:{...detail,assignment},error:null};
  }}};
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  const result=await new AsyncFunction('require','exports','Astro','env',compiled+';return {thread,assignment,assignmentAction,submissionUnconfirmed};')(name=>deps[name]??{}, {},Astro,{PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_SUPPORT_INTAKE:enabled?'true':'false'});
  assert.equal(headers.get('Cache-Control'),'private, no-store');assert.equal(headers.get('Referrer-Policy'),'no-referrer');
  return{result,status:Astro.response.status,writes,reads,verifications};
 };
 assert.deepEqual(await run(assignmentForm()),{result:{path:'/admin/support-case?view=case&caseId='+caseId,status:303},status:200,writes:1,reads:0,verifications:1});
 const stale=await run(assignmentForm(),staffAuth,true,{state:'stale'});assert.equal(stale.status,409);assert.equal(stale.result.submissionUnconfirmed,true);assert.equal(stale.reads,0);
 const denied=await run(assignmentForm(),auth);assert.equal(denied.status,403);assert.equal(denied.writes,0);assert.equal(denied.reads,0);
 const disabled=await run(assignmentForm(),staffAuth,false);assert.equal(disabled.status,404);assert.equal(disabled.verifications,0);
 const getCase=()=>new Request(origin+'/admin/support-case?view=case&caseId='+caseId);
 assert.equal((await run(getCase())).result.assignmentAction,'claim');
 assert.equal((await run(getCase(),staffAuth,true,claimReceipt,{version:2,ownership:'mine'})).result.assignmentAction,'release');
 assert.equal((await run(getCase(),staffAuth,true,claimReceipt,{version:2,ownership:'other'})).result.assignmentAction,null);
 assert.equal((await run(getCase(),supervisorAuth,true,claimReceipt,{version:2,ownership:'other'})).result.assignmentAction,'supervisor_release');
 const malformed=await run(getCase(),staffAuth,true,claimReceipt,{version:0,ownership:'other'});assert.equal(malformed.status,503);assert.equal(malformed.result.thread,null);
 assert.match(source,/name="expectedAssignmentVersion"/);assert.doesNotMatch(source,/set:html/);
 const queueSource=read('src/pages/admin/support-requests.astro');assert.match(queueSource,/row\.assignment\.ownership==='mine'/);assert.match(queueSource,/name="assignmentVersion"/);
});
