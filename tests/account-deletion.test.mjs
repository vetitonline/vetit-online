import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as mod from '../src/lib/legal/account-deletion.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const {DELETION_CONFIRMATION,WITHDRAW_CONFIRMATION,allowTestDeletionIntake,allowNativeTestDeletionIntake,normalizeDeletionStatus,normalizeDeletionQueue,deletionCursor,deletionIntakeResponse,requestDeletionStatus,createDeletionWorkspace}=mod;
const actor='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002',requestId='10000000-0000-4000-8000-000000000003',origin='https://isolated-test.example.invalid',url=origin+'/api/account/deletion-request';
const receipt={state:'requested',accountId:actor,requestId,requestedAt:'2026-12-25T12:00:00.123456+00:00'},empty={state:'not_requested',accountId:actor};
const withdrawn={...receipt,state:'withdrawn',withdrawnAt:'2026-12-25T12:05:00.123456+00:00'},renewed={...receipt,requestId:'10000000-0000-4000-8000-000000000004',requestedAt:'2026-12-25T12:06:00.123456+00:00'};
const auth={state:'authenticated',user:{id:actor}},getIdentity=async()=>({userId:actor,accessToken:'synthetic.header.signature'});
const get=(query='',user=actor)=>new Request(url+query,{headers:user===null?{}:{'x-vetit-expected-user':user}});
const post=(body={confirmation:DELETION_CONFIRMATION},headers={},query='')=>new Request(url+query,{method:'POST',headers:{'content-type':'application/json','x-vetit-expected-user':actor,origin,...headers},body:JSON.stringify(body)});
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('deletion intake is exact Test only, returns minimal verified receipts and bounded staff page',()=>{
 assert.equal(allowTestDeletionIntake(TEST_SUPABASE_ORIGIN,'true'),true);
 for(const [u,f] of [[TEST_SUPABASE_ORIGIN,'false'],['https://vetit.online','true'],[undefined,'true'],[TEST_SUPABASE_ORIGIN,true]])assert.equal(allowTestDeletionIntake(u,f),false);
 assert.equal(allowNativeTestDeletionIntake(TEST_SUPABASE_ORIGIN,'true','a'.repeat(40)),true);assert.equal(allowNativeTestDeletionIntake(TEST_SUPABASE_ORIGIN,'true',undefined),false);
 assert.deepEqual(normalizeDeletionStatus({...receipt,email:'PRIVATE_EMAIL',state:'requested'},actor),receipt);
 assert.throws(()=>normalizeDeletionStatus({...receipt,accountId:other},actor));assert.throws(()=>normalizeDeletionStatus({...receipt,state:'deleted'},actor));assert.throws(()=>normalizeDeletionStatus({...receipt,requestedAt:'bad'},actor));
 const row={accountId:actor,requestId,requestedAt:receipt.requestedAt};
 assert.deepEqual(normalizeDeletionQueue({state:'available',rows:[{...row,email:'PRIVATE_EMAIL'}],more:false}),{rows:[row],more:false});
 assert.throws(()=>normalizeDeletionQueue({state:'available',rows:[row,row],more:false}));
 assert.throws(()=>normalizeDeletionQueue({state:'available',rows:[row],more:true}));
 assert.deepEqual(deletionCursor(new URLSearchParams()),{p_after_at:null,p_after_id:null});
 assert.deepEqual(deletionCursor(new URLSearchParams({afterAt:row.requestedAt,afterId:requestId})),{p_after_at:row.requestedAt,p_after_id:requestId});
 assert.throws(()=>deletionCursor(new URLSearchParams({afterId:requestId})));
});
test('API denies disabled, unverified account, injected subject, cross-site and unconfirmed intake before RPC',async()=>{
 let calls=0;const invoke=async()=>{calls++;return{data:receipt,error:null};};
 for(const [req,who,enabled,status] of [[get(),auth,false,503],[get(),{state:'unavailable'},true,503],[get(),{state:'unauthenticated'},true,401],[get('',other),auth,true,401],[get('',null),auth,true,401],[get('?accountId='+other),auth,true,400],
 [post({confirmation:'DELETE'}),auth,true,400],[post({confirmation:DELETION_CONFIRMATION,accountId:other}),auth,true,400],[post({confirmation:'x'.repeat(600)}),auth,true,413],[post(undefined,{'content-type':'text/plain'}),auth,true,415],[post(undefined,{origin:'https://other.invalid'}),auth,true,403],[post(undefined,{'sec-fetch-site':'cross-site'}),auth,true,403],[post(undefined,{},'?other=1'),auth,true,400],[new Request(url,{method:'DELETE',headers:{'x-vetit-expected-user':actor}}),auth,true,405]]){
  const response=await deletionIntakeResponse(req,who,enabled,invoke);assert.equal(response.status,status);assert.equal(response.headers.get('cache-control'),'private, no-store');
 }
 assert.equal(calls,0);
 const result=await deletionIntakeResponse(post(),auth,true,async action=>{assert.deepEqual(action,{kind:"request",previousRequestId:null});return{data:{...receipt,email:'PRIVATE_EMAIL'},error:null};});
 assert.equal(result.status,200);assert.deepEqual(await result.json(),{apiVersion:1,...receipt});
 assert.equal((await deletionIntakeResponse(post(),auth,true,async()=>({data:empty}))).status,503);
 assert.equal((await deletionIntakeResponse(get(),auth,true,async()=>({data:{...receipt,accountId:other}}))).status,503);
});
test('client uses exact queryless endpoint, trusted actor and no-store/redirect/error boundary',async()=>{
 const opts={baseUrl:origin,expectedUserId:actor,accessToken:'synthetic.header.signature',fetchImpl:async(target,init)=>{
  assert.equal(target,url);assert.equal(init.headers['x-vetit-expected-user'],actor);assert.equal(init.credentials,'omit');assert.equal(init.cache,'no-store');assert.equal(init.redirect,'error');
  if(init.method==='POST')assert.deepEqual(JSON.parse(init.body),{confirmation:DELETION_CONFIRMATION});else assert.equal(init.body,undefined);
  return Response.json({apiVersion:1,...(init.method==='POST'?receipt:empty)});
 }};
 assert.deepEqual(await requestDeletionStatus(opts),empty);assert.deepEqual(await requestDeletionStatus({...opts,submit:true}),receipt);
 await assert.rejects(requestDeletionStatus({...opts,baseUrl:'https://vetit.online'}));
 await assert.rejects(requestDeletionStatus({...opts,fetchImpl:async()=>Response.json({apiVersion:1,...receipt,accountId:other})}));
});
test('workspace only submits an explicitly confirmed loaded account, deduplicates taps and verifies exact readback',async()=>{
 let calls=[],states=[],present=false;
 const host=createDeletionWorkspace({baseUrl:origin,getIdentity,render:s=>states.push(s),request:async opts=>{calls.push(opts);if(opts.submit)present=true;return present?receipt:empty;}});
 await host.submit(DELETION_CONFIRMATION);assert.equal(calls.length,0);
 await host.load();assert.deepEqual(states.at(-1),{phase:'ready',value:empty});
 await host.submit('DELETE');assert.equal(calls.length,1);
 await Promise.all([host.submit(DELETION_CONFIRMATION),host.submit(DELETION_CONFIRMATION)]);
 assert.equal(calls.length,3);assert.equal(calls[1].submit,true);assert.equal(calls[2].submit,false);assert.deepEqual(states.at(-1),{phase:'ready',value:receipt});
 await host.submit(DELETION_CONFIRMATION);assert.equal(calls.length,3);
 host.clear();assert.equal(states.at(-1).phase,'idle');host.dispose();
});
test('uncertain requests require explicit status refresh; account switch and late results never leak or re-submit',async()=>{
 for(const failure of ['network','readback','account']){
  let calls=[],states=[],checks=0;
  const host=createDeletionWorkspace({baseUrl:origin,getIdentity:async()=>({userId:failure==='account'&&++checks>=4?other:actor,accessToken:'synthetic.header.signature'}),render:s=>states.push(s),request:async opts=>{calls.push(opts);if(calls.length===1)return empty;if(opts.submit){if(failure==='network')throw Error();return receipt;}return {...receipt,requestId:other};}});
  await host.load();await host.submit(DELETION_CONFIRMATION);assert.equal(states.at(-1).phase,'uncertain');const count=calls.length;await host.submit(DELETION_CONFIRMATION);assert.equal(calls.length,count);host.dispose();
 }
 let release;const states=[],host=createDeletionWorkspace({baseUrl:origin,getIdentity,render:s=>states.push(s),request:async()=>new Promise(r=>{release=r;})});const pending=host.load();await drainNativeTasks();host.clear();release(receipt);await pending;assert.equal(states.at(-1).phase,'idle');host.dispose();
});
for(const platform of ['ios','android'])test('actual native component requires exact confirmation and clears private receipt on background '+platform,async()=>{
 let calls=0,current=empty;const session={snapshot:()=>({userId:actor}),getSession:getIdentity,subscribe:()=>()=>{}};
 const ui=mountNativeComponent('NativeAccountDeletion.tsx','NativeAccountDeletion',{session,apiBaseUrl:origin,testApiOrigin:origin},{
  '../../src/lib/legal/account-deletion.js':{...mod,createDeletionWorkspace:opts=>createDeletionWorkspace({...opts,request:async input=>{calls++;if(input.withdrawRequestId){assert.equal(input.withdrawRequestId,receipt.requestId);current=withdrawn;}else if(input.submit){if(current.state==='withdrawn'){assert.equal(input.previousRequestId,receipt.requestId);current=renewed;}else current=receipt;}return current;}})}
 },{Platform:{OS:platform}});
 await drainNativeTasks();ui.render();assert.equal(ui.button('Submit account deletion request').props.disabled,true);
 ui.input(mod.deletionCopy('en').confirmation,'DELETE');assert.equal(ui.button('Submit account deletion request').props.disabled,true);
 ui.input(mod.deletionCopy('en').confirmation,DELETION_CONFIRMATION);assert.equal(ui.button('Submit account deletion request').props.disabled,false);
 ui.button('Submit account deletion request').props.onPress();await drainNativeTasks();ui.render();assert.match(ui.text(),/Awaiting review; your account and data have not been deleted/);assert.match(ui.text(),new RegExp(requestId));assert.equal(calls,3);
 assert.equal(ui.button('Withdraw pending request').props.disabled,true);
 ui.input(mod.deletionCopy('en').withdrawConfirmation,WITHDRAW_CONFIRMATION);ui.button('Withdraw pending request').props.onPress();await drainNativeTasks();ui.render();assert.match(ui.text(),/Request withdrawn/);assert.equal(calls,5);
 assert.equal(ui.button('Submit account deletion request').props.disabled,true);ui.input(mod.deletionCopy('en').confirmation,DELETION_CONFIRMATION);ui.button('Submit account deletion request').props.onPress();await drainNativeTasks();ui.render();assert.match(ui.text(),new RegExp(renewed.requestId));assert.equal(calls,7);
 current={...renewed,review:{revision:1,stage:'in_review',reason:'none',recordedAt:renewed.requestedAt}};
 ui.button('Check status').props.onPress();await drainNativeTasks();ui.render();assert.match(ui.text(),/Staff review is in progress/);
 current={...renewed,review:{revision:2,stage:'followup_required',reason:'retention_review',recordedAt:renewed.requestedAt}};
 ui.button('Check status').props.onPress();await drainNativeTasks();ui.render();assert.match(ui.text(),/Further review is required/);
 assert.equal(ui.button('Withdraw pending request').props.disabled,true);
 ui.appState('background');assert.doesNotMatch(ui.text(),new RegExp(renewed.requestId));ui.unmount();
});
test('actual browser page script performs confirmation and receipt readback, clears hidden-page data',async()=>{
 const source=read('src/pages/account-deletion.astro');
 const compiled=ts.transpileModule(source.match(/<script>([\s\S]*?)<\/script>/)[1],{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const elements=new Map(['workspace','status','receipt','form','label','confirmation','submit','refresh'].map(id=>['deletion-'+id,{textContent:'',value:'',hidden:false,disabled:false,handlers:{},addEventListener(name,fn){this.handlers[name]=fn;}}]));
 const events={},document={hidden:false,getElementById:id=>elements.get(id),addEventListener(name,fn){events[name]=fn;}},window={addEventListener(name,fn){events[name]=fn;}},location={origin};
 let calls=0,current=empty;
 const injected={...mod,createDeletionWorkspace:opts=>createDeletionWorkspace({...opts,getIdentity,request:async input=>{calls++;if(input.withdrawRequestId){assert.equal(input.withdrawRequestId,receipt.requestId);current=withdrawn;}else if(input.submit){if(current.state==='withdrawn'){assert.equal(input.previousRequestId,receipt.requestId);current=renewed;}else current=receipt;}return current;}})};
 new Function('require','exports','document','window','location','fetch',compiled)(name=>{assert.equal(name,'../lib/legal/account-deletion.js');return injected;},{},document,window,location,()=>{throw Error('unexpected fetch');});
 await drainNativeTasks();const input=elements.get('deletion-confirmation'),button=elements.get('deletion-submit'),form=elements.get('deletion-form'),status=elements.get('deletion-status'),reference=elements.get('deletion-receipt');
 assert.equal(button.disabled,true);input.value=DELETION_CONFIRMATION;input.handlers.input();assert.equal(button.disabled,false);
 form.handlers.submit({preventDefault(){}});await drainNativeTasks();assert.match(status.textContent,/Awaiting review/);assert.match(reference.textContent,new RegExp(requestId));assert.equal(calls,3);assert.equal(form.hidden,false);assert.equal(button.disabled,true);assert.equal(button.textContent,'Withdraw pending request');
 input.value=WITHDRAW_CONFIRMATION;input.handlers.input();form.handlers.submit({preventDefault(){}});await drainNativeTasks();assert.match(status.textContent,/Request withdrawn/);assert.equal(calls,5);assert.equal(button.disabled,true);
 input.value=DELETION_CONFIRMATION;input.handlers.input();form.handlers.submit({preventDefault(){}});await drainNativeTasks();assert.match(reference.textContent,new RegExp(renewed.requestId));assert.equal(calls,7);
 current={...renewed,review:{revision:1,stage:'in_review',reason:'none',recordedAt:renewed.requestedAt}};
 elements.get('deletion-refresh').handlers.click();await drainNativeTasks();assert.match(status.textContent,/Staff review is in progress/);
 current={...renewed,review:{revision:2,stage:'followup_required',reason:'retention_review',recordedAt:renewed.requestedAt}};
 elements.get('deletion-refresh').handlers.click();await drainNativeTasks();assert.match(status.textContent,/Further review is required/);
 document.hidden=true;events.visibilitychange();assert.equal(reference.textContent,'');
 assert.match(source,/login\?next=%2Faccount-deletion/);assert.match(source,/noindex,nofollow/);
});

test('withdrawal and renewal target the exact current receipt; deny stale, mismatched and unconfirmed mutations',async()=>{
 assert.deepEqual(normalizeDeletionStatus({...withdrawn,email:'private'},actor),withdrawn);
 assert.throws(()=>normalizeDeletionStatus({...withdrawn,withdrawnAt:'bad'},actor));
 const body={action:'withdraw',confirmation:WITHDRAW_CONFIRMATION,requestId};
 let calls=0;
 const result=await deletionIntakeResponse(post(body),auth,true,async action=>{calls++;assert.deepEqual(action,{kind:'withdraw',requestId});return{data:withdrawn};});
 assert.equal(result.status,200);assert.deepEqual(await result.json(),{apiVersion:1,...withdrawn});
 for(const invalid of [{...body,accountId:actor},{...body,confirmation:DELETION_CONFIRMATION},{...body,requestId:'invalid'},{confirmation:DELETION_CONFIRMATION,previousRequestId:null}]){
  assert.equal((await deletionIntakeResponse(post(invalid),auth,true,async()=>{calls++;})).status,400);
 }
 assert.equal(calls,1);
 assert.equal((await deletionIntakeResponse(post(body),auth,true,async()=>({data:{state:'stale'}}))).status,409);
 assert.equal((await deletionIntakeResponse(post(body),auth,true,async()=>({data:{...withdrawn,requestId:other}}))).status,503);
 assert.equal((await deletionIntakeResponse(post({confirmation:DELETION_CONFIRMATION,previousRequestId:requestId}),auth,true,async action=>{assert.deepEqual(action,{kind:'request',previousRequestId:requestId});return{data:renewed};})).status,200);
 assert.equal((await deletionIntakeResponse(post({confirmation:DELETION_CONFIRMATION,previousRequestId:requestId}),auth,true,async()=>({data:receipt}))).status,503);
 const options={baseUrl:origin,expectedUserId:actor,fetchImpl:async(target,init)=>{assert.equal(target,url);assert.deepEqual(JSON.parse(init.body),body);return Response.json({apiVersion:1,...withdrawn});}};
 assert.deepEqual(await requestDeletionStatus({...options,withdrawRequestId:requestId}),withdrawn);
 await assert.rejects(requestDeletionStatus({...options,submit:true,withdrawRequestId:requestId}));
});
test('withdrawal requires explicit current reference and exact readback before another request',async()=>{
 let current=receipt,calls=[],states=[],badReadback=false;
 const host=createDeletionWorkspace({baseUrl:origin,getIdentity,render:s=>states.push(s),request:async opts=>{
  calls.push(opts);if(opts.withdrawRequestId){assert.equal(opts.withdrawRequestId,requestId);current=withdrawn;return current;}
  if(opts.submit){assert.equal(opts.previousRequestId,requestId);current=renewed;}
  return badReadback?receipt:current;
 }});
 await host.withdraw(WITHDRAW_CONFIRMATION);assert.equal(calls.length,0);
 await host.load();await host.withdraw(DELETION_CONFIRMATION);assert.equal(calls.length,1);
 badReadback=true;await Promise.all([host.withdraw(WITHDRAW_CONFIRMATION),host.withdraw(WITHDRAW_CONFIRMATION)]);assert.equal(calls.length,3);assert.equal(states.at(-1).phase,'uncertain');
 await host.withdraw(WITHDRAW_CONFIRMATION);await host.submit(DELETION_CONFIRMATION);assert.equal(calls.length,3);
 badReadback=false;await host.load();assert.deepEqual(states.at(-1).value,withdrawn);
 await host.submit(DELETION_CONFIRMATION);assert.deepEqual(states.at(-1).value,renewed);assert.equal(calls.length,6);host.dispose();
});

test('staff progress form and receipt enforce exact request, revision, actor and permitted review state',()=>{
 const data={expectedActor:actor,requestId,expectedRevision:'0',stage:'in_review',reason:'none'};
 const args=mod.deletionReviewForm(new URLSearchParams(data),actor);
 assert.deepEqual(args,{p_request_id:requestId,p_expected_revision:0,p_stage:'in_review',p_reason:'none'});
 for(const invalid of [{...data,expectedActor:other},{...data,expectedRevision:'20'},{...data,expectedRevision:'01'},{...data,stage:'deleted'},{...data,accountId:other},{...data,stage:'followup_required'},{...data,reason:'private message'}])assert.throws(()=>mod.deletionReviewForm(new URLSearchParams(invalid),actor));
 const duplicate=new URLSearchParams(data);duplicate.append('requestId',other);assert.throws(()=>mod.deletionReviewForm(duplicate,actor));
 const review={revision:1,stage:'in_review',reason:'none',recordedAt:receipt.requestedAt};
 assert.deepEqual(mod.normalizeDeletionReviewReceipt({state:'recorded',requestId,review:{...review,reviewerId:other}},args),{state:'recorded',requestId,review});
 assert.throws(()=>mod.normalizeDeletionReviewReceipt({state:'recorded',requestId:other,review},args));
 assert.throws(()=>mod.normalizeDeletionReviewReceipt({state:'recorded',requestId,review:{...review,revision:2}},args));
 assert.deepEqual(normalizeDeletionStatus({...receipt,review:{...review,reviewerId:other}},actor),{...receipt,review});
 assert.throws(()=>normalizeDeletionStatus({...receipt,review:{...review,stage:'deleted'}},actor));
 assert.throws(()=>normalizeDeletionStatus({...withdrawn,review},actor));
 assert.deepEqual(normalizeDeletionQueue({state:'available',rows:[{...receipt,review}],more:false}).rows[0].review,review);
 const admin=read('src/pages/admin/account-deletion-requests.astro');
 assert.match(admin,/vetit_privacy_reviewer/);assert.match(admin,/isSameOriginFormMutation/);assert.match(admin,/vetit_admin_record_deletion_review/);
});
