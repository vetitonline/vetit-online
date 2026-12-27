import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as notifications from '../src/lib/buyer/payment-notifications.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const owner='a0000000-0000-4000-8000-000000000001',other='a0000000-0000-4000-8000-000000000002',caseId='a0000000-0000-4000-8000-000000000003',origin='https://isolated-test.example.invalid',token='synthetic.header.signature',at='2026-12-26T10:00:00.123456+00:00',readAt='2026-12-26T10:01:00.123456+00:00';
const auth={state:'authenticated',user:{id:owner}},getIdentity=async()=>({userId:owner,accessToken:token});
const olderRow={source:'refund',orderId:other,referenceId:caseId,status:'refund_processed',amountMinor:50000,currency:'INR',createdAt:at,readAt:null},command={source:'refund',orderId:other,referenceId:caseId};
const firstRows=Array.from({length:20},(_,i)=>({...olderRow,referenceId:'a0000000-0000-4000-8000-'+String(100+i).padStart(12,'0')}));
const first={state:'available',accountId:owner,rows:firstRows,more:true};
const oldest={state:'available',accountId:owner,rows:[olderRow],more:false};
const readRow={...olderRow,readAt},exact={state:'available',accountId:owner,item:readRow},receipt={state:'read',accountId:owner,item:readRow};
const listQuery={kind:'list',beforeAt:null,beforeSource:null,beforeOrder:null,beforeId:null},cursor={kind:'list',beforeAt:at,beforeSource:'refund',beforeOrder:other,beforeId:firstRows.at(-1).referenceId},eventQuery={kind:'event',...command};
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const endpoint=origin+'/api/buyer/payment-notifications';
const get=(q='view=inbox',actor=owner)=>new Request(endpoint+'?'+q,{headers:actor?{'x-vetit-expected-user':actor}:{}});
const post=(body=command,headers={},query='')=>new Request(endpoint+query,{method:'POST',headers:{origin,'content-type':'application/json','x-vetit-expected-user':owner,...headers},body:JSON.stringify(body)});
test('strict notification query, cursor, command and owner-only minimal event projection',()=>{
 for(const query of [listQuery,cursor,eventQuery])assert.deepEqual(notifications.parsePaymentNotificationQuery(notifications.paymentNotificationParams(query)),query);
 for(const query of ['', 'view=inbox&accountId='+owner,'view=inbox&view=event','view=inbox&beforeAt='+at,'view=event&referenceId='+caseId,'view=event&referenceId='+caseId+'&source=bogus','view=event&referenceId=bad&source=order','view=event&referenceId='+caseId+'&source=parcel&staff=true'])assert.throws(()=>notifications.parsePaymentNotificationQuery(new URLSearchParams(query)));
 for(const body of [{...command,amountMinor:100},{...command,currency:'USD'},{...command,actor:owner},{...command,readAt},{...command,source:'bad'},{...command,source:null},{...command,referenceId:'bad'}])assert.throws(()=>notifications.paymentNotificationReadCommand(body));
 assert.deepEqual(notifications.normalizePaymentNotifications({...oldest,rows:[{...olderRow,providerPaymentId:'PRIVATE',providerRefundId:'PRIVATE',bankReference:'PRIVATE',bodyDigest:'PRIVATE'}]},owner,cursor),{kind:'list',...oldest});
 for(const v of [{...oldest,accountId:other},{...oldest,more:true},{...oldest,rows:[olderRow,olderRow]},{...oldest,rows:[{...olderRow,status:'refund_pending'}]},{...oldest,rows:[{...olderRow,readAt:'2020-01-01T00:00:00Z'}]}])assert.throws(()=>notifications.normalizePaymentNotifications(v,owner,cursor));
 assert.deepEqual(notifications.normalizePaymentNotifications(exact,owner,eventQuery),{kind:'event',...exact});
 assert.throws(()=>notifications.normalizePaymentNotifications({...exact,item:{...readRow,referenceId:other}},owner,eventQuery));
 assert.throws(()=>notifications.normalizePaymentNotificationReceipt({...receipt,item:olderRow},owner,command));
});
test('notification API rejects disabled, unsigned, wrong user, tampering, cross-site and oversized marks before RPC',async()=>{
 let calls=0;const invoke=async q=>{calls++;return{data:q.kind==='mark'?receipt:q.kind==='event'?exact:first,error:null};};
 for(const [request,who,enabled,status] of [[get(),auth,false,503],[get(),{state:'unauthenticated'},true,401],[get('view=inbox',other),auth,true,401],[get('view=inbox&staff=true'),auth,true,400],[post(command,{origin:'https://other.invalid'}),auth,true,403],[post(command,{'sec-fetch-site':'cross-site'}),auth,true,403],[post({...command,readAt}),auth,true,400],[post(command,{},'?caseId='+caseId),auth,true,400],[post({...command,referenceId:'x'.repeat(2000)}),auth,true,413],[post(command,{'content-type':'text/plain'}),auth,true,415]]){
  const response=await notifications.paymentNotificationsResponse(request,who,enabled,invoke);assert.equal(response.status,status);assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 }
 assert.equal(calls,0);
 const result=await notifications.paymentNotificationsResponse(post(),auth,true,invoke);assert.deepEqual(await result.json(),{apiVersion:1,...receipt});
 assert.equal((await notifications.paymentNotificationsResponse(post(),auth,true,async()=>({data:{state:'not_found'}}))).status,404);
 assert.equal((await notifications.paymentNotificationsResponse(post(),auth,true,async()=>({data:{...receipt,accountId:other}}))).status,503);
});
test('actual Test gateway and proposed RPC route independently verify signed owner, exact page and read scope',async()=>{
 const code=read('src/pages/api/buyer/payment-notifications.ts').replaceAll('import.meta.env','env'),compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 let signed=true,verified=0,reads=0,writes=0;const db={},exports={};
 const deps={'../../../lib/buyer/payment-notifications.js':notifications,'../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>{verified++;return signed?{...auth,supabase:db}:{state:'unauthenticated'};}},'../../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async(client,name,args)=>{
  assert.equal(client,db);
  if(name==='vetit_my_payment_notifications'){reads++;assert.deepEqual(args,{p_before_at:at,p_before_source:cursor.beforeSource,p_before_order:cursor.beforeOrder,p_before_id:cursor.beforeId});return{data:oldest,error:null};}
  assert.deepEqual(args,{p_source:'refund',p_order_id:other,p_reference_id:caseId});
  if(name==='vetit_mark_payment_notification_read'){writes++;return{data:receipt,error:null};}
  assert.equal(name,'vetit_my_payment_notification');reads++;return{data:exact,error:null};
 }}};
 new Function('require','exports','env',compiled)(name=>deps[name],exports,{PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_PAYMENT_NOTIFICATIONS:'true'});
 const fetchImpl=async(url,init)=>{const request=new Request(url,init);return nativeTestApiRejection(request)??exports[request.method]({request,cookies:{}});};
 const options={baseUrl:origin,expectedUserId:owner,accessToken:token,fetchImpl};
 assert.deepEqual(await notifications.requestPaymentNotifications({...options,query:cursor}),{kind:'list',...oldest});
 assert.deepEqual(await notifications.requestPaymentNotifications({...options,command}),receipt);
 assert.deepEqual(await notifications.requestPaymentNotifications({...options,query:eventQuery}),{kind:'event',...exact});
 assert.equal(verified,3);assert.equal(reads,2);assert.equal(writes,1);
 signed=false;await assert.rejects(notifications.requestPaymentNotifications({...options,command}));assert.equal(verified,4);assert.equal(writes,1);
 for(const [path,method,headers,status] of [['/api/buyer/payment-notifications?view=inbox','GET',{},401],['/api/buyer/payment-notifications?view=inbox&staff=true','GET',{authorization:'Bearer '+token},400],['/api/buyer/payment-notifications?view=inbox','POST',{authorization:'Bearer '+token},400],['/api/buyer/payment-notifications','PATCH',{authorization:'Bearer '+token},404],['/admin/support-case','POST',{authorization:'Bearer '+token},404]])assert.equal(nativeTestApiRejection(new Request(origin+path,{method,headers})).status,status);
});
function driver({mutate,identity=getIdentity,failExact=false}={}){
 let current=olderRow,writes=0;const actions=[],states=[];
 const request=async o=>{
  actions.push(o.command?{kind:'mark',...o.command}:o.query);
  if(o.command){writes++;assert.deepEqual(o.command,command);if(mutate)return mutate(v=>{current=v;});current=readRow;return receipt;}
  if(o.query.kind==='event'){if(failExact)throw Error('read unavailable');return{state:'available',accountId:owner,item:current};}
  if(o.query.beforeId)return{...oldest,rows:[current]};return first;
 };
 const host=notifications.createPaymentNotificationWorkspace({baseUrl:origin,getIdentity:identity,render:s=>states.push(s),request});
 return{host,actions,states,request,writes:()=>writes};
}
test('older-page marks require currently verified row and exact independent fresh read; duplicate taps and already-read marks do nothing',async()=>{
 const d=driver();await d.host.newest();await d.host.markRead(command);assert.equal(d.writes(),0);
 await d.host.older();await d.host.markRead({...command,orderId:owner});assert.equal(d.writes(),0);
 await Promise.all([d.host.markRead(command),d.host.markRead(command),d.host.newest()]);
 assert.equal(d.writes(),1);assert.deepEqual(d.actions,[listQuery,cursor,{kind:'mark',...command},eventQuery,cursor]);assert.equal(d.states.at(-1).notice,'read');assert.equal(d.states.at(-1).page.rows[0].readAt,readAt);
 await d.host.markRead(command);assert.equal(d.writes(),1);d.host.dispose();
});
test('lost or mismatching read receipts do not claim success; explicit read-only recheck recovers, account and lifecycle hide late results',async()=>{
 for(const kind of ['lost','mismatch']){
  const d=driver({mutate:async set=>{if(kind==='lost'){set(readRow);throw Error('lost response');}return receipt;}});
  await d.host.newest();await d.host.older();await d.host.markRead(command);assert.equal(d.states.at(-1).phase,'uncertain');
  await d.host.markRead(command);assert.equal(d.writes(),1);await d.host.recheck();assert.equal(d.states.at(-1).notice,kind==='lost'?'read':'unread');assert.equal(d.writes(),1);d.host.dispose();
 }
 let actor=owner;const changed=driver({identity:async()=>({userId:actor}),mutate:async set=>{set(readRow);actor=other;return receipt;}});
 await changed.host.newest();await changed.host.older();await changed.host.markRead(command);assert.equal(changed.states.at(-1).phase,'uncertain');await changed.host.recheck();assert.equal(changed.states.at(-1).phase,'uncertain');changed.host.dispose();
 let resolve;const delayed=driver({mutate:()=>new Promise(r=>{resolve=r;})});await delayed.host.newest();await delayed.host.older();const pending=delayed.host.markRead(command);await drainNativeTasks();delayed.host.clear();resolve(receipt);await pending;assert.equal(delayed.states.at(-1).phase,'idle');delayed.host.dispose();
});
for(const platform of ['ios','android'])test('actual native inbox pages old notification, marks read once and opens exact order '+platform,async()=>{
 const d=driver(),session={snapshot:()=>({userId:owner}),getSession:getIdentity,subscribe:()=>()=>{}},opened=[];
 const ui=mountNativeComponent('NativePaymentNotifications.tsx','NativePaymentNotifications',{session,apiBaseUrl:origin,testApiOrigin:origin,},{
 '../../src/lib/buyer/payment-notifications.js':{...notifications,createPaymentNotificationWorkspace:o=>notifications.createPaymentNotificationWorkspace({...o,request:d.request})}
 },{Platform:{OS:platform}});
 await drainNativeTasks();ui.render();assert.ok(ui.button('Older notifications'));ui.button('Older notifications').props.onPress();await drainNativeTasks();ui.render();
 assert.ok(ui.text().includes('Unread'));ui.button('Mark as read').props.onPress();await drainNativeTasks();ui.render();
 assert.equal(d.writes(),1);assert.ok(ui.text().includes('Read status confirmed.'));assert.equal(ui.button('Mark as read'),undefined);
 ui.button('View order').props.onPress();ui.render();assert.equal(ui.nodes().find(n=>n.type==='NativeBuyerOrders').props.initialOrderId,other);assert.ok(!ui.text().includes('Refund processed — recorded'));ui.unmount();d.host.dispose();
});
test('actual browser inbox uses text-only DOM, exact safe order link, read confirmation and clears on background',async()=>{
 const code=read('src/pages/orders/payment-notifications.astro').match(/<script>([\s\S]*?)<\/script>/)[1],compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const node=tag=>({tag,children:[],textContent:'',hidden:false,disabled:false,handlers:{},replaceChildren(){this.children=[];},append(x){this.children.push(x);},setAttribute(){},addEventListener(k,fn){this.handlers[k]=fn;}});
 const nodes=new Map(['workspace','status','content','newest','older','recheck'].map(id=>['notify-'+id,node(id)])),events={};
 const document={hidden:false,getElementById:id=>nodes.get(id),createElement:node,addEventListener(k,fn){events[k]=fn;}},window={addEventListener(){}},location={origin};
 const d=driver();const fake={...notifications,createPaymentNotificationWorkspace:o=>notifications.createPaymentNotificationWorkspace({...o,getIdentity,request:d.request})};
 new Function('require','exports','document','window','location','fetch',compiled)(name=>name.endsWith('workspace-copy.js')?{formatWorkspaceMoney:(n)=>String(n)}:fake,{},document,window,location,()=>{throw Error('unexpected fetch');});
 await drainNativeTasks();nodes.get('notify-older').handlers.click();await drainNativeTasks();
 const content=nodes.get('notify-content'),card=content.children[0],link=card.children.find(n=>n.tag==='a'),mark=card.children.find(n=>n.tag==='button');
 assert.equal(link.href,'/orders?orderId='+other);mark.handlers.click();await drainNativeTasks();
 assert.equal(nodes.get('notify-status').textContent,'Read status confirmed.');assert.equal(content.children[0].children.some(n=>n.tag==='button'),false);assert.equal(d.writes(),1);
 document.hidden=true;events.visibilitychange();assert.equal(content.children.length,0);assert.doesNotMatch(read('src/pages/orders/payment-notifications.astro'),/innerHTML|set:html/);d.host.dispose();
});
test('payment notices are independent, Test-only and native revision gated; source collisions are distinct',()=>{
 assert.equal(notifications.paymentNotificationsEnabled(TEST_SUPABASE_ORIGIN,'true'),true);
 for(const [origin,flag] of [[TEST_SUPABASE_ORIGIN,'false'],[TEST_SUPABASE_ORIGIN,true],['https://vetit.online','true']])assert.equal(notifications.paymentNotificationsEnabled(origin,flag),false);
 assert.equal(notifications.nativePaymentNotificationsEnabled(TEST_SUPABASE_ORIGIN,'true','a'.repeat(40)),true);
 assert.equal(notifications.nativePaymentNotificationsEnabled(TEST_SUPABASE_ORIGIN,'true','unverified'),false);
 const capture={...olderRow,source:'payment',orderId:caseId,referenceId:caseId,status:'capture_recorded',amountMinor:105000};
 const collision={...olderRow,orderId:owner};
 assert.deepEqual(notifications.normalizePaymentNotifications({...oldest,rows:[capture,olderRow,collision]},owner,listQuery).rows,[capture,olderRow,collision]);
 for(const invalid of [{...capture,orderId:other},{...capture,status:'refund_processed'},{...olderRow,amountMinor:0},{...olderRow,amountMinor:1.1},{...olderRow,amountMinor:Number.MAX_SAFE_INTEGER+1},{...olderRow,currency:'USD'},{...olderRow,status:'pending'}])assert.throws(()=>notifications.normalizePaymentNotifications({...oldest,rows:[invalid]},owner,listQuery));
 assert.throws(()=>notifications.normalizePaymentNotificationReceipt({...receipt,item:{...readRow,orderId:owner}},owner,command));
 assert.match(notifications.paymentNotificationCopy('en').notice,/does not confirm that money has reached/);
 assert.match(read('src/pages/account.astro'),/paymentNotificationsEnabled\(.*VETIT_TEST_PAYMENT_NOTIFICATIONS/);
 assert.match(read('src/pages/orders/payment-notifications.astro'),/sign in to view notifications/i);
});

for(const platform of ['ios','android'])test('notification detail scope closes on background or switched identity payment '+platform,async()=>{
 let actor=owner,reads=0,writes=0;const listeners=new Set();
 const session={snapshot:()=>actor?{userId:actor}:null,getSession:async()=>{if(!actor)throw Error('signed out');return{userId:actor,accessToken:token};},subscribe:f=>{listeners.add(f);return()=>listeners.delete(f);}};
 const change=next=>{actor=next;for(const l of [...listeners])l(next?{userId:next}:null);};
 const ui=mountNativeComponent('NativePaymentNotifications.tsx','NativePaymentNotifications',{session,apiBaseUrl:origin,testApiOrigin:origin},{
  '../../src/lib/buyer/payment-notifications.js':{...notifications,createPaymentNotificationWorkspace:o=>notifications.createPaymentNotificationWorkspace({...o,request:async options=>{
   if(options.command){writes++;throw Error('unexpected write');}reads++;assert.equal(options.expectedUserId,actor);
   return {state:'available',accountId:actor,rows:actor===owner?[olderRow]:[],more:false};
  }})}
 },{Platform:{OS:platform}});
 await drainNativeTasks();ui.render();
 const staleOpen=ui.button('View order'),staleMark=ui.button('Mark as read');
 assert.ok(staleOpen&&staleMark);staleOpen.props.onPress();ui.render();
 assert.equal(ui.nodes().find(n=>n.type==='NativeBuyerOrders')?.props.initialOrderId,other);
 const before=reads;ui.appState('background');await drainNativeTasks();ui.render();
 assert.equal(ui.nodes().find(n=>n.type==='NativeBuyerOrders'),undefined);
 assert.equal(ui.button('View order'),undefined);assert.equal(reads,before);
 staleOpen.props.onPress();staleMark.props.onPress();assert.equal(writes,0);
 ui.appState('active');await drainNativeTasks();ui.render();assert.ok(ui.button('View order'));
 ui.button('View order').props.onPress();ui.render();assert.ok(ui.nodes().find(n=>n.type==='NativeBuyerOrders'));
 change(other);ui.render();await drainNativeTasks();ui.render();
 assert.equal(ui.nodes().find(n=>n.type==='NativeBuyerOrders'),undefined);assert.equal(ui.button('View order'),undefined);
 staleOpen.props.onPress();staleMark.props.onPress();await drainNativeTasks();ui.render();
 assert.equal(ui.nodes().find(n=>n.type==='NativeBuyerOrders'),undefined);assert.equal(writes,0);
 change(null);ui.render();assert.equal(ui.button('View order'),undefined);ui.unmount();
});
