import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
import * as H from '../src/lib/buyer/return-history.js';
import {createNativeReturnHistory} from '../mobile/src/return-history.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),alice=id(1),bob=id(2),order=id(3),otherOrder=id(4),at='2026-12-31T01:02:03.123456Z',origin='https://isolated-test.example.invalid',token='test.header.signature';
const row=(n,orderId=order)=>({requestId:id(100+n),orderId,orderItemId:id(200+n),quantity:1,reason:'damaged',requestedAt:at});
const first={state:'available',accountId:alice,rows:Array.from({length:20},(_,i)=>row(25-i)),more:true};
const oldRow={...row(5,otherOrder),review:{disposition:'refer_for_return_validation',reviewedAt:at},decision:{outcome:'arrange_return',reason:'policy_eligible',decidedAt:at},arrangement:{method:'dropoff_instructions',recordedAt:at},inspection:{quantityReceived:1,recordedAt:at}};
const older={state:'available',accountId:alice,rows:[oldRow],more:false},empty={state:'available',accountId:bob,rows:[],more:false};
const initial={p_before_at:null,p_before_id:null};
function identity(initialActor=alice){
 let actor=initialActor,reads=0;const listeners=new Set();
 const session={snapshot:()=>actor?{userId:actor,reviewerHint:false}:null,getSession:async()=>{reads++;if(!actor)throw Error('Signed out');return{userId:actor,accessToken:token};},subscribe:listener=>{listeners.add(listener);return()=>listeners.delete(listener);}};
 return {session,readCount:()=>reads,change:next=>{actor=next;for(const listener of [...listeners])listener(session.snapshot());}};
}
const settle=async ui=>{await drainNativeTasks();ui.render();await drainNativeTasks();ui.render();};
function component(platform,{read,language='en',sessionIdentity=identity()}={}){
 const requests=[];
 const fakeRead=read??(async opts=>opts.expectedUserId===bob?empty:opts.cursor.p_before_id?older:first);
 const ui=mountNativeComponent('NativeReturnHistory.tsx','NativeReturnHistory',{session:sessionIdentity.session,apiBaseUrl:origin,testApiOrigin:origin,language},{
  '../../src/lib/buyer/return-history.js':H,'./return-history.js':{createNativeReturnHistory:options=>createNativeReturnHistory({...options,read:async input=>{requests.push(input);return fakeRead(input);}})}
 },{Platform:{OS:platform}});
 return {ui,requests,...sessionIdentity};
}
test('native return history only admits exact Test, explicit flag and verified source',()=>{
 assert.equal(H.nativeReturnHistoryEnabled(TEST_SUPABASE_ORIGIN,'true','a'.repeat(40)),true);
 for(const [origin,flag,revision] of [[TEST_SUPABASE_ORIGIN,'false','a'.repeat(40)],['https://vetit.online','true','a'.repeat(40)],[TEST_SUPABASE_ORIGIN,true,'a'.repeat(40)],[TEST_SUPABASE_ORIGIN,'true','not-verified'],[TEST_SUPABASE_ORIGIN,'true',null]])assert.equal(H.nativeReturnHistoryEnabled(origin,flag,revision),false);
 const app=readFileSync(new URL('../mobile/App.tsx',import.meta.url),'utf8');
 assert.match(app,/nativeReturnHistoryEnabled\(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_RETURN_HISTORY,TEST_BUILD_REVISION\)/);
 assert.match(app,/returnHistory=\{RETURN_HISTORY\}/);
});
for(const platform of ['ios','android']){
 test(platform+' native history pages exact requests, opens recorded order in-app, returns to newest',async()=>{
  const f=component(platform);await settle(f.ui);
  assert.equal(f.requests.length,1);assert.deepEqual(f.requests[0].cursor,initial);assert.equal(f.requests[0].expectedUserId,alice);assert.equal(f.requests[0].accessToken,token);
  const more=f.ui.button('Older requests');assert.ok(more);more.props.onPress();more.props.onPress();await settle(f.ui);
  assert.equal(f.requests.length,2);assert.deepEqual(f.requests[1].cursor,H.returnHistoryNext(first));
  assert.match(f.ui.text(),/refund has not been approved/);assert.equal(f.ui.button('Older requests'),undefined);
  const open=f.ui.button('View order');assert.ok(open);assert.match(open.props.accessibilityLabel,new RegExp(oldRow.requestId));
  open.props.onPress();await settle(f.ui);
  const detail=f.ui.nodes().find(n=>n.type==='NativeBuyerOrders');assert.equal(detail.props.initialOrderId,otherOrder);assert.equal(detail.props.session,f.session);assert.deepEqual(f.ui.openedLinks,[]);
  f.ui.button('Back to return requests').props.onPress();await settle(f.ui);
  assert.equal(f.ui.nodes().find(n=>n.type==='NativeBuyerOrders'),undefined);assert.deepEqual(f.requests.at(-1).cursor,initial);assert.equal(f.requests.length,3);
  f.ui.unmount();
 });
 test(platform+' background, logout and account switch invalidate stale list/detail buttons',async()=>{
  const f=component(platform);await settle(f.ui);
  const stale=f.ui.button('View order');
  stale.props.onPress();await settle(f.ui);assert.ok(f.ui.nodes().find(n=>n.type==='NativeBuyerOrders'));
  f.ui.appState('background');assert.equal(f.ui.nodes().find(n=>n.type==='NativeBuyerOrders'),undefined);assert.doesNotMatch(f.ui.text(),new RegExp(order));
  stale.props.onPress();f.ui.render();assert.equal(f.ui.nodes().find(n=>n.type==='NativeBuyerOrders'),undefined);
  const count=f.requests.length;f.ui.appState('active');await settle(f.ui);assert.equal(f.requests.length,count+1);
  const oldOpen=f.ui.button('View order');f.change(bob);oldOpen.props.onPress();await settle(f.ui);
  assert.match(f.ui.text(),/No return requests recorded/);assert.doesNotMatch(f.ui.text(),new RegExp(order));assert.equal(f.ui.nodes().find(n=>n.type==='NativeBuyerOrders'),undefined);
  f.change(null);await settle(f.ui);assert.equal(f.ui.button('Newest requests').props.disabled,true);assert.equal(f.ui.button('View order'),undefined);
  f.ui.unmount();
 });
}
test('late old-owner result is discarded and newline-free Hindi copy stays single-language',async()=>{
 let resolve;const f=component('android',{language:'hi',read:opts=>opts.expectedUserId===alice?new Promise(r=>{resolve=r;}):Promise.resolve(empty)});
 await settle(f.ui);assert.equal(f.requests.length,1);f.change(bob);await settle(f.ui);assert.equal(f.requests.length,2);
 resolve(first);await settle(f.ui);
 assert.match(f.ui.text(),/कोई वापसी अनुरोध दर्ज नहीं/);assert.doesNotMatch(f.ui.text(),/No return requests recorded|View order|Customer/);assert.doesNotMatch(f.ui.text(),new RegExp(order));
 f.ui.unmount();
});
test('controller does not display wrong-account, malformed, unverified or late pages',async()=>{
 const f=identity();const states=[];let resolve,allowed=true;
 const controller=createNativeReturnHistory({session:f.session,owner:alice,apiBaseUrl:origin,testApiOrigin:origin,isCurrent:()=>allowed,render:s=>states.push(s),read:()=>new Promise(r=>{resolve=r;})});
 const p=controller.newest();await drainNativeTasks();allowed=false;controller.clear();resolve(first);await p;
 assert.equal(states.at(-1).phase,'idle');controller.dispose();
 for(const data of [empty,{...first,rows:[first.rows[0],first.rows[0]],more:false}]){
  const observed=[];const c=createNativeReturnHistory({session:f.session,owner:alice,apiBaseUrl:origin,testApiOrigin:origin,isCurrent:()=>true,render:s=>observed.push(s),read:async()=>data});
  await c.newest();assert.equal(observed.at(-1).phase,'unavailable');c.dispose();
 }
});
test('actual signed native client reaches account-scoped history response through the screen',async()=>{
 const sent=[];
 const f=component('ios',{read:options=>H.requestReturnHistory({...options,fetchImpl:async(url,init)=>{
  const request=new Request(url,init);sent.push(request);
  assert.equal(request.method,'GET');assert.equal(request.headers.get('authorization'),'Bearer '+token);assert.equal(request.headers.get('x-vetit-expected-user'),alice);
  return H.returnHistoryResponse(request,{state:'authenticated',user:{id:alice}},true,async cursor=>({data:cursor.p_before_id?older:first}));
 }})});
 await settle(f.ui);assert.equal(sent.length,1);assert.equal(sent[0].url,origin+'/api/buyer/return-history');f.ui.button('Older requests').props.onPress();await settle(f.ui);
 assert.equal(sent.length,2);assert.deepEqual(H.returnHistoryQuery(new URL(sent[1].url).searchParams),H.returnHistoryNext(first));
 assert.match(f.ui.text(),/refund has not been approved/);f.ui.unmount();
});
