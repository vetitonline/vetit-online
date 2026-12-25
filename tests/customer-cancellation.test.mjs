import test from 'node:test';
import assert from 'node:assert/strict';
import * as mod from '../src/lib/buyer/cancellation-intake.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const {allowTestCancellationIntake,normalizeCancellation,normalizeCancellationQueue,cancellationResponse,requestBuyerCancellation,createCancellationIntake}=mod;
const id='10000000-0000-4000-8000-000000000001',actor='10000000-0000-4000-8000-000000000002',other='10000000-0000-4000-8000-000000000003',requestId='10000000-0000-4000-8000-000000000004',origin='https://isolated-test.example.invalid';
const receipt={state:'requested',orderId:id,requestId,reason:'changed_mind',requestedAt:'2026-12-25T12:00:00.123456+00:00'};
const raw={...receipt,customer:'PRIVATE_CUSTOMER',payment:'PRIVATE_PAYMENT'};
const eligible={state:'eligible',orderId:id};
const auth={state:'authenticated',user:{id:actor}},getIdentity=async()=>({userId:actor,accessToken:'synthetic'});
const url=origin+'/api/buyer/order-cancellation';
const command={orderId:id,reason:'changed_mind',confirmed:true};
const get=(query='orderId='+id,user=actor)=>new Request(url+'?'+query,{headers:user?{'x-vetit-expected-user':user}:{}});
const post=(body=command,headers={},query='')=>new Request(url+query,{method:'POST',headers:{'x-vetit-expected-user':actor,'content-type':'application/json',origin,...headers},body:JSON.stringify(body)});
test('cancellation is Test-only and projects a minimal exact-order receipt/admin queue',()=>{
 assert.equal(allowTestCancellationIntake(TEST_SUPABASE_ORIGIN,'true'),true);
 for(const [u,f] of [[TEST_SUPABASE_ORIGIN,'false'],['https://production.invalid','true'],[undefined,'true']])assert.equal(allowTestCancellationIntake(u,f),false);
 assert.deepEqual(normalizeCancellation(raw,id),receipt);
 for(const change of [{orderId:other},{requestId:'bad'},{reason:'PRIVATE_TEXT'},{requestedAt:'not-a-date'}])assert.deepEqual(normalizeCancellation({...raw,...change},id),{state:'unavailable'});
 const row={...raw,orderStatus:'confirmed',eligibleNow:true};const result=normalizeCancellationQueue({state:'available',rows:[row],more:false});
 assert.deepEqual(result,{rows:[{requestId,orderId:id,reason:receipt.reason,requestedAt:receipt.requestedAt,orderStatus:'confirmed',eligibleNow:true}],more:false});
 assert.throws(()=>normalizeCancellationQueue({state:'available',rows:[row,row],more:false}));assert.throws(()=>normalizeCancellationQueue({state:'available',rows:[row],more:true}));
});
test('route denies disabled, anonymous, wrong account, invalid input and cross-site before RPC',async()=>{
 let calls=0;const invoke=async()=>{calls++;return{data:raw,error:null};};
 for(const [req,identity,enabled,status] of [
 [get(),auth,false,503],[get(),{state:'unauthenticated'},true,401],[get(),{state:'unavailable'},true,503],[get(undefined,other),auth,true,401],[get(undefined,null),auth,true,401],
 [get('orderId=bad'),auth,true,400],[get('orderId='+id+'&orderId='+id),auth,true,400],
 [post({...command,confirmed:false}),auth,true,400],[post({...command,reason:'arbitrary text'}),auth,true,400],[post({...command,extra:'private'}),auth,true,400],
 [post(command,{origin:'https://other.invalid'}),auth,true,403],[post(command,{'sec-fetch-site':'cross-site'}),auth,true,403],[post(command,{'content-type':'text/plain'}),auth,true,415],
 [post(command,{},'?x=y'),auth,true,400],[post({...command,extra:'x'.repeat(1500)}),auth,true,413],
 [new Request(url,{method:'DELETE',headers:{'x-vetit-expected-user':actor}}),auth,true,405]]){
  const response=await cancellationResponse(req,identity,enabled,invoke);assert.equal(response.status,status);assert.equal(response.headers.get('cache-control'),'private, no-store');
 }
 assert.equal(calls,0);
 const result=await cancellationResponse(post(),auth,true,async(args,write)=>{assert.deepEqual(args,{p_order_id:id,p_reason:command.reason});assert.equal(write,true);return{data:raw,error:null};});
 assert.equal(result.status,200);assert.deepEqual(await result.json(),{apiVersion:1,...receipt});
 const read=await cancellationResponse(get(),auth,true,async(args,write)=>{assert.deepEqual(args,{p_order_id:id});assert.equal(write,false);return{data:eligible};});
 assert.deepEqual(await read.json(),{apiVersion:1,...eligible});
 for(const [data,status] of [[{state:'not_found'},404],[{...eligible,state:'not_eligible'},409],[eligible,503],[{...raw,orderId:other},503]])assert.equal((await cancellationResponse(post(),auth,true,async()=>({data}))).status,status);
});
test('client authenticates an exact no-store GET and explicit POST, rejects production and foreign receipt',async()=>{
 const opts={baseUrl:origin,expectedUserId:actor,orderId:id,accessToken:'synthetic',fetchImpl:async(target,init)=>{
  assert.equal(init.headers['x-vetit-expected-user'],actor);assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');
  if(init.method==='POST'){assert.equal(target,url);assert.deepEqual(JSON.parse(init.body),command);}
  else{assert.equal(target,url+'?orderId='+id);assert.equal(init.body,undefined);}
  return Response.json({apiVersion:1,...raw});
 }};
 assert.deepEqual(await requestBuyerCancellation(opts),receipt);
 assert.deepEqual(await requestBuyerCancellation({...opts,reason:command.reason}),receipt);
 await assert.rejects(requestBuyerCancellation({...opts,baseUrl:'https://vetit.online'}));
 await assert.rejects(requestBuyerCancellation({...opts,fetchImpl:async()=>Response.json({apiVersion:1,...raw,orderId:other})}));
});
test('double tap sends once, requires matching authenticated readback, does not retry uncertainty',async()=>{
 let calls=[],states=[];const request=async opts=>{calls.push(opts);return receipt;};
 const ctrl=createCancellationIntake({orderId:id,baseUrl:origin,getIdentity,request,render:s=>states.push(s)});
 await Promise.all([ctrl.submit(command.reason),ctrl.submit('other')]);assert.equal(calls.length,2);assert.equal(calls[0].reason,command.reason);assert.equal(calls[1].reason,undefined);assert.deepEqual(states.at(-1),{phase:'requested',value:receipt});
 await ctrl.submit('other');assert.equal(calls.length,2);
 for(const failure of ['mismatch','actor','network']){
  calls=[];states=[];let checks=0;
  const bad=createCancellationIntake({orderId:id,baseUrl:origin,getIdentity:async()=>({userId:failure==='actor'&&++checks>1?other:actor,accessToken:'synthetic'}),request:async opts=>{calls.push(opts);if(failure==='network')throw Error();return opts.reason?receipt:{...receipt,requestedAt:'2026-12-25T13:00:00Z'};},render:s=>states.push(s)});
  await bad.submit(command.reason);assert.equal(states.at(-1).phase,'uncertain');const count=calls.length;await bad.submit('other');assert.equal(calls.length,count);
 }
});
test('native real TSX requires a reason and confirmation, then displays request receipt, not cancellation',async()=>{
 const subs=new Set();let calls=0;
 const session={snapshot:()=>({userId:actor}),subscribe:fn=>{subs.add(fn);return()=>subs.delete(fn);},getSession:getIdentity};
 const ui=mountNativeComponent('NativeCancellationIntake.tsx','NativeCancellationIntake',{status:eligible,orderId:id,session,apiBaseUrl:origin,testApiOrigin:origin},{
  '../../src/lib/buyer/cancellation-intake.js':{...mod,createCancellationIntake:opts=>createCancellationIntake({...opts,request:async()=>{calls++;return receipt;}})}
 });
 assert.equal(ui.button('Send cancellation request').props.disabled,true);assert.equal(calls,0);
 ui.button('○ Changed my mind').props.onPress();ui.render();assert.equal(ui.button('Send cancellation request').props.disabled,true);
 ui.button('I confirm that I want to request cancellation.').props.onPress();ui.render();assert.equal(ui.button('Send cancellation request').props.disabled,false);
 ui.button('Send cancellation request').props.onPress();await drainNativeTasks();ui.render();assert.match(ui.text(),/Request received. Awaiting review./);assert.equal(calls,2);
 ui.appState('background');assert.doesNotMatch(ui.text(),/Request received/);ui.unmount();
});
test('staff review form verifies trusted staff, exact account/request, confirmation and origin before RPC',async()=>{
 const admin={state:'authenticated',user:{id:actor,app_metadata:{vetit_admin:true}}};
 const review={disposition:'refer_for_validation',reviewedAt:'2026-12-25T12:10:00Z'};
 const form={expectedActor:actor,requestId,orderId:id,disposition:review.disposition,confirmed:'yes'};
 const formUrl=origin+'/admin/cancellation-requests';
 const make=(b=form,headers={},query='')=>new Request(formUrl+query,{method:'POST',headers:{origin,'content-type':'application/x-www-form-urlencoded',...headers},body:new URLSearchParams(b)});
 const read=async (request,max)=>{assert.equal(max,1024);const value=await request.text();if(value.length>max)throw Error();return value;};
 let calls=0;
 const invoke=async args=>{calls++;assert.deepEqual(args,{p_order_id:id,p_request_id:requestId,p_disposition:review.disposition});return{data:{state:'reviewed',orderId:id,requestId,review},error:null};};
 for(const [req,who,enabled,status] of [
 [make(),auth,true,403],[make(),{state:'authenticated',user:{id:actor,user_metadata:{vetit_admin:true}}},true,403],[make(),admin,false,503],
 [make({...form,expectedActor:other}),admin,true,401],[make({...form,confirmed:'no'}),admin,true,400],[make({...form,disposition:'approve_refund'}),admin,true,400],
 [make({...form,requestId:'bad'}),admin,true,400],[make({...form,unknown:'x'}),admin,true,400],[make({...form,confirmed:'x'.repeat(1200)}),admin,true,400],
 [make(form,{origin:'https://other.invalid'}),admin,true,403],[make(form,{'sec-fetch-site':'cross-site'}),admin,true,403],[make(form,{authorization:'Bearer test',origin:''}),admin,true,403],
 [make(form,{'content-type':'application/json'}),admin,true,415],[make(form,{},'?extra=1'),admin,true,400]]){
  assert.equal((await mod.reviewCancellationForm(req,who,enabled,read,invoke)).status,status);
 }
 assert.equal(calls,0);
 assert.deepEqual(await mod.reviewCancellationForm(make(),admin,true,read,invoke),{status:200,state:'reviewed'});assert.equal(calls,1);
 for(const [data,status] of [[{state:'conflict'},409],[{state:'not_eligible'},409],[{state:'not_found'},404],[{state:'reviewed',orderId:other,requestId,review},503],[{state:'reviewed',orderId:id,requestId,review:{...review,disposition:'support_review'}},503]]){
  assert.equal((await mod.reviewCancellationForm(make(),admin,true,read,async()=>({data}))).status,status);
 }
});
test('review projection never exposes reviewer identity or falsely claims cancellation; native displays outcome',()=>{
 const review={disposition:'support_review',reviewedAt:'2026-12-25T12:10:00Z'},reviewed={...receipt,review};
 const projected=normalizeCancellation({...raw,review:{...review,reviewerProfileId:'PRIVATE_REVIEWER'}},id);
 assert.deepEqual(projected,reviewed);assert.doesNotMatch(JSON.stringify(projected),/PRIVATE_REVIEWER/);
 assert.deepEqual(normalizeCancellation({...raw,review:{...review,disposition:'refunded'}},id),{state:'unavailable'});
 assert.match(mod.cancellationRequestMessage(projected,'en'),/customer support review is needed/);
 const rows=normalizeCancellationQueue({state:'available',more:false,rows:[{...raw,orderStatus:'confirmed',eligibleNow:true,review:{...review,reviewerProfileId:'PRIVATE_REVIEWER'}}]}).rows;assert.deepEqual(rows[0].review,review);assert.doesNotMatch(JSON.stringify(rows),/PRIVATE_REVIEWER/);
 const session={snapshot:()=>({userId:actor}),subscribe:()=>()=>{},getSession:getIdentity};
 const ui=mountNativeComponent('NativeCancellationIntake.tsx','NativeCancellationIntake',{status:projected,orderId:id,session,apiBaseUrl:origin,testApiOrigin:origin},{'../../src/lib/buyer/cancellation-intake.js':mod});
 assert.match(ui.text(),/Your order has not been cancelled by this request/);assert.equal(ui.button('Send cancellation request'),undefined);ui.unmount();
});
