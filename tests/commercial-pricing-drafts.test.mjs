import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import ts from 'typescript';
import * as mod from '../src/lib/finance/commercial-pricing-drafts.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const actor='a0000000-0000-4000-8000-000000000001',other='a0000000-0000-4000-8000-000000000002',id='a0000000-0000-4000-8000-000000000003',origin='https://isolated-test.example.invalid',path='/admin/pricing-plans';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const admin={state:'authenticated',user:{id:actor,app_metadata:{vetit_admin:true}}},buyer={state:'authenticated',user:{id:actor,user_metadata:{vetit_admin:true}}};
const form={expectedActor:actor,requestId:id,expectedRevision:'0',launchDays:'90',essentialsPercent:'3.50',accessoriesPercent:'6',nonclinicalServicesPercent:'',monthlySubscription:'299',dailyAdvertising:'0.00',confirmed:'yes'};
const args={p_request_id:id,p_expected_revision:0,p_launch_days:90,p_essentials_bps:350,p_accessories_bps:600,p_nonclinical_services_bps:null,p_subscription_minor:29900,p_advertising_minor:0};
const item={scope:'draft_only',market:'IN',currency:'INR',requestId:id,revision:1,savedBy:actor,savedAt:'2026-12-26T10:00:00.123456+00:00',launchDays:90,essentialsBps:350,accessoriesBps:600,nonclinicalServicesBps:null,subscriptionMinor:29900,advertisingMinor:0};
const receipt={state:'saved',item},exact={state:'available',item},page={state:'available',scope:'draft_only',market:'IN',currency:'INR',currentRevision:1,rows:[item],more:false};
const req=(body=form,headers={},query='')=>new Request(origin+path+query,{method:'POST',headers:{origin,'content-type':'application/x-www-form-urlencoded',...headers},body:new URLSearchParams(body)});
const readBody=async(request,max)=>{const body=await request.text();if(Buffer.byteLength(body)>max)throw Error();return body;};
test('draft feature is default-off, exact Test-only and future rates remain undecided',()=>{
 assert.equal(mod.pricingDraftsEnabled(TEST_SUPABASE_ORIGIN,'true'),true);
 for(const [u,f] of [[TEST_SUPABASE_ORIGIN,true],[TEST_SUPABASE_ORIGIN,'false'],['https://vetit.online','true']])assert.equal(mod.pricingDraftsEnabled(u,f),false);
 assert.deepEqual(mod.initialPricingDraft,{launchDays:90,essentialsBps:null,accessoriesBps:null,nonclinicalServicesBps:null,subscriptionMinor:null,advertisingMinor:null});
 assert.equal(mod.draftDecimal(null),'');assert.equal(mod.draftDecimal(0),'0.00');assert.equal(mod.draftDecimal(29900),'299.00');
 assert.equal(mod.isPricingAdmin(buyer),false);assert.equal(mod.isPricingAdmin(admin),true);
 assert.match(read('.env.example'),/VETIT_TEST_PRICING_DRAFTS=false/);
});
test('strict saved draft and cursor projection rejects foreign scope, unsafe rates, duplicate and stale pages',()=>{
 assert.deepEqual(mod.normalizePricingDrafts({...page,rows:[{...item,secret:'PRIVATE'}]}),{currentRevision:1,rows:[item],more:false});
 for(const v of [{...page,scope:'active'},{...page,market:'GB'},{...page,currentRevision:2},{...page,more:true},{...page,rows:[item,item]},{...page,rows:[{...item,scope:'active'}]},{...page,rows:[{...item,essentialsBps:2001}]},{...page,rows:[{...item,subscriptionMinor:1.5}]}])assert.throws(()=>mod.normalizePricingDrafts(v));
 for(const q of ['beforeRevision=0','beforeRevision=1&beforeRevision=2','beforeRevision=1&market=GB','beforeRevision=01','beforeRevision=1.3'])assert.throws(()=>mod.pricingDraftCursor(new URLSearchParams(q)));
 assert.equal(mod.pricingDraftCursor(new URLSearchParams()),null);assert.equal(mod.pricingDraftCursor(new URLSearchParams('beforeRevision=2')),2);
 assert.throws(()=>mod.normalizePricingDrafts(page,1));
});
test('save form rejects cross-site, untrusted roles, stale actor, activation fields and malformed amounts before writes',async()=>{
 let calls=0;const write=async()=>{calls++;return{data:receipt,error:null};};
 for(const [request,who,enabled,status] of [[req(),buyer,true,403],[req(),{state:'unauthenticated'},true,401],[req(),admin,false,503],[req({...form,expectedActor:other}),admin,true,401],[req({...form,confirmed:'no'}),admin,true,400],[req({...form,activate:'true'}),admin,true,400],[req({...form,essentialsPercent:'20.01'}),admin,true,400],[req({...form,monthlySubscription:'1e3'}),admin,true,400],[req({...form,essentialsPercent:'0.001'}),admin,true,400],[req({...form,launchDays:'0'}),admin,true,400],[req({...form,essentialsPercent:'-1'}),admin,true,400],[req({...form,requestId:'bad'}),admin,true,400],[req({...form,expectedRevision:'1.5'}),admin,true,400],[req(form,{origin:''}),admin,true,403],[req(form,{origin:'https://foreign.invalid'}),admin,true,403],[req(form,{'sec-fetch-site':'cross-site'}),admin,true,403],[req(form,{'content-type':'application/json'}),admin,true,415],[req(form,{},'?activate=true'),admin,true,400],[req({...form,monthlySubscription:'1'.repeat(2200)}),admin,true,413]]){
  assert.equal((await mod.savePricingDraftForm(request,who,enabled,readBody,write,write)).status,status);
 }
 const duplicate=new URLSearchParams(form);duplicate.append('launchDays','120');
 assert.equal((await mod.savePricingDraftForm(req(duplicate),admin,true,readBody,write,write)).status,400);assert.equal(calls,0);
});
test('exact integer draft terms, immutable owner and version receipt verified with independent read; no retry',async()=>{
 let writes=0,reads=0;
 const write=async input=>{writes++;assert.deepEqual(input,args);return{data:receipt,error:null};};
 const verify=async requestId=>{reads++;assert.equal(requestId,id);return{data:exact,error:null};};
 assert.deepEqual(await mod.savePricingDraftForm(req(),admin,true,readBody,write,verify),{status:303,state:'saved'});assert.equal(writes,1);assert.equal(reads,1);
 for(const data of [{...receipt,item:{...item,savedBy:other}},{...receipt,item:{...item,revision:2}},{...receipt,item:{...item,essentialsBps:500}},{...receipt,item:{...item,scope:'active'}}]){
  assert.equal((await mod.savePricingDraftForm(req(),admin,true,readBody,async()=>({data,error:null}),verify)).state,'uncertain');
 }assert.equal(reads,1);
 assert.equal((await mod.savePricingDraftForm(req(),admin,true,readBody,write,async()=>({data:{state:'available',item:{...item,advertisingMinor:null}}}))).state,'uncertain');
 assert.equal((await mod.savePricingDraftForm(req(),admin,true,readBody,async()=>({data:{state:'conflict'}}),verify)).status,409);
 assert.equal(writes,2);assert.equal(reads,1);
});
test('actual admin route performs independent trusted verification for POST, no draft form/charges on disabled or denied access',async()=>{
 const source=read('src/pages/admin/pricing-plans.astro'),code=source.match(/^---\n([\s\S]*?)\n---/)[1].replaceAll('import.meta.env','env');
 const compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const run=async(request,who=admin,enabled=true,changed=false)=>{
  let saves=0,reads=0,verifications=0;const db={},headers=new Map(),Astro={request,url:new URL(request.url),cookies:{},response:{status:200,headers:{set:(k,v)=>headers.set(k,v)}},redirect:(p,s)=>({path:p,status:s})};
  const deps={'node:crypto':{randomUUID},'../../lib/finance/commercial-pricing-drafts.js':mod,'../../lib/api/read-bounded-body':{readBoundedBody:readBody},'../../lib/supabase/api-auth':{authenticateApiRequest:async()=>{verifications++;return{...(changed&&verifications>1?buyer:who),supabase:db};}},'../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async(client,name,actual)=>{assert.equal(client,db);if(name==='vetit_admin_save_pricing_draft'){saves++;assert.deepEqual(actual,args);return{data:receipt,error:null};}reads++;if(name==='vetit_admin_pricing_draft'){assert.deepEqual(actual,{p_request_id:id});return{data:exact,error:null};}assert.equal(name,'vetit_admin_pricing_drafts');return{data:page,error:null};}}};
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  const result=await new AsyncFunction('require','exports','Astro','env',compiled+';return {page,problem};')(name=>deps[name]??{}, {},Astro,{PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_PRICING_DRAFTS:enabled?'true':'false'});
  assert.equal(headers.get('Cache-Control'),'private, no-store');assert.equal(headers.get('X-Robots-Tag'),'noindex, nofollow');
  return{result,status:Astro.response.status,saves,reads,verifications};
 };
 const saved=await run(req());assert.deepEqual(saved,{result:{path,status:303},status:200,saves:1,reads:1,verifications:2});
 const changed=await run(req(),admin,true,true);assert.equal(changed.status,503);assert.equal(changed.reads,0);assert.equal(changed.saves,1);
 const denied=await run(req(),buyer);assert.equal(denied.status,403);assert.equal(denied.saves,0);assert.equal(denied.reads,0);
 const disabled=await run(req(),admin,false);assert.equal(disabled.status,404);assert.equal(disabled.verifications,0);
 const get=await run(new Request(origin+path));assert.equal(get.reads,1);assert.equal(get.result.page.currentRevision,1);assert.equal(get.saves,0);
 assert.match(source,/Save draft revision/);assert.match(source,/0%/);assert.match(source,/no charges will be activated/);assert.doesNotMatch(source,/set:html|name="activate"/);
});
