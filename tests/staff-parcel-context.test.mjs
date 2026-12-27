import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import ts from 'typescript';
import * as staffParcel from '../src/lib/support/staff-parcel-context.js';
import * as support from '../src/lib/support/intake.js';
import * as history from '../src/lib/support/history.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const staff=id(1),buyer=id(2),caseId=id(3),orderId=id(4),parcelId=id(5);
const message='Order '+orderId+'; parcel '+parcelId+'; Synthetic delivery issue';
const thread={state:'available',kind:'case',topic:'delivery',accountId:buyer,caseId,caseStatus:'received',caseVersion:0,createdAt:'2026-12-27T10:00:00Z',initialMessage:message,events:[],more:false};
const assignment={version:1,ownership:'mine'},data={state:'verified',caseId,orderId,parcelId,orderStatus:'processing',parcelStatus:'shipped'};
const {parseStaffParcelReference,readAssignedParcelContext}=staffParcel;
test('staff context accepts only canonical original delivery reference and exact minimized receipt',async()=>{
 assert.deepEqual(parseStaffParcelReference(message),{orderId,parcelId});
 for(const invalid of ['x'+message,message.replace('parcel','Parcel'),message.replace(orderId,'bad'),null])assert.equal(parseStaffParcelReference(invalid),null);
 let calls=0;const result=await readAssignedParcelContext({thread,assignment,actorId:staff,invoke:async id=>{calls++;assert.equal(id,caseId);return {data,error:null};}});
 assert.deepEqual(result,{state:'verified',orderId,parcelId,orderStatus:'processing',parcelStatus:'shipped'});assert.equal(calls,1);
});
test('no context request for general requests, own case or unassigned staff',async()=>{
 for(const patch of [{thread:{...thread,topic:'order'}},{thread:{...thread,initialMessage:'General delivery request'}},{assignment:{version:0,ownership:'unassigned'}},{assignment:{version:2,ownership:'other'}},{actorId:buyer}])
 assert.equal(await readAssignedParcelContext({thread,assignment,actorId:staff,invoke:async()=>{throw Error('Should not invoke');},...patch}),null);
});
test('unavailable, malformed, foreign or extra-data receipts never render proof',async()=>{
 for(const payload of [{state:'restricted'},{state:'unverified'},{...data,caseId:id(9)},{...data,orderId:id(9)},{...data,parcelId:id(9)},{...data,parcelStatus:'lost'},{...data,trackingReference:'private'}]){
  assert.deepEqual(await readAssignedParcelContext({thread,assignment,actorId:staff,invoke:async()=>({data:payload,error:null})}),{state:'unverified'});
 }
 assert.deepEqual(await readAssignedParcelContext({thread,assignment,actorId:staff,invoke:async()=>{throw Error('RPC missing');}}),{state:'unverified'});
});
test('actual staff case route requests case-scoped context only after verified admin assignment, and preserves thread if RPC unavailable',async()=>{
 const source=fs.readFileSync(new URL('../src/pages/admin/support-case.astro',import.meta.url),'utf8'),code=source.match(/^---\n([\s\S]*?)\n---/)[1].replaceAll('import.meta.env','env');
 const compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 async function run({admin=true,ownership='mine',enabled=true,fail=false}={}){
  const calls=[],request=new Request('https://test.example/admin/support-case?view=case&caseId='+caseId),Astro={request,url:new URL(request.url),cookies:{},response:{status:200,headers:{set(){}}}};
  const deps={'../../lib/support/intake.js':support,'../../lib/support/history.js':history,'../../lib/support/staff-parcel-context.js':staffParcel,'../../lib/supabase/api-auth':{authenticateApiRequest:async()=>({state:'authenticated',user:{id:staff,app_metadata:{vetit_admin:admin}},supabase:{}})},'../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async(_db,name,args)=>{
   calls.push({name,args});if(name==='vetit_admin_support_case_thread')return {data:{...thread,assignment:{version:1,ownership}},error:null};assert.equal(name,'vetit_staff_support_parcel_context');return fail?{data:null,error:{code:'42883'}}:{data,error:null};
  }}};
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  const result=await new AsyncFunction('require','exports','Astro','env',compiled+';return {thread,parcelContext};')(name=>deps[name]??{}, {},Astro,{PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_SUPPORT_INTAKE:enabled?'true':'false'});
  return {result,calls,status:Astro.response.status};
 }
 const good=await run();assert.equal(good.result.parcelContext?.state,'verified');assert.deepEqual(good.calls.at(-1),{name:'vetit_staff_support_parcel_context',args:{p_case_id:caseId}});
 const missing=await run({fail:true});assert.ok(missing.result.thread);assert.deepEqual(missing.result.parcelContext,{state:'unverified'});assert.equal(missing.status,200);
 assert.equal((await run({ownership:'other'})).calls.length,1);
 for(const opts of [{admin:false},{enabled:false}])assert.equal((await run(opts)).calls.length,0);
 assert.doesNotMatch(source,/set:html/);assert.match(source,/not physical proof/);
});
