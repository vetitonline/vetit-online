import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import * as mod from '../src/lib/support/intake.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const {supportCommand,supportResponse,requestSupport,createSupportWorkspace,normalizeSupportQueue,normalizeSupportHistory,supportCursor}=mod;
const account='80000000-0000-4000-8000-000000000001',other='80000000-0000-4000-8000-000000000002',clientRequestId='80000000-0000-4000-8000-000000000003',caseId='80000000-0000-4000-8000-000000000004',origin='https://isolated-test.example.invalid',url=origin+'/api/account/support';
const command={clientRequestId,topic:'order',message:'Synthetic test case description'},receipt={clientRequestId,caseId,topic:'order',createdAt:'2026-12-25T12:00:00.123456+00:00'},received={state:'received',accountId:account,...receipt},history={state:'available',accountId:account,rows:[receipt]},empty={...history,rows:[]};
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
 assert.deepEqual(normalizeSupportHistory({...history,rows:[{...receipt,message:'PRIVATE',email:'PRIVATE'}]},account),history);
 assert.throws(()=>normalizeSupportHistory(history,other));assert.throws(()=>normalizeSupportHistory({...history,rows:[receipt,receipt]},account));
 const q={caseId,accountId:account,topic:'order',createdAt:receipt.createdAt,message:command.message};
 assert.deepEqual(normalizeSupportQueue({state:'available',rows:[{...q,email:'PRIVATE',clientRequestId}],more:false}),{rows:[q],more:false});
 assert.throws(()=>normalizeSupportQueue({state:'available',rows:[q,q],more:false}));
 assert.deepEqual(supportCursor(new URLSearchParams({afterAt:q.createdAt,afterId:caseId})),{p_after_at:q.createdAt,p_after_id:caseId});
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
 fail=false;await host.retry();assert.equal(ids,1);assert.deepEqual(states.at(-1),{phase:'ready',rows:[receipt],retry:false,limited:false});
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
 ui.appState('background');assert.doesNotMatch(ui.text(),new RegExp(caseId));ui.unmount();
});
test('actual browser support script verifies then renders plain-text receipt and clears on background',async()=>{
 const source=read('src/pages/support.astro'),compiled=ts.transpileModule(source.match(/<script>([\s\S]*?)<\/script>/)[1],{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const elements=new Map(['workspace','status','history','form','topic','message','confirm','submit','retry','refresh'].map(id=>['support-'+id,{textContent:'',value:'',checked:false,hidden:false,disabled:false,children:[],handlers:{},replaceChildren(){this.children=[];},append(v){this.children.push(v);},addEventListener(name,fn){this.handlers[name]=fn;}}]));
 const events={},document={hidden:false,getElementById:id=>elements.get(id),createElement:()=>({textContent:''}),addEventListener(name,fn){events[name]=fn;}},window={addEventListener(name,fn){events[name]=fn;}},location={origin};
 let cases=empty,calls=0;
 const injected={...mod,createSupportWorkspace:o=>createSupportWorkspace({...o,getIdentity,request:async input=>{calls++;if(input.command){assert.deepEqual(input.command,command);cases=history;return received;}return cases;}})};
 new Function('require','exports','document','window','location','crypto','fetch',compiled)(()=>injected,{},document,window,location,{randomUUID:()=>clientRequestId},()=>{throw Error('unexpected fetch');});
 await drainNativeTasks();const topic=elements.get('support-topic'),message=elements.get('support-message'),confirm=elements.get('support-confirm'),form=elements.get('support-form'),button=elements.get('support-submit'),list=elements.get('support-history');
 assert.equal(button.disabled,true);topic.value='order';message.value=command.message;form.handlers.input();assert.equal(button.disabled,true);confirm.checked=true;form.handlers.change();assert.equal(button.disabled,false);
 form.handlers.submit({preventDefault(){}});await drainNativeTasks();assert.equal(calls,3);assert.match(list.children[0].textContent,new RegExp(caseId));assert.doesNotMatch(list.children[0].textContent,/Synthetic test case description/);
 document.hidden=true;events.visibilitychange();assert.equal(list.children.length,0);
 assert.match(read('src/pages/admin/support-requests.astro'),/\{row\.message\}/);assert.doesNotMatch(read('src/pages/admin/support-requests.astro'),/set:html/);
});

test('actual support route and native gateway independently verify the owner before proposed RPC',async()=>{
 const source=read('src/pages/api/account/support.ts').replaceAll('import.meta.env','env'),compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const env={PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_SUPPORT_INTAKE:'true'},exports={},db={};let verified=0,rpcs=0,enabledAuth=true;
 const deps={
  '../../../lib/support/intake.js':mod,
  '../../../lib/supabase/api-auth':{authenticateApiRequest:async request=>{verified++;assert.match(request.headers.get('authorization'),/^Bearer /);return enabledAuth?{...auth,supabase:db}:{state:'unauthenticated'};}},
  '../../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async (client,name,args)=>{rpcs++;assert.equal(client,db);if(name==='vetit_submit_support_case'){assert.deepEqual(args,{p_client_request_id:clientRequestId,p_topic:command.topic,p_message:command.message});return{data:received,error:null};}assert.equal(name,'vetit_my_support_cases');assert.deepEqual(args,{});return{data:history,error:null};}}
 };
 new Function('require','exports','env',compiled)(name=>{assert.ok(deps[name]);return deps[name];},exports,env);
 const fetchImpl=async(target,init)=>{const req=new Request(target,init);return nativeTestApiRejection(req)??exports[req.method]({request:req,cookies:{}});};
 const options={baseUrl:origin,expectedUserId:account,accessToken:'synthetic.header.signature',fetchImpl};
 assert.deepEqual(await requestSupport(options),history);assert.deepEqual(await requestSupport({...options,command}),received);assert.equal(verified,2);assert.equal(rpcs,2);
 enabledAuth=false;await assert.rejects(requestSupport({...options,command}));assert.equal(verified,3);assert.equal(rpcs,2);
 env.VETIT_TEST_SUPPORT_INTAKE='false';await assert.rejects(requestSupport(options));assert.equal(verified,3);assert.equal(rpcs,2);
});
