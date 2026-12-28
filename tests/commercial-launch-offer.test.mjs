import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {INTRODUCTORY_OFFER_DAYS,previewLaunchOffer} from '../src/lib/finance/commercial-launch-offer.js';

const preview = value => previewLaunchOffer(new URLSearchParams(value));
test('fixed 90 India calendar days including launch day; no dependence on clock or draft',()=>{
  assert.equal(INTRODUCTORY_OFFER_DAYS,90);
  assert.deepEqual(preview(''),{state:'unscheduled'});
  for(const [start,last,review] of [
    ['2027-01-01','2027-03-31','2027-04-01'],
    ['2028-01-01','2028-03-30','2028-03-31'],
    ['2026-12-31','2027-03-30','2027-03-31'],
  ]) assert.deepEqual(preview('proposedLaunchDate='+start),{state:'preview_only',proposedLaunchDate:start,finalOfferDate:last,reviewFromDate:review});
});
test('reject invalid dates, duplicate parameters, price/activation fields and overflow',()=>{
  for(const value of ['2027-02-29','2027-04-31','2027-1-01','2027-01-01T00:00:00Z','0000-01-01','9999-12-31','']) assert.deepEqual(preview('proposedLaunchDate='+value),{state:'invalid'});
  for(const query of ['proposedLaunchDate=2027-01-01&proposedLaunchDate=2027-02-01','proposedLaunchDate=2027-01-01&activate=true','proposedLaunchDate=2027-01-01&launchDays=30','fee=999']) assert.deepEqual(preview(query),{state:'invalid'});
});
test('admin rehearsal is read-only, gated and makes no billing or date persistence claim',()=>{
  const source=readFileSync(new URL('../src/pages/admin/launch-offer.astro',import.meta.url),'utf8');
  assert.match(source,/pricingDraftsEnabled/);
  assert.match(source,/authenticateApiRequest/);
  assert.match(source,/isPricingAdmin\(auth\)/);
  assert.match(source,/enabled&&admin&&Astro.request.method==='GET'/);
  assert.match(source,/private, no-store/);
  assert.match(source,/No automatic paid conversion/);
  assert.match(source,/No public launch date is set here/);
  assert.doesNotMatch(source,/callProposedCommerceRpc|\.rpc\(|method="post"|name="activate"|set:html/);
});
test('actual route denies unauthorized previews and non-GET requests without any write dependency',async()=>{
  const ts=(await import('typescript')).default;
  const pricing=await import('../src/lib/finance/commercial-pricing-drafts.js');
  const {TEST_SUPABASE_ORIGIN}=await import('../src/lib/supabase/test-endpoints.js');
  const source=readFileSync(new URL('../src/pages/admin/launch-offer.astro',import.meta.url),'utf8');
  const code=source.match(/^---\n([\s\S]*?)\n---/)[1].replaceAll('import.meta.env','env');
  const compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const run=async({auth={state:'authenticated',user:{app_metadata:{vetit_admin:true}}},method='GET',flag='true',query='proposedLaunchDate=2027-01-01'}={})=>{
    let checks=0;const headers=new Map(),url=new URL('https://isolated.example.invalid/admin/launch-offer?'+query);
    const Astro={request:new Request(url,{method}),url,cookies:{},response:{status:200,headers:{set:(k,v)=>headers.set(k,v)}},redirect:(path,status)=>({path,status})};
    const deps={'../../lib/finance/commercial-pricing-drafts.js':pricing,'../../lib/finance/commercial-launch-offer.js':{INTRODUCTORY_OFFER_DAYS,previewLaunchOffer},'../../lib/supabase/api-auth':{authenticateApiRequest:async()=>{checks++;return auth;}},'../../../styles.css':{},'../../components/SiteHeader.astro':{}};
    const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
    const result=await new AsyncFunction('require','exports','Astro','env',compiled+';return {allowed,preview};')(name=>{assert.ok(Object.hasOwn(deps,name),name);return deps[name];},{},Astro,{PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_PRICING_DRAFTS:flag});
    assert.equal(headers.get('Cache-Control'),'private, no-store');
    return {status:Astro.response.status,checks,result};
  };
  assert.equal((await run()).result.preview.state,'preview_only');
  for(const [options,status] of [[{method:'POST'},405],[{query:'activate=true'},400],[{auth:{state:'unavailable'}},503],[{auth:{state:'authenticated',user:{user_metadata:{vetit_admin:true}}}},403],[{flag:'false'},404]]){
    const result=await run(options);assert.equal(result.status,status);
    if(status!==400)assert.equal(result.result.preview.state,'unscheduled');
    if(status===404)assert.equal(result.checks,0);
  }
  assert.deepEqual((await run({auth:{state:'unauthenticated'}})).result,{path:'/admin/login',status:302});
});
