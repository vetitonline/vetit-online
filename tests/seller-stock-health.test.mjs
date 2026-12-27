import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {stockHealthEnabled,nativeStockHealthEnabled,stockHealthQuery,stockHealthQueryString,stockStatus,normalizeStockHealthPage,stockThresholdInput,stockThresholdCommand,normalizeStockThresholdReceipt,stockThresholdForm,stockHealthResponse,createStockHealthClient} from '../src/lib/seller/stock-health.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),actor=id(1),other=id(2),stock=id(3),biz=id(4),variant=id(5);
const updated='2026-12-26T10:00:00.123456Z',next='2026-12-26T10:00:00.123457Z',origin='https://test.example.invalid';
const q={view:'attention',after:null},row={id:stock,businessId:biz,variantId:variant,title:'Pet food',sku:'PET-01',businessName:'Seller',location:null,onHand:8,reserved:6,unreserved:2,threshold:3,status:'low',updatedAt:updated};
const page=(overrides={})=>({state:'available',actorId:actor,view:'attention',rows:[row],nextAfter:null,...overrides});
const command={stockId:stock,expectedThreshold:3,expectedUpdatedAt:updated,threshold:1,confirmed:true},receipt={state:'saved',actorId:actor,stockId:stock,threshold:1,updatedAt:next};
test('stock health flags unreserved quantities, with seller-specific threshold and no invented default',()=>{
 assert.equal(stockStatus(8,8,null),'out');assert.equal(stockStatus(8,6,2),'low');assert.equal(stockStatus(8,6,null),'unconfigured');assert.equal(stockStatus(8,6,1),'adequate');
 assert.equal(stockHealthEnabled(TEST_SUPABASE_ORIGIN,'true'),true);assert.equal(stockHealthEnabled('https://vetit.online','true'),false);assert.equal(stockHealthEnabled(TEST_SUPABASE_ORIGIN,'false'),false);
 assert.equal(nativeStockHealthEnabled(TEST_SUPABASE_ORIGIN,'true','a'.repeat(40)),true);assert.equal(nativeStockHealthEnabled(TEST_SUPABASE_ORIGIN,'true',null),false);
});
test('bounded keyset pages validate own identity, available quantity, status, cursor and strict projection',()=>{
 assert.deepEqual(stockHealthQuery(new URLSearchParams()),q);assert.deepEqual(stockHealthQuery(new URLSearchParams('view=all&after='+stock)),{view:'all',after:stock});assert.equal(stockHealthQueryString(q),'view=attention');
 for(const s of ['view=all&view=attention','view=all&business='+biz,'view=all&after=bad','after='+stock,'view=bad'])assert.throws(()=>stockHealthQuery(new URLSearchParams(s)));
 assert.equal(normalizeStockHealthPage(page({rows:[{...row,private:'secret'}]}),q,actor).rows[0].private,undefined);
 for(const bad of [page({actorId:other}),page({nextAfter:stock}),page({rows:[{...row,reserved:9}]}),page({rows:[{...row,unreserved:8}]}),page({rows:[{...row,status:'adequate'}]}),page({rows:[row,row]}),page({state:'restricted'})])assert.throws(()=>normalizeStockHealthPage(bad,q,actor));
 const rows=Array.from({length:25},(_,i)=>({...row,id:id(i+10)})),last=rows.at(-1).id;
 assert.equal(normalizeStockHealthPage(page({rows,nextAfter:last}),q,actor).nextAfter,last);
 assert.throws(()=>normalizeStockHealthPage(page(),{...q,after:stock},actor));
 assert.deepEqual(normalizeStockHealthPage(page({state:'restricted',rows:[]}),q,actor).rows,[]);
});
test('threshold input, form and receipt reject invalid values, stale revisions, wrong actor and unexpected fields',()=>{
 assert.equal(stockThresholdInput(''),null);assert.equal(stockThresholdInput('0'),0);assert.equal(stockThresholdInput('10000000'),10000000);
 for(const v of ['-1','1.2','01','1e3','10000001',' 1','Infinity'])assert.equal(stockThresholdInput(v),undefined);
 assert.deepEqual(stockThresholdCommand(command),command);assert.deepEqual(stockThresholdCommand({...command,threshold:null}).threshold,null);
 for(const patch of [{threshold:3},{threshold:-1},{threshold:10000001},{confirmed:false},{quantity:12},{expectedUpdatedAt:'yesterday'}])assert.throws(()=>stockThresholdCommand({...command,...patch}));
 const form=new URLSearchParams({expectedActor:actor,stockId:stock,expectedThreshold:'3',expectedUpdatedAt:updated,threshold:'1',confirmed:'yes'});assert.deepEqual(stockThresholdForm(form.toString(),actor),command);
 assert.throws(()=>stockThresholdForm(form.toString(),other));assert.throws(()=>stockThresholdForm(form.toString()+'&threshold=2',actor));
 assert.deepEqual(normalizeStockThresholdReceipt(receipt,command,actor),receipt);
 for(const patch of [{actorId:other},{stockId:other},{threshold:2},{updatedAt:updated},{updatedAt:'2026-12-26T10:00:00.123455Z'}])assert.throws(()=>normalizeStockThresholdReceipt({...receipt,...patch},command,actor));
});
test('private API refuses disabled, unsigned, wrong actor, cross-site and query scope before invoking RPC',async()=>{
 const auth={state:'authenticated',user:{id:actor}},path=origin+'/api/seller/stock-health';let calls=0;
 const invoke=async input=>{calls++;return {data:input.kind==='write'?receipt:page(),error:null};};
 const req=(pathSuffix='',method='GET',headers={},body)=>new Request(path+pathSuffix,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
 const h={'x-vetit-expected-user':actor},post={...h,authorization:'Bearer synthetic.header.signature','content-type':'application/json'};
 assert.equal((await stockHealthResponse(req(),auth,false,invoke)).status,404);
 for(const [r,a,status] of [[req(),auth,401],[req('', 'GET',h),{state:'unauthenticated'},401],[req('?view=all&actorId='+other,'GET',h),auth,400],[req('?view=all','POST',post,command),auth,400],[req('','POST',{...post,'sec-fetch-site':'cross-site'},command),auth,403],[req('','POST',post,{...command,threshold:-1}),auth,400]])assert.equal((await stockHealthResponse(r,a,true,invoke)).status,status);
 assert.equal(calls,0);
 const read=await stockHealthResponse(req('','GET',h),auth,true,invoke);assert.equal(read.status,200);assert.equal(read.headers.get('cache-control'),'private, no-store');
 const write=await stockHealthResponse(req('','POST',post,command),auth,true,invoke);assert.equal(write.status,200);assert.equal((await write.json()).data.threshold,1);assert.equal(calls,2);
 const conflict=await stockHealthResponse(req('','POST',post,command),auth,true,async()=>({error:{code:'40001'}}));assert.equal(conflict.status,409);
});
test('native session requests bound to actor, exact origin and query; account switch discards response',async()=>{
 let current=actor,calls=0;
 const session={snapshot:()=>({userId:current}),getSession:async()=>({userId:current,accessToken:'synthetic'})};
 const client=createStockHealthClient({session,apiBaseUrl:origin,testApiOrigin:origin,fetchImpl:async(url,options)=>{calls++;assert.match(url,/\/api\/seller\/stock-health/);assert.equal(options.headers['x-vetit-expected-user'],actor);assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');return Response.json({apiVersion:1,data:options.method==='POST'?receipt:page()});}});
 assert.equal((await client.read(q)).rows[0].unreserved,2);assert.equal((await client.write(command)).threshold,1);assert.equal(calls,2);
 const switched=createStockHealthClient({session,apiBaseUrl:origin,testApiOrigin:origin,fetchImpl:async()=>{current=other;return Response.json({apiVersion:1,data:page()});}});await assert.rejects(switched.read(q));
 assert.throws(()=>createStockHealthClient({session,apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online'}));
});
for(const OS of ['ios','android'])test('actual native stock-health dashboard displays reserved stock and only writes on explicit threshold save '+OS,async()=>{
 let current=actor,reads=0,writes=0,threshold=3;const listeners=new Set(),session={snapshot:()=>({userId:current}),subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);}};
 const ui=mountNativeComponent('NativeStockHealth.tsx','NativeStockHealth',{session,apiBaseUrl:origin,testApiOrigin:origin,language:'en'},{'../../src/lib/seller/stock-health.js':{...await import('../src/lib/seller/stock-health.js'),createStockHealthClient:()=>({read:async q=>{reads++;return page({view:q.view,rows:threshold<2?[]:[row]});},write:async c=>{writes++;threshold=c.threshold;assert.deepEqual(c,command);return receipt;}})}},{Platform:{OS}});
 await drainNativeTasks();ui.render();assert.match(ui.text(),/Low stock/);assert.match(ui.text(),/On hand:.*Reserved:.*Unreserved:/);assert.equal(writes,0);
 ui.button('Edit threshold').props.onPress();ui.render();assert.equal(ui.button('Save threshold').props.disabled,true);ui.input('Low-stock threshold','-1');assert.equal(ui.button('Save threshold').props.disabled,true);ui.input('Low-stock threshold','1');assert.equal(ui.button('Save threshold').props.disabled,false);
 ui.button('Save threshold').props.onPress();await drainNativeTasks();ui.render();assert.equal(writes,1);assert.equal(reads,2);assert.match(ui.text(),/Threshold saved/);assert.doesNotMatch(ui.text(),/Pet food/);
 current=other;for(const fn of listeners)fn({userId:other});ui.render();assert.doesNotMatch(ui.text(),/Threshold saved/);ui.unmount();
});
test('web, Android and iOS wire exact Test gates and private read/threshold contracts',()=>{
 const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
 assert.match(read('src/pages/seller/index.astro'),/stockHealthEnabled.*VETIT_TEST_STOCK_HEALTH/);assert.match(read('src/pages/seller/stock-health.astro'),/isSameOriginFormMutation/);assert.match(read('src/pages/seller/stock-health.astro'),/private, no-store/);
 assert.match(read('mobile/App.tsx'),/nativeStockHealthEnabled.*EXPO_PUBLIC_VETIT_TEST_STOCK_HEALTH/);assert.match(read('mobile/src/NativeAccount.tsx'),/stockHealth&&nativeProps&&<NativeStockHealth/);
 const sql=read('supabase/test-project/seller-stock-health.proposal.sql');assert.match(sql,/quantity_on_hand-quantity_reserved<=low_stock_threshold/);assert.match(sql,/low_stock_threshold=p_threshold,/);assert.doesNotMatch(sql,/set quantity_on_hand=|set quantity_reserved=/i);assert.match(sql,/for update/);assert.match(sql,/revoke all on function/);
});

import {stockSkuFilter} from '../src/lib/seller/stock-health.js';
import ts from 'typescript';
test('exact SKU search validates input, preserves query cursor and checks exact echoed scope',()=>{
 const sku='PET+%/01',filtered={view:'all',after:stock,sku};
 assert.deepEqual(stockHealthQuery(new URLSearchParams(stockHealthQueryString(filtered))),filtered);
 assert.deepEqual(stockHealthQuery(new URLSearchParams('view=all&sku=')),{view:'all',after:null});
 assert.equal(stockSkuFilter(''),null);assert.equal(stockSkuFilter('उत्पाद-१'),'उत्पाद-१');
 for(const invalid of [' PET-01','PET-01 ','A\u0000B','x'.repeat(129)])assert.throws(()=>stockSkuFilter(invalid));
 for(const invalid of ['view=all&sku=A&sku=B','view=all&sku=A&business='+biz,'sku=PET-01'])assert.throws(()=>stockHealthQuery(new URLSearchParams(invalid)));
 const query={...q,sku:row.sku},matched=page({skuFilter:row.sku});
 assert.equal(normalizeStockHealthPage(matched,query,actor).skuFilter,row.sku);
 for(const bad of [page(),page({skuFilter:'OTHER'}),page({skuFilter:row.sku,rows:[{...row,sku:'pet-01'}]})])assert.throws(()=>normalizeStockHealthPage(bad,query,actor));
 assert.throws(()=>normalizeStockHealthPage(matched,q,actor));
});
test('actual seller stock API invokes search only for a scoped validated query and fails closed for wrong results',async()=>{
 const code=fs.readFileSync(new URL('../src/pages/api/seller/stock-health.ts',import.meta.url),'utf8').replaceAll('import.meta.env','env');
 const compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const mod=await import('../src/lib/seller/stock-health.js'),calls=[],exports={};let bad=false;
 const deps={'../../../lib/seller/stock-health.js':mod,'../../../lib/seller/bulk-stock.js':{bulkStockEnabled:()=>false},'../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>({state:'authenticated',user:{id:actor},supabase:{}})},'../../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async(_db,name,args)=>{calls.push({name,args});return {data:page(args.p_sku===undefined?{}:{skuFilter:bad?'WRONG':args.p_sku}),error:null};}}};
 new Function('require','exports','env',compiled)(name=>deps[name],exports,{PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_STOCK_HEALTH:'true'});
 const get=async(query)=>exports.GET({request:new Request(origin+'/api/seller/stock-health?'+query,{headers:{'x-vetit-expected-user':actor}}),cookies:{}});
 assert.equal((await get('view=attention')).status,200);assert.equal(calls.at(-1).name,'vetit_seller_stock_health');
 const result=await get('view=attention&sku=PET-01');assert.equal(result.status,200);assert.deepEqual(calls.at(-1),{name:'vetit_seller_stock_health_search',args:{p_view:'attention',p_after_id:null,p_sku:'PET-01'}});
 bad=true;assert.equal((await get('view=attention&sku=PET-01')).status,503);
 const before=calls.length;assert.equal((await get('view=attention&sku=A&sku=B')).status,400);assert.equal(calls.length,before);
});
for(const OS of ['ios','android'])test('native exact SKU filter resets pagination and clears when account changes on '+OS,async()=>{
 let current=actor;const listeners=new Set(),queries=[];const session={snapshot:()=>({userId:current}),subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);}};
 const ui=mountNativeComponent('NativeStockHealth.tsx','NativeStockHealth',{session,apiBaseUrl:origin,testApiOrigin:origin,language:'en'},{'../../src/lib/seller/stock-health.js':{...await import('../src/lib/seller/stock-health.js'),createStockHealthClient:()=>({read:async q=>{queries.push({actor:current,...q});return page({actorId:current,view:q.view,...(q.sku?{skuFilter:q.sku}:{}),rows:current===actor?[row]:[],nextAfter:current===actor?stock:null});},write:async()=>{throw Error('Unexpected stock write');}})}},{Platform:{OS}});
 try{await drainNativeTasks();ui.render();ui.button('Next page').props.onPress();ui.render();await drainNativeTasks();ui.render();assert.equal(queries.at(-1).after,stock);
 ui.input('Exact SKU','PET-01');ui.button('Find SKU').props.onPress();ui.render();assert.doesNotMatch(ui.text(),/Pet food/);await drainNativeTasks();ui.render();assert.deepEqual(queries.at(-1),{actor,view:'attention',after:null,sku:'PET-01'});
 ui.button('All recorded stock').props.onPress();ui.render();await drainNativeTasks();ui.render();assert.deepEqual(queries.at(-1),{actor,view:'all',after:null,sku:'PET-01'});
 current=other;for(const fn of listeners)fn({userId:other});ui.render();await drainNativeTasks();ui.render();assert.deepEqual(queries.at(-1),{actor:other,view:'attention',after:null});assert.equal(ui.nodes().find(n=>n.type==='TextInput').props.value,'');
 }finally{ui.unmount();}
});

test('actual web stock page retains exact filter for read and fails closed if search is unavailable',async()=>{
 const source=fs.readFileSync(new URL('../src/pages/seller/stock-health.astro',import.meta.url),'utf8'),code=source.match(/^---\n([\s\S]*?)\n---/)[1].replaceAll('import.meta.env','env');
 const compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,mod=await import('../src/lib/seller/stock-health.js');
 const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
 async function run(query,unavailable=false){
  const calls=[],request=new Request(origin+'/seller/stock-health?'+query),Astro={request,url:new URL(request.url),cookies:{},response:{status:200,headers:{set(){}}}};
  const deps={'../../lib/seller/stock-health.js':mod,'../../lib/supabase/api-auth':{authenticateApiRequest:async()=>({state:'authenticated',user:{id:actor},supabase:{}})},'../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async(_db,name,args)=>{calls.push({name,args});return unavailable?{data:null,error:{code:'42883'}}:{data:page({skuFilter:args.p_sku}),error:null};}}};
  const result=await new AsyncFunction('require','exports','Astro','env',compiled+';return {q,page,bad};')(name=>deps[name]??{}, {},Astro,{PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_STOCK_HEALTH:'true'});
  return {result,calls,status:Astro.response.status};
 }
 const good=await run('view=attention&sku=PET-01');assert.equal(good.status,200);assert.equal(good.result.page.skuFilter,'PET-01');assert.deepEqual(good.calls,[{name:'vetit_seller_stock_health_search',args:{p_view:'attention',p_after_id:null,p_sku:'PET-01'}}]);
 const invalid=await run('view=attention&sku=A&sku=B');assert.equal(invalid.status,400);assert.equal(invalid.calls.length,0);
 const missing=await run('view=attention&sku=PET-01',true);assert.equal(missing.status,503);assert.equal(missing.result.page,null);assert.equal(missing.result.q.sku,'PET-01');assert.equal(missing.calls.length,1);
 assert.match(source,/name="sku"/);assert.match(source,/stockHealthQueryString\(\{\.\.\.q,after:page.nextAfter\}\)/);
});
