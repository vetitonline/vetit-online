import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {probeTestFixtureFilters} from '../scripts/check-test-fixture-filter-boundaries.mjs';
import {NATIVE_TEST_API_ORIGIN,TEST_REVISION_HEADER} from '../src/lib/api/test-runtime-status.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const manifest=JSON.parse(readFileSync(new URL('../supabase/test-project/fixtures/marketplace-acceptance-20261228.json',import.meta.url)));
const revision='b'.repeat(40);
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owners=new Map(manifest.ownerSlots.map(x=>[x.key,x]));
const families=['dogs','cats','fish','cattle','rabbits'];
function setup(scope='initial',change=()=>null){
 const included=s=>scope==='expanded'||owners.get(s.owner).phase==='initial';
 const products=manifest.products.filter(included),services=manifest.services.filter(included);
 const receipt={version:1,environment:'isolated-test-only',projectRef:new URL(TEST_SUPABASE_ORIGIN).hostname.split('.')[0],revision,scope,
 products:Object.fromEntries(products.map((s,i)=>[s.key,id(10+i)])),services:Object.fromEntries(services.map((s,i)=>[s.key,id(100+i)]))};
 const productRow=s=>({id:receipt.products[s.key],slug:s.key,title:s.title,description:s.description,categoryId:id(500),category:s.category,
 categorySlug:s.category,sellerName:owners.get(s.owner).name,species:s.species,priceMinor:100,priceIsFrom:false,currencyCode:'INR',imageUrl:null,imageAlt:null});
 const serviceRow=s=>({id:receipt.services[s.key],businessId:id(700),title:s.title,description:s.description,categoryName:s.category,categorySlug:s.category,providerName:owners.get(s.owner).name,
 mode:s.deliveryMode,city:owners.get(s.owner).provider.city,locality:null,providerSlug:null,pricePaise:s.priceRupees*100,currencyCode:'INR',
 durationMinutes:s.durationMinutes,appointmentRequired:true,distanceKm:null});
 const calls=[];const response=(data,rev=revision)=>Response.json(data,{headers:{[TEST_REVISION_HEADER]:rev}});
 const fetchImpl=async(url,init)=>{
  const u=new URL(url);calls.push(u.pathname+u.search);
  assert.equal(u.origin,NATIVE_TEST_API_ORIGIN);assert.equal(init.method,'GET');assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
  assert.equal(init.headers.authorization,undefined);
  const p=u.searchParams;
  if(u.pathname==='/api/test-readiness'){
   const body={apiVersion:1,environment:'isolated-test',state:'configured',revision};
   return change({u,body,response,products,services,productRow,serviceRow})??response(body);
  }
  if(u.pathname==='/api/catalog/window'){
   const slug=p.get('animal');assert.equal(p.get('pageSize'),'48');
   const body={apiVersion:2,state:'available',marketCode:'IN',products:products.filter(s=>!slug||s.species.includes(slug)).map(productRow),
    taxonomy:{animals:families.map((slug,i)=>({slug,label:slug,id:id(1000+i)})),categories:[]},
    window:{pageSize:48,hasNext:false,hasPrevious:false,nextCursor:null,previousCursor:null},filters:{animal:slug??null}};
   return change({u,body,response,products,services,productRow,serviceRow})??response(body);
  }
  assert.equal(u.pathname,'/api/services');assert.equal(p.get('countryCode'),'IN');assert.equal(p.get('limit'),'100');
  const body={apiVersion:1,state:'available',truncated:false,categories:[],services:services.filter(s=>{
   const loc=owners.get(s.owner).provider;
   return (!p.get('city')||loc.city.toLowerCase().includes(p.get('city').toLowerCase()))&&(!p.get('postalCode')||loc.pin.startsWith(p.get('postalCode')));
  }).map(serviceRow)};
  return change({u,body,response,products,services,productRow,serviceRow})??response(body);
 };
 return {receipt,fetchImpl,calls};
}
const run=f=>probeTestFixtureFilters({expectedRevision:revision,receipt:f.receipt,fetchImpl:f.fetchImpl});
test('all five launch species, clear filters and independent city/postcode search are bounded on both scopes',async()=>{
 for(const [scope,count] of [['initial',11],['expanded',21]]){
  const f=setup(scope),r=await run(f);
  assert.equal(r.fixtureFilterBoundariesVerified,true,JSON.stringify(r));assert.equal(f.calls.length,count);assert.equal(r.plannedChecks,count-1);
  assert.deepEqual(r.checks.filter(c=>c.kind==='catalogue').map(c=>c.key),['all',...families]);
  assert.ok(r.checks.some(c=>c.key==='conflicting-city-postcode'&&c.expectedFixtures===0));
  for(const k of ['publicationApprovalVerified','photoBytesVerified','stockVerified','slotsVerified','authenticatedRoleVerified','protectedBrowserVerified','nativeBundleVerified','physicalDeviceVerified'])assert.equal(r[k],false);
  assert.doesNotMatch(JSON.stringify(r),/00000000-0000-4000-8000/);
 }
});
test('empty All or missing representative product causes failure, never a false pass',async()=>{
 const f=setup('initial',({u,body,response})=>u.pathname==='/api/catalog/window'&&!u.searchParams.has('animal')?response({...body,products:[]}):null);
 const r=await run(f);assert.equal(r.fixtureFilterBoundariesVerified,false);
 assert.equal(r.checks.find(c=>c.key==='all'&&c.kind==='catalogue').missingFixtures.length,7);
});
test('ignored species filter and unknown nonmatching product are detected',async()=>{
 const f=setup('initial',({u,body,response,products,productRow})=>{
  if(u.searchParams.get('animal')==='fish')return response({...body,products:[...body.products,productRow(products.find(p=>p.key==='bowl'))]});
  if(u.searchParams.get('animal')==='cats')return response({...body,products:[...body.products,{...productRow(products[0]),id:id(2222)}]});
  return null;
 });
 const r=await run(f);assert.equal(r.fixtureFilterBoundariesVerified,false);
 const fish=r.checks.find(c=>c.key==='fish'),cats=r.checks.find(c=>c.key==='cats');
 assert.deepEqual(fish.unexpectedFixtures,['bowl']);assert.equal(fish.nonmatchingRows,1);
 assert.equal(cats.nonmatchingRows,1);assert.equal(cats.state,'failed');
});
test('city, postcode and conflicting filter failures are distinct',async()=>{
 const f=setup('expanded',({u,body,response,services,serviceRow})=>{
  if(u.pathname!=='/api/services')return null;
  const p=u.searchParams;
  if(p.get('city')==='Pune'&&!p.has('postalCode'))return response({...body,services:services.map(serviceRow)});
  if(p.get('postalCode')==='411001'&&!p.has('city'))return response({...body,services:[]});
  if(p.has('city')&&p.has('postalCode'))return response({...body,services:[serviceRow(services[0])]});
  return null;
 });
 const r=await run(f);assert.equal(r.fixtureFilterBoundariesVerified,false);
 assert.ok(r.checks.find(c=>c.key==='vet-city').unexpectedFixtures.includes('groom'));
 assert.deepEqual(r.checks.find(c=>c.key==='vet-postcode').missingFixtures,['vet']);
 assert.deepEqual(r.checks.find(c=>c.key==='conflicting-city-postcode').unexpectedFixtures,['vet']);
});
test('incomplete pages, truncated service searches and duplicate IDs cannot prove absence',async()=>{
 const f=setup('initial',({u,body,response})=>{
  if(u.searchParams.get('animal')==='dogs')return response({...body,window:{...body.window,hasNext:true,nextCursor:'more'}});
  if(u.searchParams.get('animal')==='fish')return response({...body,products:[...body.products,...body.products]});
  if(u.searchParams.get('animal')==='rabbits')return response({...body,filters:{animal:'dogs'}});
  if(u.pathname==='/api/services'&&u.searchParams.get('city')==='Pune')return response({...body,truncated:true});
  return null;
 });
 const r=await run(f);assert.equal(r.fixtureFilterBoundariesVerified,false);
 assert.equal(r.checks.find(c=>c.key==='dogs').reason,'catalogue_window_incomplete');
 assert.equal(r.checks.find(c=>c.key==='fish').reason,'duplicate_result');
 assert.equal(r.checks.find(c=>c.key==='rabbits').reason,'catalogue_filter_echo_mismatch');
 assert.equal(r.checks.find(c=>c.key==='vet-city').reason,'service_window_incomplete');
});
test('wrong metadata stops before any search; response revision drift stops the remaining searches',async()=>{
 const a=setup('initial',({u,body,response})=>u.pathname==='/api/test-readiness'?response({...body,revision:'a'.repeat(40)}):null);
 const ar=await run(a);assert.equal(ar.metadataVerified,false);assert.equal(a.calls.length,1);
 const b=setup('initial',({u,body,response})=>u.searchParams.get('animal')==='dogs'?response(body,'a'.repeat(40)):null);
 const br=await run(b);assert.equal(br.fixtureFilterBoundariesVerified,false);assert.equal(b.calls.length,3);
 assert.equal(br.checks.find(c=>c.key==='dogs').reason,'response_revision_mismatch');
});
test('malformed, cross-project and mismatched receipt rejected before requests',async()=>{
 for(const change of [
  r=>{r.projectRef='wrong';},r=>{r.revision='a'.repeat(40);},r=>{r.secret='do not log';},
  r=>{delete r.products.bowl;},r=>{r.products.bowl=r.products['dog-food'];},r=>{r.services.vet='not-a-uuid';},
  r=>{r.version=3;r.slots={vet:id(600)};r.approvedTestDate='2026-02-30';}
 ]){const f=setup();change(f.receipt);await assert.rejects(()=>run(f),/receipt/);assert.equal(f.calls.length,0);}
});
test('existing version 3 receipt is usable for this independent read-only test without asserting slot/image verification',async()=>{
 const f=setup();f.receipt.version=3;f.receipt.slots={vet:id(600)};f.receipt.approvedTestDate='2026-12-31';
 const r=await run(f);assert.equal(r.fixtureFilterBoundariesVerified,true);assert.equal(r.photoBytesVerified,false);assert.equal(r.slotsVerified,false);
});
