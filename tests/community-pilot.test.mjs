import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as C from '../src/lib/community/community.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const actor='10000000-0000-4000-8000-000000000001', entryId='20000000-0000-4000-8000-000000000001',requestId='30000000-0000-4000-8000-000000000001';
const row={id:entryId,parentId:null,species:'livestock',topic:'products',title:'Cattle bedding',body:'A useful experience with clean bedding.',relationship:'member',status:'published',revision:2,createdAt:'2026-12-26T10:00:00.123456+00:00',sortAt:'2026-12-26T11:00:00.123456+00:00',own:false};
const command={action:'submit',clientRequestId:requestId,parentId:null,species:'livestock',topic:'products',title:row.title,body:row.body,relationship:'member',guidelinesAccepted:true};
const wire=(rows=[row],view='feed',root=null)=>({state:'available',actorId:actor,view,rows,root,more:false});
test('community gate is exact Test only; content checks and command boundaries',()=>{
 assert.equal(C.communityEnabled(TEST_SUPABASE_ORIGIN,'true'),true);
 assert.equal(C.communityEnabled('https://vetit.online','true'),false);
 assert.equal(C.nativeCommunityEnabled(TEST_SUPABASE_ORIGIN,'true','abc'),false);
 assert.equal(C.nativeCommunityEnabled(TEST_SUPABASE_ORIGIN,'true','a'.repeat(40)),true);
 assert.deepEqual(C.communityCommand(command),command);
 for(const body of ['Please email me at x@y.com','Use https://example.com now','Phone 07700 900123 for info','<script>hello</script>','A line\nAnother line'])assert.throws(()=>C.communityCommand({...command,body}));
 for(const invalid of [{...command,guidelinesAccepted:false},{...command,authorId:actor},{...command,species:'all'},{...command,parentId:entryId},{...command,relationship:'verified_vet'}])assert.throws(()=>C.communityCommand(invalid));
 assert.throws(()=>C.communityQuery(new URLSearchParams('view=feed&view=admin')));
 assert.throws(()=>C.communityQuery({view:'thread'}));
 assert.throws(()=>C.communityQuery({view:'feed',beforeAt:row.sortAt}));
});
test('read responses enforce actor, view, root and safe projection',()=>{
 const q=C.communityQuery();
 const page=C.normalizeCommunityPage(wire([{...row,authorId:actor,email:'private'}]),q,actor);
 assert.deepEqual(page.rows,[row]);
 assert.throws(()=>C.normalizeCommunityPage(wire([{...row,status:'pending'}]),q,actor));
 assert.throws(()=>C.normalizeCommunityPage(wire(),C.communityQuery({species:'dogs'}),actor));
 assert.throws(()=>C.normalizeCommunityPage(wire(),q,entryId));
 assert.throws(()=>C.normalizeCommunityPage(wire([row,row]),q,actor));
 assert.throws(()=>C.normalizeCommunityPage(wire([], 'thread',{...row,status:'hidden'}),C.communityQuery({view:'thread',thread:entryId}),actor));
 assert.deepEqual(C.normalizeCommunityPage(wire([{...row,openReports:1,reportReasons:['spam']}],'admin'),C.communityQuery({view:'admin'}),actor).rows[0].reportReasons,['spam']);
});
test('receipts are bound to authenticated actor, command ID and expected state',()=>{
 const receipt={state:'submitted',actorId:actor,entryId,clientRequestId:requestId,revision:1,status:'pending'};
 assert.equal(C.normalizeCommunityReceipt(receipt,command,actor).status,'pending');
 assert.throws(()=>C.normalizeCommunityReceipt({...receipt,clientRequestId:entryId},command,actor));
 assert.throws(()=>C.normalizeCommunityReceipt({...receipt,status:'published'},command,actor));
 assert.throws(()=>C.normalizeCommunityReceipt({...receipt,actorId:entryId},command,actor));
});
test('native client rejects production and discards responses after account change',async()=>{
 let owner=actor;const session={snapshot:()=>({userId:owner}),getSession:async()=>({userId:owner,accessToken:'test-token'})};
 assert.throws(()=>C.createCommunityClient({session,apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online'}));
 const client=C.createCommunityClient({session,apiBaseUrl:'https://test.invalid',testApiOrigin:'https://test.invalid',fetchImpl:async(url,init)=>{
  assert.match(url,/\/api\/community\?/);assert.equal(init.headers['X-Vetit-Expected-User'],actor);assert.equal(init.redirect,'error');
  owner=entryId;return new Response(JSON.stringify({apiVersion:1,data:wire()}));
 }});
 await assert.rejects(()=>client.read({view:'feed'}),/Account changed/);
});
for(const os of ['ios','android'])test('native community component profile: '+os,async()=>{
 let listener;let owner=actor;let submitted=null;
 const session={snapshot:()=>owner?{userId:owner}:null,subscribe:fn=>{listener=fn;return()=>{};}};
 const module={...C,createCommunityClient:()=>({read:async q=>q.view==='mine'?{view:'mine',rows:[{...row,own:true,status:'pending'}],root:null,more:false}:{view:'feed',rows:[row],root:null,more:false},command:async c=>{submitted=c;return {state:'submitted',status:'pending'};}})};
 const ui=mountNativeComponent('NativeCommunity.tsx','NativeCommunity',{session,apiBaseUrl:'https://test.invalid',testApiOrigin:'https://test.invalid',requestId:()=>requestId},{'../../src/lib/community/community.js':module},{Platform:{OS:os}});
 await drainNativeTasks();ui.render();assert.match(ui.text(),/Cattle bedding/);
 ui.input('Title','Pet care experience');ui.input('Your experience','I found regular cleaning helpful.');
 ui.button('Community member').props.onPress();ui.render();
 ui.button('☐ I accept the guidelines and understand staff must review my submission.').props.onPress();ui.render();
 assert.equal(ui.button('Submit for review').props.disabled,false);
 ui.button('Submit for review').props.onPress();await drainNativeTasks();ui.render();
 assert.equal(submitted.guidelinesAccepted,true);assert.match(ui.text(),/Awaiting review/);
 owner=null;listener(null);ui.render();assert.doesNotMatch(ui.text(),/Cattle bedding/);
 ui.unmount();
});
test('web, mobile and admin are gated, SQL is disposable and never a migration',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 assert.match(read('src/pages/community.astro'),/isSameOriginFormMutation/);
 assert.match(read('src/pages/api/community.ts'),/X-Vetit-Expected-User/);
 assert.match(read('src/pages/index.astro'),/communityEnabled/);
 assert.match(read('src/pages/admin/index.astro'),/Community review/);
 assert.match(read('mobile/App.tsx'),/nativeCommunityEnabled/);
 assert.match(read('supabase/test-project/community-pilot.proposal.sql'),/Disposable loopback marketplace database required/);
});

test('native gateway admits only exact community methods and valid query scopes with a bearer',async()=>{
 const {nativeTestApiRejection}=await import('../src/lib/api/native-test-boundary.ts');
 const status=(path,method='GET',signed=true)=>nativeTestApiRejection(new Request('https://test.invalid'+path,{method,headers:signed?{authorization:'Bearer synthetic.header.signature'}:{}}))?.status;
 assert.equal(status('/api/community?view=feed'),undefined);
 assert.equal(status('/api/community','POST'),undefined);
 assert.equal(status('/api/community','GET',false),401);
 assert.equal(status('/api/community?view=admin'),404);
 assert.equal(status('/api/community?view=thread'),400);
 assert.equal(status('/api/community?view=feed','POST'),400);
 assert.equal(status('/api/community','DELETE'),404);
});

test('block commands and private list use opaque ids, exact scope, actor-bound receipts and paging',()=>{
 const blockId=requestId, command={action:'block',entryId};
 assert.deepEqual(C.communityCommand(command),command);
 assert.throws(()=>C.communityCommand({...command,blockedUserId:actor}));
 assert.throws(()=>C.communityCommand({action:'unblock',entryId}));
 assert.throws(()=>C.communityQuery({view:'blocked',species:'dogs'}));
 const blocked={id:blockId,createdAt:row.createdAt,title:row.title};
 const data={...wire([],'blocked'),blocks:[blocked]};
 assert.deepEqual(C.normalizeCommunityPage(data,C.communityQuery({view:'blocked'}),actor).blocks,[blocked]);
 assert.throws(()=>C.normalizeCommunityPage({...data,blocks:[{...blocked,blockedId:actor}]},C.communityQuery({view:'blocked'}),actor));
 assert.throws(()=>C.normalizeCommunityPage({...data,actorId:entryId},C.communityQuery({view:'blocked'}),actor));
 assert.throws(()=>C.normalizeCommunityPage({...data,rows:[row]},C.communityQuery({view:'blocked'}),actor));
 const receipt={state:'blocked',actorId:actor,entryId,blockId};
 assert.deepEqual(C.normalizeCommunityReceipt(receipt,command,actor),{state:'blocked',entryId,blockId});
 assert.throws(()=>C.normalizeCommunityReceipt({...receipt,entryId:actor},command,actor));
 const un={action:'unblock',blockId};
 assert.deepEqual(C.normalizeCommunityReceipt({state:'unblocked',actorId:actor,blockId},un,actor),{state:'unblocked',blockId});
 assert.throws(()=>C.normalizeCommunityReceipt({state:'unblocked',actorId:actor,blockId:entryId},un,actor));
 const list=Array.from({length:20},(_,i)=>({...blocked,id:'60000000-0000-4000-8000-'+String(i).padStart(12,'0')}));
 const query=C.communityQuery({view:'blocked'}),page=C.normalizeCommunityPage({...data,blocks:list,more:true},query,actor);
 assert.equal(C.nextCommunityQuery(query,page).beforeId,list.at(-1).id);
});
for(const os of ['ios','android'])test('native block and unblock across account-bound views: '+os,async()=>{
 let owner=actor, listener, blocked=false, submissions=[];
 const session={snapshot:()=>owner?{userId:owner}:null,subscribe:fn=>{listener=fn;return()=>{};}};
 const module={...C,createCommunityClient:()=>({
  read:async q=>q.view==='blocked'?{view:'blocked',rows:[],root:null,more:false,blocks:blocked?[{id:requestId,createdAt:row.createdAt,title:row.title}]:[]}:{view:'feed',root:null,rows:blocked?[]:[row],more:false},
  command:async c=>{submissions.push(c);blocked=c.action==='block';return blocked?{state:'blocked',blockId:requestId,entryId}:{state:'unblocked',blockId:requestId};}
 })};
 const ui=mountNativeComponent('NativeCommunity.tsx','NativeCommunity',{session,apiBaseUrl:'https://test.invalid',testApiOrigin:'https://test.invalid',requestId:()=>requestId},{'../../src/lib/community/community.js':module},{Platform:{OS:os}});
 await drainNativeTasks();ui.render();ui.button('Block this member').props.onPress();ui.render();
 assert.equal(submissions.length,0);
 ui.button('Confirm block').props.onPress();await drainNativeTasks();ui.render();
 assert.deepEqual(submissions[0],{action:'block',entryId});assert.doesNotMatch(ui.text(),/Cattle bedding/);
 ui.button('Blocked members').props.onPress();await drainNativeTasks();ui.render();assert.match(ui.text(),/Cattle bedding/);
 ui.button('Unblock member').props.onPress();await drainNativeTasks();ui.render();
 assert.deepEqual(submissions[1],{action:'unblock',blockId:requestId});assert.match(ui.text(),/No blocked members/);
 ui.button('Discussions').props.onPress();await drainNativeTasks();ui.render();assert.match(ui.text(),/Cattle bedding/);
 owner=null;listener(null);ui.render();assert.doesNotMatch(ui.text(),/Cattle bedding/);ui.unmount();
});
