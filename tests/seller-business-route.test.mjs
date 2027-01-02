// Actual route with injected verified identities/query results; no hosted calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import * as validation from '../src/lib/seller/validation.js';
import * as permissions from '../src/lib/seller/permissions.js';
import * as verificationCopy from '../src/lib/seller/verification-copy.js';
import * as onboarding from '../src/lib/seller/onboarding.server.js';
import * as security from '../src/lib/api/request-security.js';
import * as legalPreview from '../src/lib/legal/policy-preview.js';
import * as webLanguage from '../src/lib/i18n/web-language.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';

const userId='10000000-0000-4000-8000-000000000001',businessId='20000000-0000-4000-8000-000000000001';
const source=fs.readFileSync(new URL('../src/pages/api/seller/business.ts',import.meta.url),'utf8');
const output=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function fixture(options={}) {
 const writes=[],reads=[];let authCalls=0;
 const client={from:table=>{
  let updating=false;
  const query={select:()=>query,eq:(...args)=>{reads.push([table,...args]);return query;},
   update:value=>{updating=true;writes.push({table,value});return query;},
   limit:async()=>({data:options.memberships??[{profile_id:userId,business_id:businessId,member_role:'owner',membership_status:'active'}],count:options.count??1,error:options.membershipError}),
   maybeSingle:async()=>table==='business_memberships'
    ?{data:{profile_id:userId,business_id:businessId,member_role:'owner',membership_status:'active',...options.membership},error:options.membershipError}
    :{data:options.missingBusiness?null:{id:businessId,display_name:'पशु Farm',business_type:'farm',verification_status:'pending',country_code:'IN',is_active:true,archived_at:null,public_email:null,public_phone:null,...options.business},error:options.businessError},
   single:async()=>{assert.equal(updating,true);return{data:options.zeroRows?null:{id:options.updatedId??businessId},error:options.updateError};},
  };return query;
 },rpc:async(name,args)=>{writes.push({name,args});if(options.rpcThrows)throw Error('private diagnostic');return{data:options.createdId===null?null:{apiVersion:2,businessId:options.createdId??businessId,outcome:options.outcome??'created'},error:options.rpcError};}};
 const modules={
  '../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>{authCalls++;return{state:options.authState??'authenticated',user:{id:userId,user_metadata:{role:'admin'}},supabase:client};}},
  '../../../lib/supabase/config':{getSupabasePublicConfig:()=>options.configured!==false},
  '../../../lib/seller/onboarding.server.js':onboarding,'../../../lib/seller/validation.js':validation,'../../../lib/seller/permissions.js':permissions,'../../../lib/api/request-security.js':security,
 };
 const exports={};new Function('require','exports',output)(name=>{assert.ok(name in modules,`Unexpected dependency ${name}`);return modules[name];},exports);
 const form=extra=>new URLSearchParams({expected_user:userId,display_name:'  पशु Farm  ',business_type:'farm',...extra}).toString();
 return{writes,reads,modules,authCalls:()=>authCalls,post:(extra={},headers={},raw)=>exports.POST({request:new Request('http://localhost:4321/api/seller/business',{
  method:'POST',headers:{origin:'http://localhost:4321','content-type':'application/x-www-form-urlencoded',...headers},body:raw??form(extra),
 }),cookies:{}})};
}
const location=response=>new URL(response.headers.get('location')).pathname+new URL(response.headers.get('location')).search;

test('business mutation rejects cross-site, absent origin, unsupported content and missing config before Auth',async()=>{
 for(const [options,headers,status] of [[{},{origin:'https://foreign.invalid'},403],[{},{origin:''},403],[{},{'sec-fetch-site':'cross-site'},403],[{},{'content-type':'text/plain'},415],[{configured:false},{},503]]){
  const f=fixture(options);assert.equal((await f.post({},headers)).status,status);assert.equal(f.authCalls(),0);assert.equal(f.writes.length,0);
 }
});
test('Auth outages stay retryable; unauthenticated sessions redirect without seller writes',async()=>{
 for(const authState of ['unavailable','unauthenticated']){
  const f=fixture({authState}),response=await f.post();assert.equal(response.status,authState==='unavailable'?503:303);assert.equal(f.writes.length,0);
  if(authState==='unavailable'){assert.equal(response.headers.get('location'),null);assert.equal(response.headers.get('cache-control'),'no-store');}
  else assert.match(location(response),/^\/login\?/);
 }
});
test('new seller creation uses shared v2 RPC and owner-scoped readback',async()=>{
 const f=fixture(),response=await f.post({role:'admin',profile_id:businessId,is_active:'true',verification_status:'verified',country_code:'US'});
 assert.equal(location(response),'/seller?saved=business');assert.deepEqual(f.writes,[{name:'onboard_seller_business_v2',args:{p_display_name:'पशु Farm',p_legal_name:null,p_business_type:'farm',p_public_email:null,p_public_phone:null,p_website_url:null}}]);
 assert.ok(f.reads.some(row=>row[0]==='business_memberships'&&row[1]==='profile_id'&&row[2]===userId));
});
test('creation never claims success for absent/malformed RPC receipts or provider errors',async()=>{
 for(const options of [{createdId:null},{createdId:'invalid'},{createdId:userId},{business:{verification_status:'rejected'}},{memberships:[],count:0},{rpcError:{message:'private diagnostic'}},{rpcThrows:true}]){
  const f=fixture(options),response=await f.post();assert.equal(location(response),'/seller/onboarding?error=save');assert.equal(f.writes.length,1);assert.ok(!(await response.text()).includes('private'));
 }
});
test('business identifiers, duplicate fields, file scalars and unsafe input cannot reach writes',async()=>{
 for(const raw of [`display_name=Farm&business_id=invalid`,`display_name=Farm&business_id=${businessId}&business_id=${businessId}`,'display_name=Farm&display_name=Other','display_name=Farm&website_url=javascript%3Aalert(1)','display_name=Farm&business_type=clinic']){
  const f=fixture();await f.post({}, {},`expected_user=${userId}&business_type=farm&${raw}`);assert.equal(f.writes.length,0);
 }
 const f=fixture(),body=new FormData();body.set('expected_user',userId);body.set('display_name',new Blob(['invalid']), 'file.txt');
 // Multipart requests retain the same scalar validation as URL-encoded forms.
 const request=new Request('http://localhost:4321/api/seller/business',{method:'POST',headers:{origin:'http://localhost:4321'},body});
 const response=await f.post({}, {'content-type':request.headers.get('content-type')},await request.text());
 assert.equal(location(response),'/seller/onboarding?error=save');assert.equal(f.writes.length,0);
});
test('only current owner/admin membership in an active business may edit',async()=>{
 for(const options of [{membership:{profile_id:businessId}},{membership:{business_id:userId}},{membership:{member_role:'catalog_manager'}},{membership:{member_role:'viewer'}},{membership:{membership_status:'inactive'}},{membershipError:{}},{business:{is_active:false}},{business:{archived_at:'2026-01-01'}},{missingBusiness:true},{businessError:{}}]){
  const f=fixture(options),response=await f.post({business_id:businessId});assert.ok([403,404].includes(response.status));assert.equal(f.writes.length,0);
 }
});
test('confirmed owner/admin edits update only public business fields; type and verification remain protected',async()=>{
 for(const member_role of ['owner','admin']){
  const f=fixture({membership:{member_role}}),response=await f.post({business_id:businessId,business_type:'company',role:'admin',verification_status:'verified'});
  assert.equal(location(response),'/seller?saved=business');assert.deepEqual(f.writes,[{table:'businesses',value:{display_name:'पशु Farm',legal_name:null,public_email:null,public_phone:null,website_url:null}}]);
  assert.ok(f.reads.some(row=>row[0]==='business_memberships'&&row[1]==='profile_id'&&row[2]===userId));
 }
});
test('RLS zero-row updates, mismatched receipts and update errors cannot report success or retry writes',async()=>{
 for(const options of [{zeroRows:true},{updatedId:userId},{updateError:{message:'private diagnostic'}}]){
  const f=fixture(options),response=await f.post({business_id:businessId});assert.equal(location(response),'/seller?error=save');assert.equal(f.writes.length,1);assert.ok(!(await response.text()).includes('private'));
 }
});

test('stale or absent account identity cannot initiate web seller creation',async()=>{
 for(const expected_user of ['',businessId]){
  const f=fixture(),response=await f.post({expected_user});assert.equal(response.status,409);assert.equal(f.writes.length,0);
 }
 const f=fixture(),response=await f.post({}, {},`expected_user=${userId}&expected_user=${userId}&display_name=Farm&business_type=farm`);
 assert.equal(location(response),'/seller/onboarding?error=save');assert.equal(f.writes.length,0);
});
test('idempotent reused seller profile returns to existing profile without claiming a change',async()=>{
 const f=fixture({outcome:'reused'}),response=await f.post();
 assert.equal(location(response),'/seller/onboarding?recovered=business');assert.equal(f.writes.length,1);
 assert.equal(f.writes[0].name,'onboard_seller_business_v2');
});

const page=fs.readFileSync(new URL('../src/pages/seller/onboarding.astro',import.meta.url),'utf8');
const frontmatter=page.split('---')[1];
// Keep all Astro-dependent statements inside the per-request function.
// Replace only Astro's build-time import.meta.env binding with an explicit
// synthetic environment; run the real policy and locale helpers.
const imports=frontmatter.match(/^import .*;$/gm).join('\n');
const body=frontmatter.replace(/^import .*;$/gm,'').replaceAll('import.meta.env','environment');
const pageCode=ts.transpileModule(imports+
 '\nexport async function run(Astro:any,environment:any){'+body+'\nreturn {actorId,status,legalPreview,language,contactCopy};}',{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
async function renderOnboardingState(options={}){
 const f=fixture(options),exports={},headers=new Headers(),response={headers,status:200};
 const modules={'../../lib/supabase/api-auth':f.modules['../../../lib/supabase/api-auth'],'../../lib/seller/onboarding.server.js':onboarding,'../../../styles.css':{},'../../components/SiteHeader.astro':{},'../../lib/legal/policy-preview.js':legalPreview,'../../lib/i18n/web-language.js':webLanguage,'../../lib/seller/verification-copy.js':verificationCopy};
 new Function('require','exports',pageCode)(name=>{assert.ok(name in modules,name);return modules[name];},exports);
 return {state:await exports.run({request:new Request('http://localhost:4321/seller/onboarding',{headers:options.cookie?{cookie:options.cookie}:{}}),cookies:{},response,redirect:(url,status)=>({url,status})},options.environment??{}),response};
}
test('onboarding page uses the shared actor-scoped status and does not offer creation for existing or restricted ownership',async()=>{
 for(const [options,state] of [[{memberships:[],count:0},'can_create'],[{},'existing'],[{count:2,memberships:[{profile_id:userId,business_id:businessId,member_role:'owner',membership_status:'active'},{profile_id:userId,business_id:businessId,member_role:'owner',membership_status:'active'}]},'review_required']]){
  const r=await renderOnboardingState(options);assert.equal(r.state.status.state,state);assert.equal(r.state.actorId,userId);assert.equal(r.response.headers.get('cache-control'),'private, no-store');
 }
 assert.match(page,/status\.state === 'review_required'/);
 assert.match(page,/status\.state === 'existing'/);
 assert.match(page,/name="expected_user" value=\{actorId\}/);
});
test('seller web onboarding reports the existing contact gate without requiring contact to create a draft',async()=>{
 const missing=await renderOnboardingState();
 assert.equal(missing.state.status.business.verificationContactPresent,false);
 const present=await renderOnboardingState({business:{public_email:'seller@example.invalid'}});
 assert.equal(present.state.status.business.verificationContactPresent,true);
 assert.doesNotMatch(JSON.stringify(present.state.status),/seller@example/);
 assert.match(page,/verificationContactPresent===false/);
 assert.match(page,/contactCopy\.missing/);
 assert.match(page,/contactCopy\.guidance/);
 const hindi=await renderOnboardingState({cookie:'vetit-interface-language-v1=hi'});
 assert.match(hindi.state.contactCopy.guidance,/सत्यापन/);
 assert.doesNotMatch(hindi.state.contactCopy.guidance,/Before verification/);
});
test('onboarding page fails closed for auth or status outages and redirects signed-out users',async()=>{
 for(const options of [{authState:'unavailable'},{membershipError:{}}]){
  const r=await renderOnboardingState(options);assert.equal(r.response.status,503);assert.equal(r.state.status,null);
 }
 const r=await renderOnboardingState({authState:'unauthenticated'});assert.equal(r.state.status,302);assert.match(r.state.url,/^\/login\?/);
});

test('onboarding legal preview is gated by exact Test origin and explicit flag, with one interface language',async()=>{
 const testEnv={PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_LEGAL_PREVIEW:'true'};
 const selected=await renderOnboardingState({environment:testEnv,cookie:'vetit-interface-language-v1=hi'});
 assert.equal(selected.state.legalPreview,true);assert.equal(selected.state.language,'hi');
 for(const environment of [{},{...testEnv,VETIT_TEST_LEGAL_PREVIEW:'false'},{...testEnv,PUBLIC_SUPABASE_URL:'https://example.invalid'}]){
  const r=await renderOnboardingState({environment});assert.equal(r.state.legalPreview,false);assert.equal(r.state.language,'en');
 }
 assert.match(page,/legalPreview&&/);
});

const draftPage=fs.readFileSync(new URL('../src/pages/seller/products/new.astro',import.meta.url),'utf8');
const draftFront=draftPage.split('---')[1];
const draftSplit=draftFront.indexOf('Astro.response.headers');
const draftPageCode=ts.transpileModule(draftFront.slice(0,draftSplit)+
 'export async function run(Astro:any){'+draftFront.slice(draftSplit)+'\nreturn {catalogBusinesses,selectedBusiness,taxonomy,selectionRejected,unavailable};}',{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
const secondBusiness='20000000-0000-4000-8000-000000000002',inactiveBusiness='20000000-0000-4000-8000-000000000003',viewerBusiness='20000000-0000-4000-8000-000000000004';
const draftBusinesses=[
 {id:businessId,display_name:'First business',is_active:true},
 {id:secondBusiness,display_name:'Second business',is_active:true},
 {id:inactiveBusiness,display_name:'Inactive business',is_active:false},
 {id:viewerBusiness,display_name:'Viewer business',is_active:true},
];
const draftMemberships=draftBusinesses.map(b=>({business_id:b.id,member_role:b.id===viewerBusiness?'viewer':'owner'}));
async function renderDraftSelection(search='',options={}){
 const workspace=await import('../src/lib/seller/workspace.js');
 const exports={},response={status:200,headers:new Headers()};let taxonomyReads=0;
 const modules={
 '../../../../styles.css':{},'../../../components/SiteHeader.astro':{},'../../../components/seller/SellerProductForm.astro':{},
 '../../../lib/seller/data':{loadSellerDashboard:async()=>{if(options.fail)throw Error('private');return {user:options.signedOut?null:{id:userId},businesses:options.businesses??draftBusinesses,memberships:options.memberships??draftMemberships};},getSellerTaxonomy:async()=>{taxonomyReads++;return {state:options.taxonomyError?'error':'available',categories:[],animals:[]};}},
 '../../../lib/supabase/config':{getSupabasePublicConfig:()=>options.configured!==false},
 '../../../lib/seller/workspace.js':workspace,'../../../lib/seller/validation.js':validation};
 new Function('require','exports',draftPageCode)(name=>{assert.ok(name in modules,name);return modules[name];},exports);
 const url=new URL('http://localhost:4321/seller/products/new'+search);
 const state=await exports.run({url,request:new Request(url),cookies:{},response,redirect:(url,status)=>({url,status})});
 return {state,response,taxonomyReads};
}
test('new product page requires an explicit choice when multiple eligible businesses exist',async()=>{
 const r=await renderDraftSelection();assert.equal(r.response.status,200);assert.equal(r.state.selectedBusiness,null);assert.equal(r.taxonomyReads,0);assert.deepEqual(r.state.catalogBusinesses.map(b=>b.id),[businessId,secondBusiness]);
 const second=await renderDraftSelection('?business='+secondBusiness);assert.equal(second.state.selectedBusiness.id,secondBusiness);assert.equal(second.taxonomyReads,1);
 assert.match(draftPage,/businesses=\{\[selectedBusiness\]\}/);
 assert.equal(second.response.headers.get('cache-control'),'private, no-store');
 assert.equal(second.response.headers.get('vary'),'Cookie, Authorization');
});
test('new product page rejects stale, unauthorized, inactive, malformed or ambiguous business links without fallback',async()=>{
 for(const [search,status] of [['?business='+userId,403],['?business='+inactiveBusiness,403],['?business='+viewerBusiness,403],['?business=',400],['?business=malformed',400],['?business='+businessId+'&business='+secondBusiness,400]]){
  const r=await renderDraftSelection(search);assert.equal(r.response.status,status);assert.equal(r.state.selectionRejected,true);assert.equal(r.state.selectedBusiness,null);assert.equal(r.taxonomyReads,0);
 }
});
test('new product page preserves a valid signed-out deep link, handles one eligible business, and fails closed when access or taxonomy is unavailable',async()=>{
 const signedOut=await renderDraftSelection('?business='+secondBusiness,{signedOut:true});assert.equal(signedOut.state.status,302);assert.equal(new URL(signedOut.state.url,'https://vetit.invalid').searchParams.get('next'),'/seller/products/new?business='+secondBusiness);
 const one=await renderDraftSelection('',{memberships:[draftMemberships[0]]});assert.equal(one.state.selectedBusiness.id,businessId);assert.equal(one.taxonomyReads,1);
 const none=await renderDraftSelection('',{memberships:[]});assert.equal(none.response.status,403);assert.equal(none.taxonomyReads,0);
 for(const options of [{fail:true},{configured:false},{taxonomyError:true}]){const r=await renderDraftSelection('?business='+businessId,options);assert.equal(r.response.status,503);}
});

test('stale existing seller form never edits a shared business under another active account',async()=>{
 for(const member_role of ['owner','admin']){
  for(const expected of ['',businessId]){
   const f=fixture({membership:{member_role}}),r=await f.post({business_id:businessId,expected_user:expected});
   assert.equal(r.status,409);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(f.reads.length,0);assert.equal(f.writes.length,0);
  }
  const f=fixture({membership:{member_role}}),r=await f.post({}, {},`business_id=${businessId}&display_name=Farm`);
  assert.equal(r.status,409);assert.equal(f.reads.length,0);assert.equal(f.writes.length,0);
 }
 const f=fixture(),r=await f.post({}, {},`business_id=${businessId}&expected_user=${userId}&expected_user=${userId}&display_name=Farm`);
 assert.equal(r.status,400);assert.equal(f.reads.length,0);assert.equal(f.writes.length,0);
 const current=fixture(),valid=await current.post({business_id:businessId});
 assert.equal(location(valid),'/seller?saved=business');assert.equal(current.writes.length,1);
 const dashboard=fs.readFileSync(new URL('../src/pages/seller/index.astro',import.meta.url),'utf8');
 const businessForm=dashboard.match(/<form class="seller-business-form" method="post" action="\/api\/seller\/business">([\s\S]*?)<\/form>/);
 assert.ok(businessForm);assert.match(businessForm[1],/name="expected_user" value=\{dashboard.user\?\.id\}/);
});
