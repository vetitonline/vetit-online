import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as history from '../src/lib/support/history.js';
import * as intake from '../src/lib/support/intake.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const owner='90000000-0000-4000-8000-000000000001',other='90000000-0000-4000-8000-000000000002',caseId='90000000-0000-4000-8000-000000000003',origin='https://isolated-test.example.invalid',at='2026-12-26T10:00:00.123456+00:00';
const listQuery={kind:'list',beforeAt:null,beforeId:null},detailQuery={kind:'case',caseId,beforeVersion:null};
const row={caseId,topic:'order',createdAt:at,caseVersion:23,caseStatus:'acknowledged'};
const list={state:'available',accountId:owner,rows:[row],more:false};
const update=i=>({version:i,status:i%2===1?'acknowledged':'customer_replied',createdAt:at,message:'Synthetic conversation message '+i});
const detail={state:'available',accountId:owner,...row,initialMessage:'Synthetic initial request',events:Array.from({length:20},(_,i)=>update(23-i)),more:true};
const older={...detail,events:[update(3),update(2),update(1)],more:false},olderQuery={...detailQuery,beforeVersion:4};
const auth={state:'authenticated',user:{id:owner}},getIdentity=async()=>({userId:owner,accessToken:'synthetic.header.signature'});
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const req=(query='view=cases',user=owner,method='GET')=>new Request(origin+'/api/account/support-history?'+query,{method,headers:user?{'x-vetit-expected-user':user}:{}});
test('strict history query and cursor validation, clean projections and contiguous event pages',()=>{
 assert.deepEqual(history.parseSupportHistoryQuery(new URLSearchParams('view=cases')),listQuery);
 assert.deepEqual(history.parseSupportHistoryQuery(history.supportHistoryParams(olderQuery)),olderQuery);
 for(const q of ['', 'view=cases&accountId='+owner,'view=cases&view=case','view=cases&beforeId='+caseId,'view=case','view=case&caseId=bad','view=case&caseId='+caseId+'&beforeVersion=1','view=case&caseId='+caseId+'&beforeVersion=2.5','view=case&caseId='+caseId+'&beforeVersion=02','view=case&caseId='+caseId+'&beforeVersion=3&beforeVersion=4','view=case&caseId='+caseId+'&staff=true']) assert.throws(()=>history.parseSupportHistoryQuery(new URLSearchParams(q)));
 assert.deepEqual(history.normalizeSupportHistoryPage({...list,rows:[{...row,message:'PRIVATE',clientRequestId:other}]},owner,listQuery),{kind:'list',...list});
 assert.throws(()=>history.normalizeSupportHistoryPage(list,other,listQuery));
 assert.throws(()=>history.normalizeSupportHistoryPage({...list,rows:[row,row]},owner,listQuery));
 assert.throws(()=>history.normalizeSupportHistoryPage({...list,more:true},owner,listQuery));
 const raw={...detail,events:detail.events.map(e=>({...e,actorId:other,eventId:other}))};
 assert.deepEqual(history.normalizeSupportThread(raw,detailQuery,owner),{kind:'case',...detail});
 assert.deepEqual(history.normalizeSupportThread(older,olderQuery,owner),{kind:'case',...older});
 for(const wrong of [{...detail,caseId:other},{...detail,accountId:other},{...detail,more:false},{...detail,events:[...detail.events.slice(1),update(3)]},{...detail,events:[{...detail.events[0],status:'resolved'},...detail.events.slice(1)]}])assert.throws(()=>history.normalizeSupportThread(wrong,detailQuery,owner));
 const empty={...detail,caseVersion:0,caseStatus:'received',events:[],more:false};assert.deepEqual(history.normalizeSupportThread(empty,detailQuery,owner),{kind:'case',...empty});
});
test('history API rejects unauthorized actor, foreign case, query tampering and non-GET mutations',async()=>{
 let calls=0;const invoke=async q=>{calls++;return{data:q.kind==='list'?list:detail,error:null};};
 for(const [request,who,enabled,status] of [[req(),auth,false,503],[req(),{state:'unauthenticated'},true,401],[req('view=cases',other),auth,true,401],[req('view=cases&accountId='+other),auth,true,400],[req('view=case&caseId=bad'),auth,true,400],[req('view=cases',owner,'POST'),auth,true,405]]){
  const res=await history.supportHistoryResponse(request,who,enabled,invoke);assert.equal(res.status,status);assert.equal(res.headers.get('cache-control'),'private, no-store');
 }
 assert.equal(calls,0);
 const res=await history.supportHistoryResponse(req('view=case&caseId='+caseId),auth,true,invoke);assert.deepEqual(await res.json(),{apiVersion:1,kind:'case',...detail});
 assert.equal((await history.supportHistoryResponse(req('view=case&caseId='+caseId),auth,true,async()=>({data:{state:'not_found'}}))).status,404);
 assert.equal((await history.supportHistoryResponse(req('view=case&caseId='+caseId),auth,true,async()=>({data:{...detail,accountId:other}}))).status,503);
});
test('actual native gateway and API route allow only verified read scopes and no staff endpoint',async()=>{
 const source=read('src/pages/api/account/support-history.ts').replaceAll('import.meta.env','env'),compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 let verified=0,calls=0,signed=true;const db={},exports={},env={PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_SUPPORT_INTAKE:'true'};
 const deps={'../../../lib/support/intake.js':intake,'../../../lib/support/history.js':history,'../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>{verified++;return signed?{...auth,supabase:db}:{state:'unauthenticated'};}},'../../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async(client,name,args)=>{assert.equal(client,db);calls++;if(name==='vetit_my_support_case_page'){assert.deepEqual(args,{p_before_at:null,p_before_id:null});return{data:list,error:null};}assert.equal(name,'vetit_my_support_case_thread');assert.deepEqual(args,{p_case_id:caseId,p_before_version:4});return{data:older,error:null};}}};
 new Function('require','exports','env',compiled)(name=>deps[name],exports,env);
 const fetchImpl=async(url,init)=>{const request=new Request(url,init);return nativeTestApiRejection(request)??exports.GET({request,cookies:{}});};
 const options={baseUrl:origin,expectedUserId:owner,accessToken:'synthetic.header.signature',fetchImpl};
 assert.deepEqual(await history.requestSupportHistory({...options,query:listQuery}),{kind:'list',...list});
 assert.deepEqual(await history.requestSupportHistory({...options,query:olderQuery}),{kind:'case',...older});
 assert.equal(verified,2);assert.equal(calls,2);
 signed=false;await assert.rejects(history.requestSupportHistory({...options,query:listQuery}));assert.equal(verified,3);assert.equal(calls,2);
 for(const [path,method,headers,status] of [['/api/account/support-history?view=cases','GET',{},401],['/api/account/support-history?view=cases','POST',{authorization:'Bearer synthetic.header.signature'},404],['/api/account/support-history?view=cases&staff=true','GET',{authorization:'Bearer synthetic.header.signature'},400],['/admin/support-case?view=case&caseId='+caseId,'GET',{authorization:'Bearer synthetic.header.signature'},404]])assert.equal(nativeTestApiRejection(new Request(origin+path,{method,headers})).status,status);
});
test('workspace pages only from verified results; account switch, stale responses and background clear private history',async()=>{
 const states=[],calls=[];let actor=owner;
 const host=history.createSupportHistoryWorkspace({baseUrl:origin,getIdentity:async()=>({userId:actor}),render:s=>states.push(s),request:async o=>{calls.push(o.query);return o.query.kind==='list'?list:o.query.beforeVersion===null?detail:older;}});
 await host.open(caseId);assert.equal(calls.length,0);await host.list();await host.open(other);assert.equal(calls.length,1);await host.open(caseId);await host.older();assert.deepEqual(calls,[listQuery,detailQuery,olderQuery]);assert.equal(states.at(-1).page.events.length,3);
 await host.newest();assert.deepEqual(calls.at(-1),detailQuery);
 actor=other;await host.list();assert.equal(states.at(-1).phase,'unavailable');host.clear();assert.equal(states.at(-1).phase,'idle');host.dispose();
 let resolve;const out=[],late=history.createSupportHistoryWorkspace({baseUrl:origin,getIdentity,render:s=>out.push(s),request:async()=>new Promise(r=>{resolve=r;})});const pending=late.list();await drainNativeTasks();late.clear();resolve(list);await pending;assert.equal(out.at(-1).phase,'idle');late.dispose();
});
for(const platform of ['ios','android'])test('actual native support history opens and pages conversation, then clears on background '+platform,async()=>{
 const session={snapshot:()=>({userId:owner}),getSession:getIdentity,subscribe:()=>()=>{}};
 const ui=mountNativeComponent('NativeSupportHistory.tsx','NativeSupportHistory',{session,apiBaseUrl:origin,testApiOrigin:origin,onBack:()=>{}},{
 '../../src/lib/support/intake.js':intake,'../../src/lib/support/history.js':{...history,createSupportHistoryWorkspace:o=>history.createSupportHistoryWorkspace({...o,request:async v=>v.query.kind==='list'?list:v.query.beforeVersion===null?detail:older})}
 },{Platform:{OS:platform}});
 await drainNativeTasks();ui.render();assert.ok(ui.button('View case conversation'));ui.button('View case conversation').props.onPress();await drainNativeTasks();ui.render();assert.ok(ui.text().includes(detail.initialMessage));assert.ok(ui.text().includes(update(23).message));
 ui.button('Older messages').props.onPress();await drainNativeTasks();ui.render();assert.ok(ui.text().includes(update(1).message));assert.equal(ui.button('Older messages'),undefined);ui.appState('background');assert.ok(!ui.text().includes(detail.initialMessage));ui.unmount();
});
test('actual browser history uses text-only DOM and clears when hidden; staff template escapes messages',async()=>{
 const code=read('src/pages/support/history.astro').match(/<script>([\s\S]*?)<\/script>/)[1],compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const node=()=>({children:[],textContent:'',hidden:false,disabled:false,handlers:{},replaceChildren(){this.children=[];},append(x){this.children.push(x);},setAttribute(){},addEventListener(k,fn){this.handlers[k]=fn;}});
 const nodes=new Map(['workspace','status','content','list','newest','older','recheck'].map(id=>['history-'+id,node()])),events={};
 const document={hidden:false,getElementById:id=>nodes.get(id),createElement:()=>node(),addEventListener(k,fn){events[k]=fn;}},window={addEventListener(){}},location={origin};
 const fake={...history,createSupportHistoryWorkspace:o=>history.createSupportHistoryWorkspace({...o,getIdentity,request:async v=>v.query.kind==='list'?list:v.query.beforeVersion===null?detail:older})};
 new Function('require','exports','document','window','location','fetch',compiled)(name=>name.endsWith('intake.js')?intake:fake,{},document,window,location,()=>{throw Error('unexpected fetch');});
 await drainNativeTasks();const content=nodes.get('history-content'),card=content.children[0];card.children.at(-1).handlers.click();await drainNativeTasks();
 const all=n=>[n.textContent,...n.children.flatMap(all)];assert.ok(all(content).includes(detail.initialMessage));nodes.get('history-older').handlers.click();await drainNativeTasks();assert.ok(all(content).includes(update(1).message));document.hidden=true;events.visibilitychange();assert.equal(content.children.length,0);
 assert.doesNotMatch(read('src/pages/support/history.astro'),/innerHTML|set:html/);assert.doesNotMatch(read('src/pages/admin/support-case.astro'),/set:html/);
});
test('actual administrator thread route verifies trusted role before separate RPC',async()=>{
 const code=read('src/pages/admin/support-case.astro').match(/^---\n([\s\S]*?)\n---/)[1].replaceAll('import.meta.env','env'),compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const run=async(who,enabled=true)=>{
  let reads=0,verified=0;const db={},request=new Request(origin+'/admin/support-case?view=case&caseId='+caseId),headers=new Map(),Astro={request,url:new URL(request.url),cookies:{},response:{status:200,headers:{set:(k,v)=>headers.set(k,v)}},redirect:(path,status)=>({path,status})};
  const deps={'../../lib/support/intake.js':intake,'../../lib/support/history.js':history,'../../lib/supabase/api-auth':{authenticateApiRequest:async()=>{verified++;return{...who,supabase:db};}},'../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async(client,name,args)=>{reads++;assert.equal(client,db);assert.equal(name,'vetit_admin_support_case_thread');assert.deepEqual(args,{p_case_id:caseId,p_before_version:null});return{data:{...detail,assignment:{version:0,ownership:'unassigned'}},error:null};}}};
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  const thread=await new AsyncFunction('require','exports','Astro','env',compiled+';return thread;')(name=>deps[name]??{}, {},Astro,{PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_SUPPORT_INTAKE:enabled?'true':'false'});
  assert.equal(headers.get('Cache-Control'),'private, no-store');return{thread,reads,verified,status:Astro.response.status};
 };
 const denied=await run({state:'authenticated',user:{id:other,user_metadata:{vetit_admin:true}}});assert.equal(denied.status,403);assert.equal(denied.reads,0);
 const ok=await run({state:'authenticated',user:{id:other,app_metadata:{vetit_admin:true}}});assert.equal(ok.status,200);assert.equal(ok.reads,1);assert.deepEqual(ok.thread,{kind:'case',...detail});
 const off=await run(auth,false);assert.equal(off.status,404);assert.equal(off.verified,0);
});

const replyText='Synthetic reply to a historical case';
const firstRows=Array.from({length:20},(_,i)=>({...row,caseId:'90000000-0000-4000-8000-'+String(100+i).padStart(12,'0')}));
const firstList={...list,rows:firstRows,more:true};
const replied=(prior=detail,status='customer_replied')=>({...prior,caseVersion:24,caseStatus:status,events:[{version:24,status,message:replyText,createdAt:at},...prior.events.slice(0,19)]});
const resolved={...detail,caseStatus:'resolved',events:[{...detail.events[0],status:'resolved'},...detail.events.slice(1)]};
const receipt=(status='customer_replied')=>({state:'updated',accountId:owner,caseId,caseVersion:24,caseStatus:status,latestUpdate:{message:replyText,updatedAt:at}});
function historicalWorkspace(options={}){
 const states=[],queries=[],commands=[];let current=options.prior??detail;
 const host=history.createSupportHistoryWorkspace({baseUrl:origin,getIdentity:options.getIdentity??getIdentity,render:s=>states.push(s),request:async o=>{
  queries.push(o.query);if(o.query.kind==='list')return o.query.beforeId?list:firstList;
  return o.query.beforeVersion===null?current:older;
 },followupRequest:async o=>{commands.push(o.command);if(options.mutate)return options.mutate(o,v=>{current=v;});const status=current.caseStatus==='resolved'?'reopened':'customer_replied';current=replied(current,status);return receipt(status);}});
 const open=async()=>{await host.list();await host.open(caseId);assert.equal(queries.length,1);await host.older();await host.open(caseId);};
 return{host,states,queries,commands,open};
}
test('reply and reopening on a case outside the latest 20 reuse the same versioned mutation and verify the exact thread',async()=>{
 for(const [prior,target] of [[detail,'customer_replied'],[resolved,'reopened']]){
  const {host,states,queries,commands,open}=historicalWorkspace({prior});await open();
  await host.older();await host.followup(caseId,23,replyText,true);assert.equal(commands.length,0);await host.newest();
  await host.followup(caseId,23,replyText,false);await host.followup(caseId,23,'too short',true);await host.followup(other,23,replyText,true);await host.followup(caseId,22,replyText,true);assert.equal(commands.length,0);
  await Promise.all([host.followup(caseId,23,replyText,true),host.followup(caseId,23,replyText,true),host.list()]);
  assert.deepEqual(commands,[{action:'followup',caseId,expectedVersion:23,message:replyText}]);
  assert.deepEqual(queries.at(-1),detailQuery);assert.equal(states.at(-1).notice,'sent');assert.equal(states.at(-1).page.events[0].status,target);
  assert.equal(states.at(-1).page.events[0].message,replyText);assert.equal(history.historyFollowupAllowed(states.at(-1).page),false);
  await host.followup(caseId,23,replyText,true);assert.equal(commands.length,1);host.dispose();
 }
});
test('ambiguous or invalid receipt never claims success or sends again; explicit same-case read recovers',async()=>{
 for(const failure of ['lost','mismatch','stale','wrong_actor']){
  const {host,states,queries,commands,open}=historicalWorkspace({mutate:async(_o,set)=>{
   if(failure==='lost'){set(replied());throw Error('lost receipt');}
   if(failure==='mismatch')return receipt();
   if(failure==='wrong_actor'){set(replied());return{...receipt(),accountId:other};}
   throw Error('stale generation');
  }});
  await open();await host.followup(caseId,23,replyText,true);assert.equal(states.at(-1).phase,'uncertain');
  await host.followup(caseId,23,replyText,true);assert.equal(commands.length,1);
  await host.recheck();assert.equal(states.at(-1).phase,'ready');assert.equal(states.at(-1).notice,undefined);
  assert.deepEqual(queries.at(-1),detailQuery);assert.equal(commands.length,1);host.dispose();
 }
});
test('quota and concurrent staff update use refreshed history; stale account and background never publish late mutation',async()=>{
 const limited=historicalWorkspace({mutate:async()=>({state:'limited'})});await limited.open();await limited.host.followup(caseId,23,replyText,true);assert.equal(limited.states.at(-1).notice,'limited');limited.host.dispose();
 const next={...replied(),caseVersion:25,caseStatus:'acknowledged',events:[update(25),...replied().events.slice(0,19)]};
 const concurrent=historicalWorkspace({mutate:async(_o,set)=>{set(next);return receipt();}});await concurrent.open();await concurrent.host.followup(caseId,23,replyText,true);assert.equal(concurrent.states.at(-1).notice,'sent');assert.equal(concurrent.states.at(-1).page.caseVersion,25);concurrent.host.dispose();
 let resolve;const late=historicalWorkspace({mutate:()=>new Promise(r=>{resolve=r;})});await late.open();const pending=late.host.followup(caseId,23,replyText,true);await drainNativeTasks();late.host.clear();resolve(receipt());await pending;assert.equal(late.states.at(-1).phase,'idle');late.host.dispose();
 let actor=owner;const changed=historicalWorkspace({getIdentity:async()=>({userId:actor}),mutate:async(_o,set)=>{set(replied());actor=other;return receipt();}});await changed.open();await changed.host.followup(caseId,23,replyText,true);assert.equal(changed.states.at(-1).phase,'uncertain');await changed.host.recheck();assert.equal(changed.states.at(-1).phase,'uncertain');assert.equal(changed.commands.length,1);changed.host.dispose();
});
test('historical follow-up shared clients use the existing signed API and gateway, with a fresh exact-case read',async()=>{
 let current=detail,mutations=0;const queries=[],session='synthetic.header.signature',states=[];
 const fetchImpl=async(url,init)=>{
  const req=new Request(url,init);const rejected=nativeTestApiRejection(req);if(rejected)return rejected;
  assert.equal(req.headers.get('authorization'),'Bearer '+session);
  if(new URL(req.url).pathname==='/api/account/support')return intake.supportResponse(req,auth,true,async command=>{
   mutations++;assert.deepEqual(command,{action:'followup',caseId,expectedVersion:23,message:replyText});current=replied();return{data:receipt(),error:null};
  });
  return history.supportHistoryResponse(req,auth,true,async query=>{queries.push(query);return{data:query.kind==='list'?(query.beforeId?list:firstList):current,error:null};});
 };
 const host=history.createSupportHistoryWorkspace({baseUrl:origin,getIdentity,render:s=>states.push(s),request:o=>history.requestSupportHistory({...o,fetchImpl}),followupRequest:o=>intake.requestSupport({...o,fetchImpl})});
 await host.list();await host.older();await host.open(caseId);await host.followup(caseId,23,replyText,true);assert.equal(states.at(-1).notice,'sent');assert.equal(mutations,1);assert.equal(queries.length,4);assert.deepEqual(queries.at(-1),detailQuery);host.dispose();
});
for(const platform of ['ios','android'])test('actual native older case reply requires an explicit confirmation and clears draft on background '+platform,async()=>{
 let current=resolved,writes=0;const session={snapshot:()=>({userId:owner}),getSession:getIdentity,subscribe:()=>()=>{}};
 const ui=mountNativeComponent('NativeSupportHistory.tsx','NativeSupportHistory',{session,apiBaseUrl:origin,testApiOrigin:origin,onBack:()=>{}},{
 '../../src/lib/support/intake.js':intake,'../../src/lib/support/history.js':{...history,createSupportHistoryWorkspace:o=>history.createSupportHistoryWorkspace({...o,request:async v=>v.query.kind==='list'?(v.query.beforeId?list:firstList):current,followupRequest:async v=>{writes++;assert.equal(v.command.message,replyText);current=replied(resolved,'reopened');return receipt('reopened');}})}
 },{Platform:{OS:platform}});
 await drainNativeTasks();ui.render();ui.button('Older cases').props.onPress();await drainNativeTasks();ui.render();ui.button('View case conversation').props.onPress();await drainNativeTasks();ui.render();
 assert.equal(ui.button('Reopen case').props.disabled,true);ui.input(intake.supportCopy('en').message,replyText);assert.equal(ui.button('Reopen case').props.disabled,true);
 ui.nodes().find(n=>n.props?.accessibilityRole==='checkbox').props.onPress();ui.render();assert.equal(ui.button('Reopen case').props.disabled,false);
 ui.input(intake.supportCopy('en').message,replyText+' edited');assert.equal(ui.button('Reopen case').props.disabled,true);ui.input(intake.supportCopy('en').message,replyText);
 ui.nodes().find(n=>n.props?.accessibilityRole==='checkbox').props.onPress();ui.render();ui.button('Reopen case').props.onPress();await drainNativeTasks();ui.render();
 assert.equal(writes,1);assert.ok(ui.text().includes('Follow-up confirmed in the conversation.'));assert.ok(ui.text().includes(replyText));assert.equal(ui.button('Reopen case'),undefined);ui.appState('background');assert.ok(!ui.text().includes(replyText));ui.unmount();
});
test('actual web history sends an older case reply only after valid input and confirmation',async()=>{
 const code=read('src/pages/support/history.astro').match(/<script>([\s\S]*?)<\/script>/)[1],compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const node=tag=>({tag,children:[],textContent:'',hidden:false,disabled:false,checked:false,value:'',handlers:{},replaceChildren(){this.children=[];},append(x){this.children.push(x);},setAttribute(){},addEventListener(k,fn){this.handlers[k]=fn;}});
 const nodes=new Map(['workspace','status','content','list','newest','older','recheck'].map(id=>['history-'+id,node(id)])),events={};
 const document={hidden:false,getElementById:id=>nodes.get(id),createElement:node,addEventListener(k,fn){events[k]=fn;}},window={addEventListener(){}},location={origin};
 let current=detail,writes=0;const fake={...history,createSupportHistoryWorkspace:o=>history.createSupportHistoryWorkspace({...o,getIdentity,request:async v=>v.query.kind==='list'?(v.query.beforeId?list:firstList):current,followupRequest:async o=>{writes++;assert.equal(o.command.message,replyText);current=replied();return receipt();}})};
 new Function('require','exports','document','window','location','fetch',compiled)(name=>name.endsWith('intake.js')?intake:fake,{},document,window,location,()=>{throw Error('unexpected fetch');});
 await drainNativeTasks();nodes.get('history-older').handlers.click();await drainNativeTasks();const content=nodes.get('history-content');content.children[0].children.at(-1).handlers.click();await drainNativeTasks();
 const all=n=>[n,...n.children.flatMap(all)],form=all(content).find(n=>n.className==='history-reply seller-panel'),input=all(form).find(n=>n.type==='text'),checkbox=all(form).find(n=>n.type==='checkbox'),button=all(form).find(n=>n.tag==='button');
 assert.equal(button.disabled,true);input.value=replyText;input.handlers.input();checkbox.checked=true;checkbox.handlers.change();assert.equal(button.disabled,false);
 input.value=replyText+' edited';input.handlers.input();assert.equal(button.disabled,true);assert.equal(checkbox.checked,false);button.handlers.click();assert.equal(writes,0);
 input.value=replyText;input.handlers.input();checkbox.checked=true;checkbox.handlers.change();button.handlers.click();await drainNativeTasks();
 assert.equal(writes,1);assert.equal(nodes.get('history-status').textContent,'Follow-up confirmed in the conversation.');assert.ok(all(content).some(n=>n.textContent===replyText));document.hidden=true;events.visibilitychange();assert.equal(content.children.length,0);
});
