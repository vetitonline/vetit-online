import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as E from '../src/lib/buyer/return-evidence.js';
import * as intake from '../src/lib/buyer/return-intake.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {readBoundedBody} from '../src/lib/api/read-bounded-body.ts';

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={orderId:id(1),orderItemId:id(2),requestId:id(3)},actor=id(4),other=id(5);
const args={p_order:scope.orderId,p_item:scope.orderItemId,p_request:scope.requestId};
const snapshot={...scope,reportedReason:'damaged',quantityReceived:2,inspectedAt:'2026-12-31T09:00:00.123456+00:00',
 inspectionReference:'INSPECTION-ONE',inspectionPolicyReference:'INSPECTION-POLICY-1',inspectionDisposition:'do_not_restock',decisionPolicyReference:'RETURN-POLICY-1'};
const pending={state:'pending',...snapshot,mayReview:true};
const receipt={state:'recorded',...snapshot,evidenceId:id(6),outcome:'claim_corroborated',reviewedAt:'2026-12-31T09:00:00.123457+00:00'};
const staff={state:'authenticated',user:{id:actor,app_metadata:{vetit_admin:true,vetit_return_evidence:true}}};
const form={...snapshot,expectedActor:actor,outcome:'claim_corroborated',confirmed:'yes'};
const origin='https://isolated-test.example.invalid',href=E.returnEvidenceHref(scope),url=origin+href;
const get=(target=url)=>new Request(target);
const post=(body=form,headers={},target=url)=>new Request(target,{method:'POST',headers:{origin,'content-type':'application/x-www-form-urlencoded',...headers},body:new URLSearchParams(body)});
const gate=[TEST_SUPABASE_ORIGIN,'true','true','true','true','true'];
const authVariants=[{state:'unauthenticated'},{state:'authenticated',user:{id:actor,app_metadata:{vetit_admin:true}}},
 {...staff,user:{...staff.user,app_metadata:{vetit_admin:false,vetit_return_evidence:true}}},
 {...staff,user:{...staff.user,app_metadata:{vetit_admin:true,vetit_return_evidence:'true'}}},
 {...staff,user:{...staff.user,app_metadata:{},user_metadata:staff.user.app_metadata}},
 {...staff,user:{...staff.user,is_anonymous:true}}];
const execute=(req,auth=staff,enabled=true,invoke=async()=>({data:pending}))=>E.returnEvidencePage(req,auth,enabled,readBoundedBody,invoke);
test('evidence gate is default-off and requires exact Test origin, prerequisites and trusted dedicated staff metadata',()=>{
 assert.equal(E.allowTestReturnEvidence(...gate),true);
 for(let i=0;i<gate.length;i++){const a=[...gate];a[i]=i===0?'https://production.invalid':'false';assert.equal(E.allowTestReturnEvidence(...a),false);}
 assert.equal(E.allowTestReturnEvidence(...gate.slice(0,-1)),false);
 assert.equal(E.canReviewReturnEvidence(staff),true);
 for(const a of authVariants)assert.equal(E.canReviewReturnEvidence(a),false);
 assert.match(readFileSync(new URL('../.env.example',import.meta.url),'utf8'),/VETIT_TEST_RETURN_EVIDENCE=false/);
});
test('read scope is exact, normalized and rejects duplicate, missing, malformed and extra parameters',()=>{
 assert.deepEqual(E.returnEvidenceQuery(new URL(url).searchParams),args);
 assert.deepEqual(E.returnEvidenceQuery(new URLSearchParams({...scope,orderId:scope.orderId.toUpperCase()})),args);
 for(const q of ['','orderId=bad',new URLSearchParams({...scope,customerId:actor}).toString(),new URLSearchParams(scope)+'&requestId='+scope.requestId]){
  assert.throws(()=>E.returnEvidenceQuery(new URLSearchParams(q)));
 }
 assert.match(href,/^\/admin\/return-evidence\?/);
});
test('workspace and receipt are strict and precisely bound to all three IDs; timestamps retain microsecond order',()=>{
 assert.deepEqual(E.normalizeReturnEvidence(pending,args),pending);
 assert.deepEqual(E.normalizeReturnEvidence({...pending,mayReview:false},args),{...pending,mayReview:false});
 assert.deepEqual(E.normalizeReturnEvidence(receipt,args),receipt);
 for(const x of [{...pending,mayReview:'true'},{...pending,orderId:other},{...pending,orderItemId:other},{...pending,requestId:other},
  {...pending,inspectedAt:'2026-02-30T00:00:00Z'},{...pending,inspectionReference:'PRIVATE address'},{...pending,quantityReceived:0},
  {...pending,staffActorId:other},{...receipt,customerId:other},{...receipt,reviewedAt:'2026-12-31T09:00:00.123455+00:00'},
  {...receipt,reviewedAt:'2026-12-31T09:00:00.123456+01:00'},{...receipt,reportedReason:'other'},{...receipt,inspectionDisposition:'specialist_review'},
  {...receipt,outcome:'refund_approved'},{...receipt,evidenceId:'invalid'}]){
  assert.throws(()=>E.normalizeReturnEvidence(x,args));
 }
 assert.equal(E.canCorroborateReturnEvidence(snapshot),true);
 for(const patch of [{reportedReason:'changed_mind'},{reportedReason:'other'},{inspectionDisposition:'specialist_review'}])assert.equal(E.canCorroborateReturnEvidence({...snapshot,...patch}),false);
 assert.equal(E.normalizeReturnEvidence({...receipt,reportedReason:'other',inspectionDisposition:'specialist_review',outcome:'manual_review'},args).outcome,'manual_review');
});
test('condition confirmation is narrow and cannot be substituted for generic inspection evidence',()=>{
 const routine={...receipt,reportedReason:'changed_mind',inspectionDisposition:'routine_condition_confirmed',inspectionPolicyReference:intake.ROUTINE_CONDITION_PROTOCOL};
 assert.deepEqual(E.normalizeReturnEvidence(routine,args),routine);
 for(const patch of [{reportedReason:'damaged'},{inspectionPolicyReference:'WRONG-PROTOCOL'},{inspectionDisposition:'stock_review_candidate'},{inspectionDisposition:'do_not_restock'}]){
  assert.equal(E.canCorroborateReturnEvidence({...routine,...patch}),false);
  assert.throws(()=>E.normalizeReturnEvidence({...routine,...patch},args));
 }
});
test('GET returns only the trusted scoped workspace and refuses disabled, unauthorized or malformed requests without RPC',async()=>{
 let calls=0;const invoke=async(kind,a)=>{calls++;assert.equal(kind,'read');assert.deepEqual(a,args);return{data:pending};};
 for(const a of authVariants)assert.equal((await execute(get(),a,true,invoke)).status,403);
 assert.equal((await execute(get(),staff,false,invoke)).status,404);
 assert.equal((await execute(get(),{state:'unavailable'},true,invoke)).status,503);
 assert.equal((await execute(get(url+'&extra=1'),staff,true,invoke)).status,400);
 assert.equal(calls,0);
 assert.deepEqual(await execute(get(),staff,true,invoke),{status:200,state:'pending',workspace:pending});
 assert.equal(calls,1);
 for(const [data,status] of [[{state:'not_found'},404],[{state:'not_available'},409],[{state:'restricted'},403],[{state:'pending'},503],[{...pending,orderItemId:other},503]]){
  assert.equal((await execute(get(),staff,true,async()=>({data}))).status,status);
 }
});
test('POST rejects cross-origin, wrong actor, tampering, specialist corroboration and oversized bodies before any write',async()=>{
 let calls=0;const invoke=async()=>{calls++;return{data:receipt};};
 const duplicate=new URLSearchParams(form);duplicate.append('outcome','manual_review');
 for(const [req,auth,enabled,status] of [
  [post(),staff,false,404],[post(),authVariants[1],true,403],[post(form,{origin:'https://foreign.invalid'}),staff,true,403],
  [post(form,{'sec-fetch-site':'cross-site'}),staff,true,403],[post(form,{'content-type':'application/json'}),staff,true,415],
  [post({...form,expectedActor:other}),staff,true,401],[post({...form,orderItemId:other}),staff,true,400],[post({...form,requestId:other}),staff,true,400],
  [post({...form,confirmed:'no'}),staff,true,400],[post({...form,refundAmount:'100'}),staff,true,400],[post(duplicate),staff,true,400],
  [post({...form,quantityReceived:'02'}),staff,true,400],[post({...form,inspectedAt:'2026-12-32T09:00:00Z'}),staff,true,400],
  [post({...form,inspectionReference:'x'.repeat(3000)}),staff,true,413],[post({...form,reportedReason:'other'}),staff,true,409],
  [post({...form,inspectionDisposition:'specialist_review'}),staff,true,409],
  [post(form,{},url+'&x=1'),staff,true,400]
 ])assert.equal((await execute(req,auth,enabled,invoke)).status,status);
 assert.equal(calls,0);
});
test('POST sends only the exact allowed evidence command and redirects only after a matching durable receipt',async()=>{
 let calls=0;
 const result=await execute(post(),staff,true,async(kind,a)=>{
  calls++;assert.equal(kind,'write');assert.deepEqual(a,{...args,p_expected_actor:actor,p_reason:'damaged',p_quantity:2,p_inspected_at:snapshot.inspectedAt,
   p_inspection_reference:snapshot.inspectionReference,p_inspection_policy:snapshot.inspectionPolicyReference,p_inspection_disposition:snapshot.inspectionDisposition,
   p_decision_policy:snapshot.decisionPolicyReference,p_outcome:'claim_corroborated',p_confirmed:true});
  return {data:receipt};
 });
 assert.deepEqual(result,{status:303,state:'recorded',redirectHref:href});assert.equal(calls,1);
 for(const [data,status] of [[{state:'conflict'},409],[{state:'restricted'},403],[{state:'manual_review_required'},409],[pending,503],
  [{...receipt,quantityReceived:1},503],[{...receipt,reportedReason:'wrong_item'},503],[{...receipt,inspectionReference:'OTHER'},503],
  [{...receipt,inspectionPolicyReference:'OTHER'},503],[{...receipt,decisionPolicyReference:'OTHER'},503],
  [{...receipt,inspectedAt:'2026-12-31T09:00:00.123455+00:00'},503],[{...receipt,outcome:'manual_review'},503]]){
  const out=await execute(post(),staff,true,async()=>({data}));assert.equal(out.status,status);assert.equal(out.redirectHref,undefined);
 }
 const manual={...form,reportedReason:'other',inspectionDisposition:'specialist_review',outcome:'manual_review'};
 const out=await execute(post(manual),staff,true,async(kind,command)=>{
  assert.equal(kind,'write');assert.equal(command.p_outcome,'manual_review');
  return{data:{...receipt,reportedReason:'other',inspectionDisposition:'specialist_review',outcome:'manual_review'}};
 });assert.equal(out.status,303);
});
test('actual Astro staff route dispatches only scoped RPCs behind gate and redirects to a fresh read',async()=>{
 const source=readFileSync(new URL('../src/pages/admin/return-evidence.astro',import.meta.url),'utf8');
 const front=source.match(/^---\n([\s\S]*?)\n---/)[1].replaceAll('import.meta.env','env');
 const compiled=ts.transpileModule(front,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
 async function run(request,{auth=staff,enabled=true,data=pending,error=false}={}){
  let authCalls=0;const calls=[],headers={};
  const Astro={request,cookies:{},response:{status:200,headers:{set(k,v){headers[k]=v;}}},redirect:(location,status)=>({location,status})};
  const deps={'../../lib/buyer/return-evidence.js':E,'../../lib/buyer/return-intake.js':intake,
   '../../lib/api/read-bounded-body':{readBoundedBody},
   '../../lib/supabase/api-auth':{authenticateApiRequest:async()=>{authCalls++;return {...auth,supabase:{}};}},
   '../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async(_db,name,a)=>{calls.push({name,args:a});return{data,error};}}};
  const env={PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_RETURN_INTAKE:'true',VETIT_TEST_RETURN_DECISIONS:'true',VETIT_TEST_RETURN_PROGRESS:'true',VETIT_TEST_RETURN_SAFETY:'true',VETIT_TEST_RETURN_EVIDENCE:enabled?'true':'false'};
  const result=await new AsyncFunction('require','exports','Astro','env',compiled+';return {result,workspace};')(name=>deps[name]??{},{},Astro,env);
  return {result,calls,headers,status:Astro.response.status,authCalls};
 }
 const disabled=await run(get(),{enabled:false});assert.equal(disabled.status,404);assert.equal(disabled.authCalls,0);assert.equal(disabled.calls.length,0);
 const unauthorized=await run(get(),{auth:authVariants[1]});assert.equal(unauthorized.status,403);assert.equal(unauthorized.calls.length,0);
 const unauthenticated=await run(get(),{auth:authVariants[0]});assert.deepEqual(unauthenticated.result,{location:'/admin/login',status:302});
 const read=await run(get());assert.equal(read.status,200);assert.deepEqual(read.calls,[{name:'vetit_return_evidence',args}]);assert.deepEqual(read.result.workspace,pending);
 assert.equal(read.headers['Cache-Control'],'private, no-store');assert.equal(read.headers['Referrer-Policy'],'no-referrer');
 const write=await run(post(),{data:receipt});assert.deepEqual(write.result,{location:href,status:303});assert.equal(write.calls.length,1);assert.equal(write.calls[0].name,'vetit_record_return_evidence');
 const fail=await run(post(),{error:true});assert.equal(fail.status,503);assert.equal(fail.result.workspace,undefined);assert.equal(fail.calls.length,1);
 const queue=readFileSync(new URL('../src/pages/admin/return-requests.astro',import.meta.url),'utf8');
 assert.match(queue,/evidenceEnabled&&row.inspection&&!row.own/);assert.match(queue,/href=\{returnEvidenceHref\(row\)\}/);assert.doesNotMatch(queue,/callProposedCommerceRpc\(auth.supabase,'vetit_return_evidence'/);
 assert.match(source,/workspace.mayReview&&auth.state==='authenticated'/);assert.match(source,/canCorroborateReturnEvidence\(workspace\)&&<option/);
 assert.match(source,/No refund or stock adjustment has been performed/);
});
