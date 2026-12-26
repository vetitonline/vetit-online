import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as R from '../src/lib/buyer/return-intake.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const order='10000000-0000-4000-8000-000000000001',item='10000000-0000-4000-8000-000000000002',actor='10000000-0000-4000-8000-000000000003',other='10000000-0000-4000-8000-000000000004',requestId='10000000-0000-4000-8000-000000000005';
const origin='https://isolated-test.example.invalid',url=origin+'/api/buyer/item-return';
const cmd={orderId:order,orderItemId:item,quantity:2,reason:'damaged',confirmed:true},receipt={requestId,orderId:order,orderItemId:item,quantity:2,reason:'damaged',requestedAt:'2026-12-26T10:00:00.123456Z'};
const row={orderItemId:item,recordedDeliveredQuantity:2,request:null};
const status=(request=null)=>({state:'available',orderId:order,rows:[{...row,request}]});
const auth={state:'authenticated',user:{id:actor}},staff={state:'authenticated',user:{id:actor,app_metadata:{vetit_admin:true}}};
const get=(query='orderId='+order,user=actor)=>new Request(url+'?'+query,{headers:{'x-vetit-expected-user':user}});
const post=(body=cmd,headers={},query='')=>new Request(url+query,{method:'POST',headers:{'content-type':'application/json','x-vetit-expected-user':actor,origin,...headers},body:JSON.stringify(body)});
test('return projections are exact, quantity-bound and exclude private identifiers',()=>{
 assert.equal(R.allowTestReturnIntake(TEST_SUPABASE_ORIGIN,'true'),true);
 assert.equal(R.allowTestReturnIntake('https://production.invalid','true'),false);
 assert.equal(R.allowTestReturnIntake(TEST_SUPABASE_ORIGIN,'false'),false);
 assert.deepEqual(R.normalizeReturnIntakes(status({...receipt,private:'not visible'}),order,[{id:item,quantity:3}]),status(receipt));
 assert.throws(()=>R.normalizeReturnIntakes(status(),other));
 assert.throws(()=>R.normalizeReturnIntakes(status(),order,[{id:item,quantity:1}]));
 assert.throws(()=>R.normalizeReturnIntakes(status(),order,[{id:other,quantity:3}]));
 assert.throws(()=>R.normalizeReturnIntakes(status({...receipt,orderItemId:other}),order));
 assert.throws(()=>R.normalizeReturnIntakes({...status(),rows:[row,row]},order));
 const queue=R.normalizeReturnQueue({state:'available',rows:[{...receipt,recordedDeliveredQuantity:2,own:false,customer:'PRIVATE',reviewer:'PRIVATE'}],more:false});
 assert.deepEqual(queue.rows[0],{...receipt,recordedDeliveredQuantity:2,own:false});
});
test('return route validates exact account, item, quantity, reason and explicit consent without calling SQL on invalid input',async()=>{
 let calls=0;const invoke=async()=>{calls++;return{data:{...receipt,state:'requested'}};};
 for(const [req,identity,enabled,expected] of [
  [get(),auth,false,404],[get(),{state:'unauthenticated'},true,401],[get(),{state:'unavailable'},true,503],[get(undefined,other),auth,true,401],
  [get('orderId=bad'),auth,true,400],[get('orderId='+order+'&orderId='+order),auth,true,400],[post({...cmd,quantity:0}),auth,true,400],[post({...cmd,quantity:1.5}),auth,true,400],
  [post({...cmd,confirmed:false}),auth,true,400],[post({...cmd,reason:'approve_refund'}),auth,true,400],[post({...cmd,refundMinor:100}),auth,true,400],
  [post({...cmd,extra:'x'.repeat(1500)}),auth,true,413],[post(cmd,{origin:'https://foreign.invalid'}),auth,true,403],[post(cmd,{'sec-fetch-site':'cross-site'}),auth,true,403],[post(cmd,{'content-type':'text/plain'}),auth,true,415],[post(cmd,{},'?orderId='+order),auth,true,400]
 ]){const res=await R.returnIntakeResponse(req,identity,enabled,invoke);assert.equal(res.status,expected);assert.equal(res.headers.get('cache-control'),'private, no-store');}
 assert.equal(calls,0);
 const res=await R.returnIntakeResponse(post(),auth,true,async(args,write)=>{assert.equal(write,true);assert.deepEqual(args,{p_order_id:order,p_item_id:item,p_quantity:2,p_reason:'damaged'});return{data:{...receipt,state:'requested',paymentId:'PRIVATE'}};});
 assert.deepEqual(await res.json(),{apiVersion:1,data:{...receipt,state:'requested'}});
 const read=await R.returnIntakeResponse(get(),auth,true,async(args,write)=>{assert.equal(write,false);assert.deepEqual(args,{p_order_id:order});return{data:status(receipt)};});
 assert.deepEqual(await read.json(),{apiVersion:1,data:status(receipt)});
 for(const [data,code] of [[{state:'not_found'},404],[{state:'conflict'},409],[{state:'not_available'},409],[{...receipt,state:'requested',orderItemId:other},503],[{...receipt,state:'requested',quantity:1},503]])assert.equal((await R.returnIntakeResponse(post(),auth,true,async()=>({data}))).status,code);
});
test('staff review verifies trusted metadata and exact persisted disposition; no payment or stock operation',async()=>{
 const disposition='refer_for_return_validation',review={disposition,reviewedAt:'2026-12-26T10:10:00Z'};
 const form={expectedActor:actor,requestId,orderId:order,orderItemId:item,disposition,confirmed:'yes'};
 const make=(body=form,headers={})=>new Request(origin+'/admin/return-requests',{method:'POST',headers:{origin,'content-type':'application/x-www-form-urlencoded',...headers},body:new URLSearchParams(body)});
 const read=async req=>req.text();let calls=0;
 const invoke=async args=>{calls++;assert.deepEqual(args,{p_order_id:order,p_item_id:item,p_request_id:requestId,p_disposition:disposition});return{data:{state:'reviewed',...receipt,review}};};
 for(const [req,user,enabled,code] of [[make(),auth,true,403],[make(),{state:'authenticated',user:{id:actor,user_metadata:{vetit_admin:true}}},true,403],[make(),staff,false,503],[make({...form,expectedActor:other}),staff,true,401],[make({...form,disposition:'approve_refund'}),staff,true,400],[make({...form,confirmed:'no'}),staff,true,400],[make(form,{origin:'https://foreign.invalid'}),staff,true,403]])assert.equal((await R.reviewReturnForm(req,user,enabled,read,invoke)).status,code);
 assert.equal(calls,0);assert.equal((await R.reviewReturnForm(make(),staff,true,read,invoke)).state,'reviewed');assert.equal(calls,1);
 assert.equal((await R.reviewReturnForm(make(),staff,true,read,async()=>({data:{state:'reviewed',...receipt,review:{...review,disposition:'support_review'}}}))).status,503);
});
test('native gateway protects exact signed read and write; no public/staff route',()=>{
 const bearer={authorization:'Bearer synthetic.header.signature'};
 const check=(path,method='GET',headers=bearer)=>nativeTestApiRejection(new Request(origin+path,{method,headers}))?.status;
 assert.equal(check('/api/buyer/item-return?orderId='+order),undefined);
 assert.equal(check('/api/buyer/item-return','POST'),undefined);
 assert.equal(check('/api/buyer/item-return?orderId='+order,'GET',{}),401);
 assert.equal(check('/api/buyer/item-return'),400);
 assert.equal(check('/api/buyer/item-return?orderId='+order,'POST'),400);
 assert.equal(check('/api/buyer/item-return','DELETE'),404);
 assert.equal(check('/admin/return-requests'),404);
});
test('client requires exact receipt and rejects production and stale readback',async()=>{
 const identity=async()=>({userId:actor,accessToken:'synthetic'});
 const client={baseUrl:origin,expectedUserId:actor,orderId:order,accessToken:'synthetic',fetchImpl:async(target,init)=>{
  assert.equal(init.headers['x-vetit-expected-user'],actor);assert.equal(init.credentials,'omit');assert.equal(init.cache,'no-store');
  if(init.method==='POST'){assert.equal(target,url);assert.deepEqual(JSON.parse(init.body),cmd);return Response.json({apiVersion:1,data:{...receipt,state:'requested'}});}
  assert.equal(target,url+'?orderId='+order);return Response.json({apiVersion:1,data:status(receipt)});
 }};
 assert.deepEqual(await R.requestReturnIntake({...client,command:cmd}),receipt);
 assert.deepEqual(await R.requestReturnIntake(client),status(receipt));
 await assert.rejects(()=>R.requestReturnIntake({...client,baseUrl:'https://vetit.online'}));
 let calls=[],states=[];
 const host=R.createReturnIntake({orderId:order,orderItemId:item,baseUrl:origin,getIdentity:identity,request:async opts=>{calls.push(opts);return opts.command?receipt:status(receipt);},render:s=>states.push(s)});
 await Promise.all([host.submit(2,'damaged'),host.submit(2,'other')]);
 assert.equal(calls.length,2);assert.deepEqual(states.at(-1),{phase:'requested',value:receipt});await host.submit(2,'damaged');assert.equal(calls.length,2);
 for(const failure of ['mismatch','account','network']){
  calls=[];states=[];let checks=0;
  const h=R.createReturnIntake({orderId:order,orderItemId:item,baseUrl:origin,getIdentity:async()=>({userId:failure==='account'&&++checks>1?other:actor}),request:async opts=>{calls.push(opts);if(failure==='network')throw Error();return opts.command?receipt:status({...receipt,requestId:other});},render:s=>states.push(s)});
  await h.submit(2,'damaged');assert.equal(states.at(-1).phase,'uncertain');const n=calls.length;await h.submit(2,'damaged');assert.equal(calls.length,n);
 }
});
for(const OS of ['ios','android'])test('actual native item return form validates quantity, confirmation and readback on '+OS,async()=>{
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'synthetic'}),subscribe:()=>()=>{}};
 let calls=0;
 const ui=mountNativeComponent('NativeReturnIntake.tsx','NativeReturnIntake',{row,orderId:order,title:'Cattle bedding',session,apiBaseUrl:origin,testApiOrigin:origin},{'../../src/lib/buyer/return-intake.js':{...R,createReturnIntake:opts=>R.createReturnIntake({...opts,request:async p=>{calls++;return p.command?receipt:status(receipt);}})}},{Platform:{OS}});
 assert.equal(ui.button('Send return request').props.disabled,true);
 ui.input('Return quantity','3');ui.button('○ Damaged item').props.onPress();ui.render();ui.button('I confirm this item return request.').props.onPress();ui.render();
 assert.equal(ui.button('Send return request').props.disabled,true);
 ui.input('Return quantity','2');ui.button('I confirm this item return request.').props.onPress();ui.render();
 assert.equal(ui.button('Send return request').props.disabled,false);ui.button('Send return request').props.onPress();await drainNativeTasks();ui.render();
 assert.equal(calls,2);assert.match(ui.text(),/Request received. Awaiting review/);assert.match(ui.text(),new RegExp(requestId));ui.appState('background');assert.doesNotMatch(ui.text(),/Request received/);ui.unmount();
});
test('SQL proposal is guarded disposable-only, default-off feature gate and no public commerce writes',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const sql=read('supabase/test-project/customer-item-return-intake.proposal.sql');
 assert.match(sql,/Disposable loopback marketplace database required/);assert.doesNotMatch(sql,/\b(update|insert into|delete from) public\.(orders|payments|inventory_levels|fulfilments)\b/i);
 assert.match(read('.env.example'),/VETIT_TEST_RETURN_INTAKE=false/);assert.match(read('src/pages/api/buyer/orders.ts'),/allowTestReturnIntake/);assert.match(read('src/pages/admin/index.astro'),/Item return requests/);
});
