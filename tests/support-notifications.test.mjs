import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as notifications from '../src/lib/support/notifications.js';
import * as intake from '../src/lib/support/intake.js';
import * as history from '../src/lib/support/history.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const owner='a0000000-0000-4000-8000-000000000001',other='a0000000-0000-4000-8000-000000000002',caseId='a0000000-0000-4000-8000-000000000003',origin='https://isolated-test.example.invalid',token='synthetic.header.signature',at='2026-12-26T10:00:00.123456+00:00',readAt='2026-12-26T10:01:00.123456+00:00';
const auth={state:'authenticated',user:{id:owner}},getIdentity=async()=>({userId:owner,accessToken:token});
const olderRow={caseId,version:1,status:'acknowledged',createdAt:at,readAt:null},command={caseId,version:1};
const firstRows=Array.from({length:20},(_,i)=>({...olderRow,caseId:'a0000000-0000-4000-8000-'+String(100+i).padStart(12,'0')}));
const first={state:'available',accountId:owner,rows:firstRows,more:true};
const oldest={state:'available',accountId:owner,rows:[olderRow],more:false};
const readRow={...olderRow,readAt},exact={state:'available',accountId:owner,item:readRow},receipt={state:'read',accountId:owner,item:readRow};
const listQuery={kind:'list',beforeAt:null,beforeCaseId:null,beforeVersion:null},cursor={kind:'list',beforeAt:at,beforeCaseId:firstRows.at(-1).caseId,beforeVersion:1},eventQuery={kind:'event',...command};
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const endpoint=origin+'/api/account/support-notifications';
const get=(q='view=inbox',actor=owner)=>new Request(endpoint+'?'+q,{headers:actor?{'x-vetit-expected-user':actor}:{}});
const post=(body=command,headers={},query='')=>new Request(endpoint+query,{method:'POST',headers:{origin,'content-type':'application/json','x-vetit-expected-user':owner,...headers},body:JSON.stringify(body)});
test('strict notification query, cursor, command and owner-only minimal event projection',()=>{
 for(const query of [listQuery,cursor,eventQuery])assert.deepEqual(notifications.parseSupportNotificationQuery(notifications.supportNotificationParams(query)),query);
 for(const query of ['', 'view=inbox&accountId='+owner,'view=inbox&view=event','view=inbox&beforeAt='+at,'view=event&caseId='+caseId,'view=event&caseId='+caseId+'&version=0','view=event&caseId='+caseId+'&version=01','view=event&caseId='+caseId+'&version=2147483648','view=event&caseId='+caseId+'&version=1&staff=true'])assert.throws(()=>notifications.parseSupportNotificationQuery(new URLSearchParams(query)));
 for(const body of [{...command,actor:owner},{...command,readAt},{...command,version:'1'},{...command,version:0},{...command,caseId:'bad'}])assert.throws(()=>notifications.supportNotificationReadCommand(body));
 assert.deepEqual(notifications.normalizeSupportNotifications({...oldest,rows:[{...olderRow,message:'PRIVATE',actorId:other,eventId:other}]},owner,cursor),{kind:'list',...oldest});
 for(const v of [{...oldest,accountId:other},{...oldest,more:true},{...oldest,rows:[olderRow,olderRow]},{...oldest,rows:[{...olderRow,status:'customer_replied'}]},{...oldest,rows:[{...olderRow,readAt:'2020-01-01T00:00:00Z'}]}])assert.throws(()=>notifications.normalizeSupportNotifications(v,owner,cursor));
 assert.deepEqual(notifications.normalizeSupportNotifications(exact,owner,eventQuery),{kind:'event',...exact});
 assert.throws(()=>notifications.normalizeSupportNotifications({...exact,item:{...readRow,version:2}},owner,eventQuery));
 assert.throws(()=>notifications.normalizeSupportNotificationReceipt({...receipt,item:olderRow},owner,command));
});
test('notification API rejects disabled, unsigned, wrong user, tampering, cross-site and oversized marks before RPC',async()=>{
 let calls=0;const invoke=async q=>{calls++;return{data:q.kind==='mark'?receipt:q.kind==='event'?exact:first,error:null};};
 for(const [request,who,enabled,status] of [[get(),auth,false,503],[get(),{state:'unauthenticated'},true,401],[get('view=inbox',other),auth,true,401],[get('view=inbox&staff=true'),auth,true,400],[post(command,{origin:'https://other.invalid'}),auth,true,403],[post(command,{'sec-fetch-site':'cross-site'}),auth,true,403],[post({...command,readAt}),auth,true,400],[post(command,{},'?caseId='+caseId),auth,true,400],[post({...command,caseId:'x'.repeat(2000)}),auth,true,413],[post(command,{'content-type':'text/plain'}),auth,true,415]]){
  const response=await notifications.supportNotificationsResponse(request,who,enabled,invoke);assert.equal(response.status,status);assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 }
 assert.equal(calls,0);
 const result=await notifications.supportNotificationsResponse(post(),auth,true,invoke);assert.deepEqual(await result.json(),{apiVersion:1,...receipt});
 assert.equal((await notifications.supportNotificationsResponse(post(),auth,true,async()=>({data:{state:'not_found'}}))).status,404);
 assert.equal((await notifications.supportNotificationsResponse(post(),auth,true,async()=>({data:{...receipt,accountId:other}}))).status,503);
});
test('actual Test gateway and proposed RPC route independently verify signed owner, exact page and read scope',async()=>{
 const code=read('src/pages/api/account/support-notifications.ts').replaceAll('import.meta.env','env'),compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 let signed=true,verified=0,reads=0,writes=0;const db={},exports={};
 const deps={'../../../lib/support/intake.js':intake,'../../../lib/support/notifications.js':notifications,'../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>{verified++;return signed?{...auth,supabase:db}:{state:'unauthenticated'};}},'../../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async(client,name,args)=>{
  assert.equal(client,db);
  if(name==='vetit_my_support_notifications'){reads++;assert.deepEqual(args,{p_before_at:at,p_before_case_id:cursor.beforeCaseId,p_before_version:1});return{data:oldest,error:null};}
  assert.deepEqual(args,{p_case_id:caseId,p_version:1});
  if(name==='vetit_mark_support_notification_read'){writes++;return{data:receipt,error:null};}
  assert.equal(name,'vetit_my_support_notification');reads++;return{data:exact,error:null};
 }}};
 new Function('require','exports','env',compiled)(name=>deps[name],exports,{PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_SUPPORT_INTAKE:'true'});
 const fetchImpl=async(url,init)=>{const request=new Request(url,init);return nativeTestApiRejection(request)??exports[request.method]({request,cookies:{}});};
 const options={baseUrl:origin,expectedUserId:owner,accessToken:token,fetchImpl};
 assert.deepEqual(await notifications.requestSupportNotifications({...options,query:cursor}),{kind:'list',...oldest});
 assert.deepEqual(await notifications.requestSupportNotifications({...options,command}),receipt);
 assert.deepEqual(await notifications.requestSupportNotifications({...options,query:eventQuery}),{kind:'event',...exact});
 assert.equal(verified,3);assert.equal(reads,2);assert.equal(writes,1);
 signed=false;await assert.rejects(notifications.requestSupportNotifications({...options,command}));assert.equal(verified,4);assert.equal(writes,1);
 for(const [path,method,headers,status] of [['/api/account/support-notifications?view=inbox','GET',{},401],['/api/account/support-notifications?view=inbox&staff=true','GET',{authorization:'Bearer '+token},400],['/api/account/support-notifications?view=inbox','POST',{authorization:'Bearer '+token},400],['/api/account/support-notifications','PATCH',{authorization:'Bearer '+token},404],['/admin/support-case','POST',{authorization:'Bearer '+token},404]])assert.equal(nativeTestApiRejection(new Request(origin+path,{method,headers})).status,status);
});
function driver({mutate,identity=getIdentity,failExact=false}={}){
 let current=olderRow,writes=0;const actions=[],states=[];
 const request=async o=>{
  actions.push(o.command?{kind:'mark',...o.command}:o.query);
  if(o.command){writes++;assert.deepEqual(o.command,command);if(mutate)return mutate(v=>{current=v;});current=readRow;return receipt;}
  if(o.query.kind==='event'){if(failExact)throw Error('read unavailable');return{state:'available',accountId:owner,item:current};}
  if(o.query.beforeCaseId)return{...oldest,rows:[current]};return first;
 };
 const host=notifications.createSupportNotificationWorkspace({baseUrl:origin,getIdentity:identity,render:s=>states.push(s),request});
 return{host,actions,states,request,writes:()=>writes};
}
test('older-page marks require currently verified row and exact independent fresh read; duplicate taps and already-read marks do nothing',async()=>{
 const d=driver();await d.host.newest();await d.host.markRead(caseId,1);assert.equal(d.writes(),0);
 await d.host.older();await d.host.markRead(caseId,2);assert.equal(d.writes(),0);
 await Promise.all([d.host.markRead(caseId,1),d.host.markRead(caseId,1),d.host.newest()]);
 assert.equal(d.writes(),1);assert.deepEqual(d.actions,[listQuery,cursor,{kind:'mark',...command},eventQuery,cursor]);assert.equal(d.states.at(-1).notice,'read');assert.equal(d.states.at(-1).page.rows[0].readAt,readAt);
 await d.host.markRead(caseId,1);assert.equal(d.writes(),1);d.host.dispose();
});
test('lost or mismatching read receipts do not claim success; explicit read-only recheck recovers, account and lifecycle hide late results',async()=>{
 for(const kind of ['lost','mismatch']){
  const d=driver({mutate:async set=>{if(kind==='lost'){set(readRow);throw Error('lost response');}return receipt;}});
  await d.host.newest();await d.host.older();await d.host.markRead(caseId,1);assert.equal(d.states.at(-1).phase,'uncertain');
  await d.host.markRead(caseId,1);assert.equal(d.writes(),1);await d.host.recheck();assert.equal(d.states.at(-1).notice,kind==='lost'?'read':'unread');assert.equal(d.writes(),1);d.host.dispose();
 }
 let actor=owner;const changed=driver({identity:async()=>({userId:actor}),mutate:async set=>{set(readRow);actor=other;return receipt;}});
 await changed.host.newest();await changed.host.older();await changed.host.markRead(caseId,1);assert.equal(changed.states.at(-1).phase,'uncertain');await changed.host.recheck();assert.equal(changed.states.at(-1).phase,'uncertain');changed.host.dispose();
 let resolve;const delayed=driver({mutate:()=>new Promise(r=>{resolve=r;})});await delayed.host.newest();await delayed.host.older();const pending=delayed.host.markRead(caseId,1);await drainNativeTasks();delayed.host.clear();resolve(receipt);await pending;assert.equal(delayed.states.at(-1).phase,'idle');delayed.host.dispose();
});
for(const platform of ['ios','android'])test('actual native inbox pages old notification, marks read once and opens exact conversation '+platform,async()=>{
 const d=driver(),session={snapshot:()=>({userId:owner}),getSession:getIdentity,subscribe:()=>()=>{}},opened=[];
 const ui=mountNativeComponent('NativeSupportNotifications.tsx','NativeSupportNotifications',{session,apiBaseUrl:origin,testApiOrigin:origin,onBack:()=>{},onOpenCase:id=>opened.push(id)},{
 '../../src/lib/support/intake.js':intake,'../../src/lib/support/notifications.js':{...notifications,createSupportNotificationWorkspace:o=>notifications.createSupportNotificationWorkspace({...o,request:d.request})}
 },{Platform:{OS:platform}});
 await drainNativeTasks();ui.render();assert.ok(ui.button('Older notifications'));ui.button('Older notifications').props.onPress();await drainNativeTasks();ui.render();
 assert.ok(ui.text().includes('Unread'));ui.button('Mark as read').props.onPress();await drainNativeTasks();ui.render();
 assert.equal(d.writes(),1);assert.ok(ui.text().includes('Read status confirmed.'));assert.equal(ui.button('Mark as read'),undefined);
 ui.button('View case conversation').props.onPress();ui.render();assert.deepEqual(opened,[caseId]);assert.ok(!ui.text().includes('Acknowledged by support'));ui.unmount();d.host.dispose();
});
test('actual native support navigation opens inbox and then owner-scoped exact historical conversation',async()=>{
 const session={snapshot:()=>({userId:owner}),getSession:getIdentity,subscribe:()=>()=>{}};
 const ui=mountNativeComponent('NativeSupport.tsx','NativeSupport',{session,apiBaseUrl:origin,testApiOrigin:origin,requestId:()=>caseId},{
 '../../src/lib/support/intake.js':{...intake,createSupportWorkspace:o=>intake.createSupportWorkspace({...o,request:async()=>({state:'available',accountId:owner,rows:[]})})}
 });
 await drainNativeTasks();ui.render();ui.button('Support notifications').props.onPress();ui.render();const inbox=ui.nodes().find(n=>n.type==='NativeSupportNotifications');assert.ok(inbox);inbox.props.onOpenCase(caseId);ui.render();
 const thread=ui.nodes().find(n=>n.type==='NativeSupportHistory');assert.equal(thread.props.initialCaseId,caseId);thread.props.onBack();ui.render();assert.ok(ui.nodes().some(n=>n.type==='NativeSupportNotifications'));ui.unmount();
 const requests=[],detail={state:'available',accountId:owner,caseId,topic:'order',createdAt:at,caseVersion:1,caseStatus:'acknowledged',initialMessage:'Synthetic private original message',events:[{version:1,status:'acknowledged',createdAt:at,message:'Synthetic private staff reply'}],more:false};
 const direct=mountNativeComponent('NativeSupportHistory.tsx','NativeSupportHistory',{session,apiBaseUrl:origin,testApiOrigin:origin,initialCaseId:caseId,onBack:()=>{}},{
 '../../src/lib/support/intake.js':intake,'../../src/lib/support/history.js':{...history,createSupportHistoryWorkspace:o=>history.createSupportHistoryWorkspace({...o,request:async v=>{requests.push(v.query);return detail;}})}
 });
 await drainNativeTasks();direct.render();assert.deepEqual(requests,[{kind:'case',caseId,beforeVersion:null}]);assert.ok(direct.text().includes(detail.initialMessage));direct.appState('background');assert.ok(!direct.text().includes(detail.initialMessage));direct.unmount();
});
test('actual browser inbox uses text-only DOM, exact safe case link, read confirmation and clears on background',async()=>{
 const code=read('src/pages/support/notifications.astro').match(/<script>([\s\S]*?)<\/script>/)[1],compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const node=tag=>({tag,children:[],textContent:'',hidden:false,disabled:false,handlers:{},replaceChildren(){this.children=[];},append(x){this.children.push(x);},setAttribute(){},addEventListener(k,fn){this.handlers[k]=fn;}});
 const nodes=new Map(['workspace','status','content','newest','older','recheck'].map(id=>['notify-'+id,node(id)])),events={};
 const document={hidden:false,getElementById:id=>nodes.get(id),createElement:node,addEventListener(k,fn){events[k]=fn;}},window={addEventListener(){}},location={origin};
 const d=driver();const fake={...notifications,createSupportNotificationWorkspace:o=>notifications.createSupportNotificationWorkspace({...o,getIdentity,request:d.request})};
 new Function('require','exports','document','window','location','fetch',compiled)(name=>name.endsWith('intake.js')?intake:fake,{},document,window,location,()=>{throw Error('unexpected fetch');});
 await drainNativeTasks();nodes.get('notify-older').handlers.click();await drainNativeTasks();
 const content=nodes.get('notify-content'),card=content.children[0],link=card.children.find(n=>n.tag==='a'),mark=card.children.find(n=>n.tag==='button');
 assert.equal(link.href,'/support/history?caseId='+caseId);mark.handlers.click();await drainNativeTasks();
 assert.equal(nodes.get('notify-status').textContent,'Read status confirmed.');assert.equal(content.children[0].children.some(n=>n.tag==='button'),false);assert.equal(d.writes(),1);
 document.hidden=true;events.visibilitychange();assert.equal(content.children.length,0);assert.doesNotMatch(read('src/pages/support/notifications.astro'),/innerHTML|set:html/);d.host.dispose();
});
test('web direct notification link is read-only and cannot bypass exact owner verification',async()=>{
 const code=read('src/pages/support/history.astro').match(/<script>([\s\S]*?)<\/script>/)[1],compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const node=()=>({children:[],textContent:'',hidden:false,disabled:false,handlers:{},replaceChildren(){this.children=[];},append(x){this.children.push(x);},setAttribute(){},addEventListener(k,fn){this.handlers[k]=fn;}});
 const nodes=new Map(['workspace','status','content','list','newest','older','recheck'].map(id=>['history-'+id,node()])),events={},document={hidden:false,getElementById:id=>nodes.get(id),createElement:node,addEventListener(k,fn){events[k]=fn;}},window={addEventListener(){}},location={origin,search:'?caseId='+caseId};
 const requests=[];
 const fake={...history,createSupportHistoryWorkspace:o=>history.createSupportHistoryWorkspace({...o,getIdentity,request:async v=>{requests.push(v.query);return{state:'not_found'};}})};
 new Function('require','exports','document','window','location','fetch',compiled)(name=>name.endsWith('intake.js')?intake:fake,{},document,window,location,()=>{throw Error('unexpected fetch');});
 await drainNativeTasks();assert.deepEqual(requests,[{kind:'case',caseId,beforeVersion:null}]);assert.equal(nodes.get('history-content').children.length,0);assert.match(nodes.get('history-status').textContent,/unavailable/i);
});
