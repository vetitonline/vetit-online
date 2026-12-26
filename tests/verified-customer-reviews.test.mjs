import test from 'node:test';
import assert from 'node:assert/strict';
import * as library from '../src/lib/buyer/verified-reviews.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const {reviewEnabled,nativeReviewEnabled,reviewQuery,publicReviewQuery,reviewCommand,reviewForm,normalizeReviewPage,normalizeReviewReceipt,normalizePublicReviewPage,reviewResponse,createReviewClient}=library;
const actor='10000000-0000-4000-8000-000000000002',foreign='10000000-0000-4000-8000-000000000003',evidenceId='d6100000-0000-4000-8000-000000000001',targetId='d5000000-0000-4000-8000-000000000001',id='d6400000-0000-4000-8000-000000000001';
const q={view:'evidence',kind:'product',evidenceId},mine={view:'mine'},pub={kind:'product',targetId};
const c={action:'submit',kind:'product',evidenceId,rating:2,comment:'A genuine experience',guidelinesAccepted:true};
const eligible={kind:'product',evidenceId,targetId,title:'Bedding'};
const page={state:'available',actorId:actor,view:'evidence',eligible,entry:null};
const entry={id,kind:'product',targetId,evidenceId,title:'Bedding',rating:2,comment:c.comment,status:'pending',revision:1,createdAt:'2026-12-26T12:00:00.123456+00:00',reason:null,own:true};
const receipt={state:'recorded',actorId:actor,entry};
const publicEntry={id,rating:2,comment:c.comment,publishedAt:entry.createdAt};
const publicPage={state:'available',...pub,count:1,average:2,rows:[publicEntry],more:false};
const base='https://api.example.invalid',url=base+'/api/buyer/reviews';
test('only explicit Test; exact owned evidence, optional safe comments, independent commands',()=>{
 assert.equal(reviewEnabled(TEST_SUPABASE_ORIGIN,'true'),true);assert.equal(reviewEnabled('https://vetit.online','true'),false);
 assert.equal(nativeReviewEnabled(TEST_SUPABASE_ORIGIN,'true','a'.repeat(40)),true);assert.equal(nativeReviewEnabled(TEST_SUPABASE_ORIGIN,'true','bad'),false);
 assert.deepEqual(reviewQuery(new URLSearchParams(q)),q);assert.deepEqual(publicReviewQuery(new URLSearchParams(pub)),pub);
 for(const bad of [{...q,actorId:foreign},{...q,targetId},{view:'mine',beforeAt:entry.createdAt},new URLSearchParams('view=mine&view=admin')])assert.throws(()=>reviewQuery(bad));
 for(const bad of [{...c,rating:6},{...c,comment:'Contact test@example.com'},{...c,comment:'https://example.com'},{...c,guidelinesAccepted:false},{...c,targetId}])assert.throws(()=>reviewCommand(bad));
 assert.deepEqual(reviewForm(new URLSearchParams({...c,rating:'2',guidelinesAccepted:'yes',expectedActor:actor}).toString(),actor),c);
 assert.throws(()=>reviewForm(new URLSearchParams({...c,rating:'2',guidelinesAccepted:'yes',expectedActor:foreign}).toString(),actor));
});
test('never project private IDs in public data; reject unconfirmed actor or target',()=>{
 assert.deepEqual(normalizeReviewPage(page,q,actor),page);
 assert.throws(()=>normalizeReviewPage(page,q,foreign));
 assert.throws(()=>normalizeReviewPage({...page,eligible:{...eligible,evidenceId:foreign}},q,actor));
 assert.deepEqual(normalizeReviewReceipt(receipt,c,actor),receipt);
 assert.throws(()=>normalizeReviewReceipt({...receipt,entry:{...entry,rating:5}},c,actor));
 assert.deepEqual(normalizePublicReviewPage({...publicPage,rows:[{...publicEntry,authorId:actor,evidenceId}]},pub),publicPage);
 assert.throws(()=>normalizePublicReviewPage({...publicPage,kind:'provider'},pub));
 assert.throws(()=>normalizePublicReviewPage({...publicPage,rows:[{...publicEntry,comment:'Contact test@example.com'}]},pub));
 assert.throws(()=>normalizePublicReviewPage({...publicPage,average:6},pub));
});
test('authenticated API rejects wrong account, foreign origin and unauthorized staff actions',async()=>{
 const auth={state:'authenticated',user:{id:actor}},headers={'x-vetit-expected-user':actor,'content-type':'application/json',origin:base};
 let calls=0;const invoke=async(v,w)=>{calls++;return {data:w?receipt:page,error:null};};
 const get=new Request(url+'?'+new URLSearchParams(q),{headers});
 assert.equal((await reviewResponse(get,auth,false,invoke)).status,404);
 assert.equal((await reviewResponse(get,{state:'authenticated',user:{id:foreign}},true,invoke)).status,401);
 assert.equal((await reviewResponse(new Request(url+'?view=admin',{headers}),auth,true,invoke)).status,403);assert.equal(calls,0);
 assert.equal((await reviewResponse(get,auth,true,invoke)).status,200);
 const post=(origin,data=c)=>new Request(url,{method:'POST',headers:{...headers,origin},body:JSON.stringify(data)});
 assert.equal((await reviewResponse(post('https://other.example'),auth,true,invoke)).status,403);
 assert.equal((await reviewResponse(post(base,{action:'moderate',reviewId:id,revision:1,decision:'published',reason:null}),auth,true,invoke)).status,403);
 assert.equal((await reviewResponse(post(base),auth,true,invoke)).status,200);
});
test('native client refuses a response after verified account changes',async()=>{
 let current=actor;const session={snapshot:()=>({userId:current}),getSession:async()=>({userId:current,accessToken:'test'})};
 const client=createReviewClient({session,apiBaseUrl:base,testApiOrigin:base,fetchImpl:async(u,init)=>{
  assert.equal(init.headers['x-vetit-expected-user'],actor);assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
  current=foreign;return Response.json({apiVersion:1,data:page});
 }});
 await assert.rejects(()=>client.read(q));
 const publicResult=await library.requestPublicReviews({apiBaseUrl:base,testApiOrigin:base,query:pub,fetchImpl:async(u,init)=>{
  assert.equal(init.credentials,'omit');assert.equal(init.headers,undefined);return Response.json({apiVersion:1,data:publicPage});
 }});
 assert.deepEqual(publicResult,publicPage);
});
for(const platform of ['ios','android'])test('native '+platform+' submits for moderation and withdraws; presents no fabricated public rating',async()=>{
 let current=actor,stored=null,writes=0;
 const session={snapshot:()=>({userId:current}),subscribe:()=>()=>{},getSession:async()=>({userId:current,accessToken:'test'})};
 const fakeClient={read:async query=>query.view==='evidence'?{...page,eligible:stored?null:eligible,entry:stored}:{state:'available',actorId:actor,view:'mine',rows:stored?[stored]:[],more:false},
 write:async command=>{writes++;stored=command.action==='submit'?{...entry,rating:command.rating,comment:command.comment}:{...stored,status:'withdrawn',revision:2};return {...receipt,entry:stored};}};
 const ui=mountNativeComponent('NativeVerifiedReviews.tsx','NativeVerifiedReviews',{session,apiBaseUrl:base,testApiOrigin:base,language:'en',initialEvidence:{kind:'product',evidenceId}},
 {'../../src/lib/buyer/verified-reviews.js':{...library,createReviewClient:()=>fakeClient}},{Platform:{OS:platform}});
 const settle=async()=>{await drainNativeTasks();ui.render();await drainNativeTasks();ui.render();};
 await settle();assert.match(ui.text(),/Bedding/);assert.equal(ui.button('Submit for moderation').props.disabled,true);
 ui.nodes().find(n=>n.props?.accessibilityLabel==='2 out of 5').props.onPress();ui.render();
 ui.input('Your review comment',c.comment);
 ui.nodes().find(n=>n.props?.accessibilityRole==='checkbox').props.onPress();ui.render();
 ui.button('Submit for moderation').props.onPress();await settle();
 assert.equal(writes,1);assert.match(ui.text(),/Awaiting moderation/);
 ui.button('Withdraw review').props.onPress();await settle();assert.match(ui.text(),/Withdrawn/);assert.equal(writes,2);
 current=foreign;ui.render();assert.doesNotMatch(ui.text(),/Bedding/);ui.unmount();
 const reader=mountNativeComponent('NativePublicReviews.tsx','NativePublicReviews',{...pub,apiBaseUrl:base,testApiOrigin:base},{'../../src/lib/buyer/verified-reviews.js':{...library,requestPublicReviews:async()=>publicPage}},{Platform:{OS:platform}});
 reader.button('Read verified reviews').props.onPress();await drainNativeTasks();reader.render();await drainNativeTasks();reader.render();assert.match(reader.text(),/2.0 out of 5/);
 reader.button('Close verified reviews').props.onPress();reader.render();assert.doesNotMatch(reader.text(),/A genuine experience/);reader.unmount();
});
