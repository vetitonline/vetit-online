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

const referred={disposition:'refer_for_return_validation',reviewedAt:'2026-12-26T10:10:00.123456Z'};
const approved={outcome:'arrange_return',reason:'policy_eligible',decidedAt:'2026-12-26T10:20:00.123456Z'};
const decided={...receipt,review:referred,decision:approved};
test('return decisions are separately default-off, exact Test only; customer payload is privacy-safe',async()=>{
 assert.equal(R.allowTestReturnDecisions(TEST_SUPABASE_ORIGIN,'true','true'),true);
 for(const args of [[origin,'true','true'],[TEST_SUPABASE_ORIGIN,'false','true'],[TEST_SUPABASE_ORIGIN,'true','false'],[TEST_SUPABASE_ORIGIN,'true',undefined]])assert.equal(R.allowTestReturnDecisions(...args),false);
 const privateDecision={...decided,policyReference:'INDIA-V1',decisionPolicyReference:'INDIA-V1',decision:{...approved,decisionActor:'PRIVATE'}};
 assert.deepEqual(R.normalizeReturnReceipt(privateDecision,order,item),decided);
 const queue=R.normalizeReturnQueue({state:'available',more:false,rows:[{...privateDecision,recordedDeliveredQuantity:2,own:false}]});
 assert.equal(queue.rows[0].decisionPolicyReference,'INDIA-V1');assert.equal(queue.rows[0].decision.decisionActor,undefined);assert.equal(queue.rows[0].policyReference,undefined);
 assert.throws(()=>R.normalizeReturnQueue({state:'available',more:false,rows:[{...decided,recordedDeliveredQuantity:2,own:false}]}));
 for(const bad of [{...decided,review:undefined},{...decided,review:{...referred,disposition:'support_review'}},{...decided,decision:{...approved,outcome:'declined'}},{...decided,decision:{...approved,reason:'refund_approved'}},{...decided,decision:{...approved,decidedAt:'2026-12-25T10:00:00Z'}}])assert.throws(()=>R.normalizeReturnReceipt(bad,order,item));
 const response=await R.returnIntakeResponse(get(),auth,true,async()=>({data:status(privateDecision)}));
 assert.deepEqual(await response.json(),{apiVersion:1,data:status(decided)});
 assert.match(R.returnReceiptMessage(decided,'en'),/Wait for instructions.*refund has not been approved/);
 const decline={...decided,decision:{...approved,outcome:'declined',reason:'policy_ineligible'}};
 assert.match(R.returnReceiptMessage(decline,'en'),/declined.*customer support/);
 assert.notEqual(R.returnReceiptMessage(decided,'hi'),R.returnReceiptMessage(decided,'en'));
});
test('staff decision requires same-origin, exact actor/revision/policy, confirmation and matching durable receipt',async()=>{
 const form={expectedActor:actor,requestId,orderId:order,orderItemId:item,expectedQuantity:'2',expectedReason:'damaged',expectedReviewedAt:referred.reviewedAt,reason:'policy_eligible',policyReference:'INDIA-V1',confirmed:'yes'};
 const make=(body=form,headers={},search='?decision=1')=>new Request(origin+'/admin/return-requests'+search,{method:'POST',headers:{origin,'content-type':'application/x-www-form-urlencoded',...headers},body:new URLSearchParams(body)});
 let calls=0;const read=async(r,max)=>{assert.equal(max,2048);return r.text();},invoke=async args=>{
  calls++;assert.deepEqual(args,{p_order_id:order,p_item_id:item,p_request_id:requestId,p_expected_actor:actor,p_expected_quantity:2,p_expected_reason:'damaged',p_expected_reviewed_at:referred.reviewedAt,p_reason:'policy_eligible',p_policy_reference:'INDIA-V1',p_confirmed:true});
  return{data:{...decided,state:'decided',policyReference:'INDIA-V1'}};
 };
 for(const [r,a,e,code] of [
  [make(),auth,true,403],[make(),staff,false,503],[make(),{state:'authenticated',user:{id:actor,user_metadata:{vetit_admin:true}}},true,403],
  [make({...form,expectedActor:other}),staff,true,401],[make({...form,reason:'approve_refund'}),staff,true,400],[make({...form,policyReference:'customer@example.invalid'}),staff,true,400],
  [make({...form,expectedQuantity:'02'}),staff,true,400],[make({...form,expectedReviewedAt:'yesterday'}),staff,true,400],[make({...form,confirmed:'no'}),staff,true,400],
  [make({...form,refundMinor:'100'}),staff,true,400],[make(form,{origin:'https://foreign.invalid'}),staff,true,403],[make(form,{},'?decision=1&decision=1'),staff,true,400],
  [make(form,{},''),staff,true,400],[make(form,{'content-type':'text/plain'}),staff,true,415]
 ])assert.equal((await R.decideReturnForm(r,a,e,read,invoke)).status,code);
 assert.equal(calls,0);
 assert.equal((await R.decideReturnForm(make(),staff,true,read,invoke)).state,'decided');assert.equal(calls,1);
 for(const bad of [{...decided,state:'decided',policyReference:'WRONG'},{...decided,state:'decided',policyReference:'INDIA-V1',quantity:1},{...decided,state:'decided',policyReference:'INDIA-V1',decision:{...approved,reason:'policy_ineligible',outcome:'declined'}}])assert.equal((await R.decideReturnForm(make(),staff,true,read,async()=>({data:bad}))).status,503);
 for(const state of ['conflict','not_available'])assert.equal((await R.decideReturnForm(make(),staff,true,read,async()=>({data:{state}}))).status,409);
});
for(const OS of ['ios','android'])test('actual native order return status shows decision without refund promise or another submission '+OS,()=>{
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'synthetic'}),subscribe:()=>()=>{}};
 for(const [r,pattern] of [[decided,/Approved to arrange your return.*refund has not been approved/],[{...decided,decision:{...approved,outcome:'declined',reason:'previously_resolved'}},/previously resolved.*customer support/]]){
  const ui=mountNativeComponent('NativeReturnIntake.tsx','NativeReturnIntake',{row:{...row,request:r},orderId:order,title:'Pet food',session,apiBaseUrl:origin,testApiOrigin:origin},{},{Platform:{OS}});
  assert.match(ui.text(),pattern);assert.doesNotMatch(ui.text(),/Send return request|INDIA-V1/);ui.unmount();
 }
});
test('web staff decision form and shared buyer order message are wired; SQL is private and does not alter commerce',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 assert.match(read('src/pages/admin/return-requests.astro'),/allowTestReturnDecisions/);assert.match(read('src/pages/admin/return-requests.astro'),/vetit_decide_item_return/);assert.match(read('src/pages/admin/return-requests.astro'),/expectedReviewedAt/);
 assert.match(read('src/pages/orders.astro'),/returnReceiptMessage\(row.request/);
 assert.match(read('.env.example'),/VETIT_TEST_RETURN_DECISIONS=false/);
 const sql=read('supabase/test-project/customer-return-decision.proposal.sql');assert.match(sql,/Disposable loopback marketplace database required/);assert.match(sql,/enable row level security/);assert.match(sql,/pg_advisory_xact_lock/);assert.match(sql,/decision_actor_id=auth.uid\(\)/);assert.doesNotMatch(sql,/\b(update|insert into|delete from) public\.(orders|payments|inventory_levels|fulfilments)\b/i);
});

test('native return receipt uses refreshed server decision instead of older local submission result',async()=>{
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'synthetic'}),subscribe:()=>()=>{}};
 const props={row:{...row},orderId:order,title:'Pet food',session,apiBaseUrl:origin,testApiOrigin:origin};
 const ui=mountNativeComponent('NativeReturnIntake.tsx','NativeReturnIntake',props,{'../../src/lib/buyer/return-intake.js':{...R,createReturnIntake:opts=>R.createReturnIntake({...opts,request:async p=>p.command?{...receipt,quantity:1}:status({...receipt,quantity:1})})}});
 ui.button('○ Damaged item').props.onPress();ui.render();ui.button('I confirm this item return request.').props.onPress();ui.render();ui.button('Send return request').props.onPress();await drainNativeTasks();ui.render();
 assert.match(ui.text(),/Request received. Awaiting review/);
 props.row={...row,request:{...decided,quantity:1}};ui.render();
 assert.match(ui.text(),/Approved to arrange your return/);assert.doesNotMatch(ui.text(),/Request received. Awaiting review/);ui.unmount();
});

const arrangement={method:'collection_instructions',recordedAt:'2026-12-26T10:30:00.123456Z'};
const inspection={quantityReceived:2,recordedAt:'2026-12-26T10:40:00.123456Z'};
const arranged={...decided,arrangement},inspected={...arranged,inspection};
const arrangementAudit={decisionPolicyReference:'INDIA-V1',instructionReference:'EVIDENCE-INSTRUCTIONS-1'};
const inspectionAudit={inspectionReference:'EVIDENCE-INSPECTION-1',inspectionDisposition:'do_not_restock',inspectionPolicyReference:'INSPECTION-V1'};
test('return progress gate requires all exact Test flags; buyer projection validates sequence and strips private evidence',async()=>{
 assert.equal(R.allowTestReturnProgress(TEST_SUPABASE_ORIGIN,'true','true','true'),true);
 for(const args of [[origin,'true','true','true'],[TEST_SUPABASE_ORIGIN,'false','true','true'],[TEST_SUPABASE_ORIGIN,'true','false','true'],[TEST_SUPABASE_ORIGIN,'true','true',undefined]])assert.equal(R.allowTestReturnProgress(...args),false);
 const privateReceipt={...inspected,...arrangementAudit,...inspectionAudit,inspection:{...inspection,staffActor:'PRIVATE_STAFF',disposition:'do_not_restock'}};
 assert.deepEqual(R.normalizeReturnReceipt(privateReceipt,order,item),inspected);
 assert.deepEqual((await (await R.returnIntakeResponse(get(),auth,true,async()=>({data:status(privateReceipt)}))).json()).data,status(inspected));
 const staffQueue=R.normalizeReturnQueue({state:'available',more:false,rows:[{...privateReceipt,recordedDeliveredQuantity:2,own:false}]});
 assert.equal(staffQueue.rows[0].instructionReference,'EVIDENCE-INSTRUCTIONS-1');assert.equal(staffQueue.rows[0].inspectionDisposition,'do_not_restock');assert.equal(staffQueue.rows[0].inspection.staffActor,undefined);
 for(const bad of [
  {...inspected,arrangement:undefined},{...inspected,decision:{...approved,outcome:'declined',reason:'policy_ineligible'}},
  {...inspected,inspection:{...inspection,quantityReceived:1}},{...inspected,inspection:{...inspection,recordedAt:approved.decidedAt}},
  {...arranged,arrangement:{...arrangement,method:'carrier_collected'}},{...arranged,arrangement:{...arrangement,recordedAt:referred.reviewedAt}}
 ])assert.throws(()=>R.normalizeReturnReceipt(bad,order,item));
 assert.throws(()=>R.normalizeReturnQueue({state:'available',more:false,rows:[{...inspected,...arrangementAudit,recordedDeliveredQuantity:2,own:false}]}));
 assert.match(R.returnReceiptMessage(arranged,'en'),/recorded issuing.*Pickup has not been confirmed/);
 assert.match(R.returnReceiptMessage(inspected,'en'),/recorded as received and inspected.*refund has not been approved/);
 assert.notEqual(R.returnReceiptMessage(inspected,'hi'),R.returnReceiptMessage(inspected,'en'));
});
test('staff progress form requires actual stage, evidence, exact expected timestamp/quantity and matching receipts',async()=>{
 const form={expectedActor:actor,requestId,orderId:order,orderItemId:item,quantity:'2',expectedAt:approved.decidedAt,stage:'arrange',detail:'collection_instructions',reference:arrangementAudit.instructionReference,policyReference:'INDIA-V1',confirmed:'yes'};
 const make=(body=form,headers={},search='?progress=1')=>new Request(origin+'/admin/return-requests'+search,{method:'POST',headers:{origin,'content-type':'application/x-www-form-urlencoded',...headers},body:new URLSearchParams(body)});
 let calls=0;const read=async(r,max)=>{assert.equal(max,2048);return r.text();};
 const invoke=async args=>{calls++;assert.deepEqual(args,{p_order_id:order,p_item_id:item,p_request_id:requestId,p_expected_actor:actor,p_quantity:2,p_expected_at:approved.decidedAt,p_stage:'arrange',p_detail:'collection_instructions',p_reference:arrangementAudit.instructionReference,p_policy_reference:'INDIA-V1',p_confirmed:true});return {data:{state:'recorded',...arranged,...arrangementAudit}};};
 for(const [r,a,e,code] of [
  [make(),auth,true,403],[make(),staff,false,503],[make(),{state:'authenticated',user:{id:actor,user_metadata:{vetit_admin:true}}},true,403],
  [make({...form,expectedActor:other}),staff,true,401],[make({...form,stage:'refund'}),staff,true,400],[make({...form,detail:'carrier_collected'}),staff,true,400],
  [make({...form,quantity:'02'}),staff,true,400],[make({...form,reference:'person@example.invalid'}),staff,true,400],[make({...form,confirmed:'no'}),staff,true,400],
  [make({...form,extra:'true'}),staff,true,400],[make(form,{origin:'https://foreign.invalid'}),staff,true,403],[make(form,{},'?progress=1&decision=1'),staff,true,400]
 ])assert.equal((await R.recordReturnProgressForm(r,a,e,read,invoke)).status,code);
 assert.equal(calls,0);assert.equal((await R.recordReturnProgressForm(make(),staff,true,read,invoke)).state,'recorded');assert.equal(calls,1);
 const inspect={...form,stage:'inspect',detail:'do_not_restock',expectedAt:arrangement.recordedAt,reference:inspectionAudit.inspectionReference,policyReference:inspectionAudit.inspectionPolicyReference};
 const response={state:'recorded',...inspected,...arrangementAudit,...inspectionAudit};
 assert.equal((await R.recordReturnProgressForm(make(inspect),staff,true,read,async args=>{assert.equal(args.p_stage,'inspect');assert.equal(args.p_expected_at,arrangement.recordedAt);return {data:response};})).state,'recorded');
 for(const bad of [{...response,inspectionReference:'DIFFERENT'},{...response,inspectionDisposition:'specialist_review'},{...response,inspection:{...inspection,quantityReceived:1}},{...response,arrangement:{...arrangement,recordedAt:approved.decidedAt}}])assert.equal((await R.recordReturnProgressForm(make(inspect),staff,true,read,async()=>({data:bad}))).status,503);
 assert.equal((await R.recordReturnProgressForm(make(inspect),staff,true,read,async()=>({data:{state:'conflict'}}))).status,409);
});
for(const OS of ['ios','android'])test('actual native return status shows issued instructions and physical inspection without private evidence or refund '+OS,()=>{
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'synthetic'}),subscribe:()=>()=>{}};
 for(const [r,pattern] of [[arranged,/recorded issuing return collection instructions.*Pickup has not been confirmed/],[inspected,/recorded as received and inspected.*refund has not been approved/]]){
  const ui=mountNativeComponent('NativeReturnIntake.tsx','NativeReturnIntake',{row:{...row,request:{...r,...arrangementAudit,...inspectionAudit}},orderId:order,title:'Animal bedding',session,apiBaseUrl:origin,testApiOrigin:origin},{},{Platform:{OS}});
  assert.match(ui.text(),pattern);assert.doesNotMatch(ui.text(),/Send return request|EVIDENCE-|INSPECTION-V1/);ui.unmount();
 }
});
test('return progress staff form is default-off, guarded and has no direct money or inventory mutation',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const sql=read('supabase/test-project/customer-return-progress.proposal.sql');
 assert.match(sql,/Disposable loopback marketplace database required/);assert.match(sql,/pg_advisory_xact_lock/);assert.match(sql,/inspections.quantity_received=r.quantity/);
 assert.doesNotMatch(sql,/\b(update|insert into|delete from) public\.(orders|payments|inventory_levels|fulfilments)\b/i);
 assert.match(read('.env.example'),/VETIT_TEST_RETURN_PROGRESS=false/);
 assert.match(read('src/pages/admin/return-requests.astro'),/recordReturnProgressForm/);
 assert.match(read('src/pages/admin/return-requests.astro'),/Quantity physically received/);
});

test('current category hint is staff-only and cannot override historical customer receipt',()=>{
 const raw={...receipt,currentCategorySlug:'pet-health'};
 assert.equal(R.normalizeReturnReceipt(raw,order,item).currentCategorySlug,undefined);
 const queue=R.normalizeReturnQueue({state:'available',rows:[{...raw,recordedDeliveredQuantity:2,own:false}],more:false});
 assert.equal(queue.rows[0].currentCategorySlug,'pet-health');
 assert.throws(()=>R.normalizeReturnQueue({state:'available',rows:[{...raw,currentCategorySlug:'<bad>',recordedDeliveredQuantity:2,own:false}],more:false}));
});

test('new return queue stage contracts validate exact filter, cursor and durable row stage',()=>{
 const cursor={afterAt:receipt.requestedAt,afterId:requestId};
 assert.deepEqual(R.returnQueueFilterQuery(new URLSearchParams()),{stage:'all',cursor:{p_after_at:null,p_after_id:null}});
 const params=new URLSearchParams({stage:'awaiting_inspection',...cursor});
 assert.deepEqual(R.returnQueueFilterQuery(params),{stage:'awaiting_inspection',cursor:{p_after_at:cursor.afterAt,p_after_id:requestId}});
 assert.equal(R.returnQueueHref('awaiting_inspection',receipt),'/admin/return-requests?'+params);
 for(const bad of ['stage=refund_ready','stage=all&stage=inspected','stage=inspected&afterId='+requestId,'stage=all&staff=true'])assert.throws(()=>R.returnQueueFilterQuery(new URLSearchParams(bad)));
 const rows=[
 ['awaiting_review',receipt],['support_review',{...receipt,review:{...referred,disposition:'support_review'}}],
 ['awaiting_decision',{...receipt,review:referred}],['awaiting_instructions',{...decided,decisionPolicyReference:'INDIA-V1'}],
 ['awaiting_inspection',{...arranged,...arrangementAudit}],['inspected',{...inspected,...arrangementAudit,...inspectionAudit}],
 ['declined',{...decided,decision:{...approved,outcome:'declined',reason:'policy_ineligible'},decisionPolicyReference:'INDIA-V1'}]
 ];
 for(const [stage,r] of rows){
  const value={state:'available',stage,rows:[{...r,recordedDeliveredQuantity:2,own:false}],more:false};
  assert.equal(R.returnQueueStage(r),stage);assert.equal(R.normalizeReturnQueueStage(value,stage).rows.length,1);
  assert.throws(()=>R.normalizeReturnQueueStage({...value,stage:'all'},stage));
  const wrong=stage==='awaiting_review'?'inspected':'awaiting_review';assert.throws(()=>R.normalizeReturnQueueStage({...value,stage:wrong},wrong));
 }
});

import ts from 'typescript';
import * as safety from '../src/lib/commerce/return-policy-screening.js';
import * as workloadModule from '../src/lib/buyer/return-workload.js';
import * as evidenceModule from '../src/lib/buyer/return-evidence.js';
test('new return queue stage admin route uses filtered RPC only after staff validation; retains cursor and refuses wrong stage',async()=>{
 const source=readFileSync(new URL('../src/pages/admin/return-requests.astro',import.meta.url),'utf8');
 const front=source.match(/^---\n([\s\S]*?)\n---/)[1].replaceAll('import.meta.env','env');
 const compiled=ts.transpileModule(front,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
 const makeRows=()=>Array.from({length:25},(_,i)=>({...receipt,requestId:'10000000-0000-4000-8000-'+String(100+i).padStart(12,'0'),orderItemId:'20000000-0000-4000-8000-'+String(100+i).padStart(12,'0'),recordedDeliveredQuantity:2,own:false}));
 const summary={state:'available',total:26,stages:workloadModule.returnWorkloadStages.map(stage=>({stage,count:stage==='awaiting_review'?26:0,ownCount:0,oldestRequestedAt:stage==='awaiting_review'?receipt.requestedAt:null}))};
 async function run(query='',{admin=true,enabled=true,wrong=false,summaryEnabled=false,summaryFailure=null,method='GET'}={}){
  const calls=[],request=new Request(origin+'/admin/return-requests'+query,{method,headers:{origin,'content-type':'text/plain'}});
  const Astro={request,url:new URL(request.url),cookies:{},response:{status:200,headers:{set(){}}}};
  const deps={'../../lib/buyer/return-intake.js':R,'../../lib/commerce/return-policy-screening.js':safety,'../../lib/buyer/return-workload.js':workloadModule,'../../lib/buyer/return-evidence.js':evidenceModule,
   '../../lib/supabase/api-auth':{authenticateApiRequest:async()=>({state:'authenticated',user:{id:actor,app_metadata:{vetit_admin:admin}},supabase:{}})},
   '../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async(_db,name,args)=>{calls.push({name,args});
    if(name==='vetit_return_intake_workload'){
     if(summaryFailure==='throw')throw Error('unavailable');
     if(summaryFailure==='rpc')return {data:null,error:true};
     return {data:summaryFailure==='malformed'?{...summary,total:25}:summary,error:null};
    }
    return {data:{state:'available',stage:wrong?'inspected':'awaiting_review',rows:makeRows(),more:true},error:null};}}};
  const result=await new AsyncFunction('require','exports','Astro','env',compiled+';return {queue,stage,next,workload};')(name=>deps[name]??{}, {},Astro,{PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_RETURN_INTAKE:enabled?'true':'false',VETIT_TEST_RETURN_DECISIONS:'true',VETIT_TEST_RETURN_PROGRESS:'true',VETIT_TEST_RETURN_SAFETY:'true',VETIT_TEST_RETURN_WORKLOAD:summaryEnabled?'true':'false'});
  return {result,calls,status:Astro.response.status};
 }
 const all=await run();assert.equal(all.calls[0].name,'vetit_return_intake_queue');assert.equal(all.result.stage,'all');
 const filtered=await run('?stage=awaiting_review');assert.deepEqual(filtered.calls[0],{name:'vetit_return_intake_queue_stage',args:{p_stage:'awaiting_review',p_after_at:null,p_after_id:null}});
 assert.equal(filtered.result.queue.rows.length,25);assert.match(filtered.result.next,/stage=awaiting_review&afterAt=/);
 assert.equal((await run('?stage=awaiting_review',{wrong:true})).result.queue,null);
 for(const opts of [{admin:false},{enabled:false}])assert.equal((await run('?stage=awaiting_review',opts)).calls.length,0);
 assert.equal((await run('?stage=refund_ready')).calls.length,0);
 assert.equal(filtered.result.workload,null);assert.equal(filtered.calls.length,1);
 const dashboard=await run('?stage=awaiting_review',{summaryEnabled:true});
 assert.equal(dashboard.status,200);assert.equal(dashboard.result.queue.rows.length,25);
 assert.deepEqual(dashboard.calls[1],{name:'vetit_return_intake_workload',args:{}});
 assert.equal(dashboard.result.workload.total,26);assert.equal(dashboard.result.workload.stages[0].oldestRequestedAt,receipt.requestedAt);
 for(const summaryFailure of ['throw','rpc','malformed']){
  const fallback=await run('?stage=awaiting_review',{summaryEnabled:true,summaryFailure});
  assert.equal(fallback.status,200);assert.equal(fallback.result.workload,null);assert.equal(fallback.result.queue.rows.length,25);assert.equal(fallback.calls.length,2);
 }
 for(const opts of [{admin:false},{enabled:false},{wrong:true},{method:'POST'}]){
  const restricted=await run('?stage=awaiting_review',{summaryEnabled:true,...opts});
  assert.equal(restricted.result.workload,null);assert.ok(!restricted.calls.some(c=>c.name==='vetit_return_intake_workload'));
 }
});
