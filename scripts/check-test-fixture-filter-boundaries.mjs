// Targeted, bounded read-only check after fixture publication, not an approval.
// Reuses the existing private fixture receipt and the shared public clients.
import {readFileSync,statSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {checkedFetch} from './check-test-runtime.mjs';
import {cleanCheckoutRevision} from './test-build-revision.mjs';
import {NATIVE_TEST_API_ORIGIN,isBuildRevision} from '../src/lib/api/test-runtime-status.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {fetchCatalogWindow} from '../src/lib/marketplace/catalog-client.js';
import {requestServices} from '../src/lib/services/service-client.js';
import {normalizePostalCode} from '../src/lib/services/service-search.js';

const manifest=JSON.parse(readFileSync(new URL('../supabase/test-project/fixtures/marketplace-acceptance-20261228.json',import.meta.url),'utf8'));
const families=['dogs','cats','fish','cattle','rabbits'];
const owners=new Map(manifest.ownerSlots.map(x=>[x.key,x]));
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const isRecord=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,keys)=>isRecord(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const fail=code=>{throw Object.assign(Error(code),{code});};
const scopeKeys=(scope,kind)=>manifest[kind].filter(x=>scope==='expanded'||owners.get(x.owner)?.phase==='initial');
function reviewReceipt(r,expectedRevision){
 const base=['version','environment','projectRef','revision','scope','products','services'];
 const withSlots=[2,3].includes(r?.version);
 if(!isBuildRevision(expectedRevision)||!exact(r,withSlots?[...base,'approvedTestDate','slots']:base)||
 ![1,2,3].includes(r.version)||r.environment!=='isolated-test-only'||r.projectRef!==new URL(TEST_SUPABASE_ORIGIN).hostname.split('.')[0]||
 r.revision!==expectedRevision||!['initial','expanded'].includes(r.scope))fail('invalid_receipt');
 const products=scopeKeys(r.scope,'products'),services=scopeKeys(r.scope,'services');
 if(!exact(r.products,products.map(x=>x.key))||!exact(r.services,services.map(x=>x.key)))fail('incomplete_receipt');
 const ids=[...Object.values(r.products),...Object.values(r.services)];
 if(withSlots){
  if(!exact(r.slots,services.map(x=>x.key))||typeof r.approvedTestDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.approvedTestDate)||
   !Number.isFinite(Date.parse(r.approvedTestDate+'T00:00:00Z'))||new Date(r.approvedTestDate+'T00:00:00Z').toISOString().slice(0,10)!==r.approvedTestDate)fail('invalid_slot_receipt');
  ids.push(...Object.values(r.slots));
 }
 if(ids.some(id=>typeof id!=='string'||!uuid.test(id))||new Set(ids).size!==ids.length)fail('invalid_receipt_ids');
 return {products,services};
}
const same=(a,b)=>String(a??'').toLocaleLowerCase().includes(String(b).toLocaleLowerCase());
function membership(rows,specs,idMap,expected){
 const found=new Set(rows.map(row=>row.id));
 if(found.size!==rows.length)fail('duplicate_result');
 const wanted=new Set(expected.map(s=>s.key));
 const missing=expected.filter(s=>!found.has(idMap[s.key])).map(s=>s.key);
 const unexpected=specs.filter(s=>!wanted.has(s.key)&&found.has(idMap[s.key])).map(s=>s.key);
 return {missingFixtures:missing,unexpectedFixtures:unexpected,expectedFixtures:expected.length};
}

/** Bounded API regression only. A truncated window never proves absence. */
export async function probeTestFixtureFilters({expectedRevision,receipt,fetchImpl=fetch,deadlineMs=6000}={}){
 if(!Number.isInteger(deadlineMs)||deadlineMs<10||deadlineMs>10000)fail('invalid_deadline');
 const {products,services}=reviewReceipt(receipt,expectedRevision);
 const checks=[];let metadataVerified=false,interrupted=false;
 const targets=services.map(s=>({spec:s,location:owners.get(s.owner).provider}));
 const serviceLocations=[...owners.values()].filter(x=>x.provider).map(x=>x.provider);
 const first=targets[0].location,other=serviceLocations.find(x=>!same(x.city,first.city)&&!same(first.city,x.city)&&normalizePostalCode(x.pin)!==normalizePostalCode(first.pin));
 if(!other)fail('invalid_fixture_manifest');
 const servicePlan=[{key:'all',filters:{}}];
 for(const {spec,location} of targets)servicePlan.push(
  {key:spec.key+'-city',filters:{city:location.city}},
  {key:spec.key+'-postcode',filters:{postalCode:location.pin}});
 // Two valid filters belonging to different fixture locations. Unrelated
 // legitimate results may exist; the approved fixture IDs must not match.
 servicePlan.push({key:'conflicting-city-postcode',filters:{city:first.city,postalCode:other.pin}});
 const planned=6+servicePlan.length;
 const report=()=>({expectedRevision,scope:receipt.scope,metadataVerified,plannedChecks:planned,checks,
  fixtureFilterBoundariesVerified:metadataVerified&&!interrupted&&checks.length===planned&&checks.every(c=>c.state==='passed'),
  publicationApprovalVerified:false,photoBytesVerified:false,stockVerified:false,slotsVerified:false,authenticatedRoleVerified:false,
  protectedBrowserVerified:false,nativeBundleVerified:false,physicalDeviceVerified:false,hostedWrites:0});
 const read=url=>checkedFetch(url,expectedRevision,fetchImpl,{deadlineMs});
 try{
  const r=await read(new URL('/api/test-readiness',NATIVE_TEST_API_ORIGIN).href),b=await r.json();
  if(r.status!==200||b?.apiVersion!==1||b.environment!=='isolated-test'||b.state!=='configured'||b.revision!==expectedRevision)fail('test_metadata_unavailable');
  metadataVerified=true;
 }catch{return report();}
 async function guard(kind,key,action){
  if(interrupted)return;
  let transport;
  const wrap=async url=>{try{return await read(url);}catch(error){transport=error;throw error;}};
  try{
   const details=await action(wrap);
   const mismatched=details.missingFixtures.length||details.unexpectedFixtures.length||details.nonmatchingRows>0;
   checks.push({kind,key,state:mismatched?'failed':'passed',...details});
  }catch(error){
   if(transport)interrupted=true;
   checks.push({kind,key,state:transport?'blocked':'failed',reason:transport?.code??error.code??'invalid_or_unavailable'});
  }
 }
 for(const family of ['',...families])await guard('catalogue',family||'all',async wrap=>{
  const r=await fetchCatalogWindow({animal:family,pageSize:48},{baseUrl:NATIVE_TEST_API_ORIGIN,fetchImpl:wrap});
  if(r.state!=='available'||r.marketCode!=='IN')fail('catalogue_unavailable');
  if(r.window.pageSize!==48||r.window.hasNext||r.window.hasPrevious)fail('catalogue_window_incomplete');
  if(!r.filters||r.filters.animal!==(family||null))fail('catalogue_filter_echo_mismatch');
  if(!families.every(f=>r.taxonomy.animals.some(a=>a.slug===f)))fail('launch_taxonomy_missing');
  const wanted=products.filter(s=>!family||s.species.includes(family));
  return {...membership(r.products,products,receipt.products,wanted),
   nonmatchingRows:family?r.products.filter(p=>!p.species.includes(family)).length:0};
 });
 for(const {key,filters} of servicePlan)await guard('service',key,async wrap=>{
  const r=await requestServices({baseUrl:NATIVE_TEST_API_ORIGIN,filters:{...filters,countryCode:'IN',limit:100},fetchImpl:wrap});
  if(r.state!=='available')fail('service_unavailable');
  if(r.truncated)fail('service_window_incomplete');
  const wanted=targets.filter(({location})=>(!filters.city||same(location.city,filters.city))&&
   (!filters.postalCode||normalizePostalCode(location.pin).startsWith(normalizePostalCode(filters.postalCode)))).map(t=>t.spec);
  return {...membership(r.services,services,receipt.services,wanted),
   nonmatchingRows:filters.city?r.services.filter(s=>!same(s.city,filters.city)).length:0};
 });
 return report();
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  if(process.argv.length!==3)fail('invalid_arguments');
  const file=process.argv[2],stat=statSync(file);
  if(!stat.isFile()||stat.size>65536)fail('invalid_receipt_file');
  const r=await probeTestFixtureFilters({expectedRevision:cleanCheckoutRevision(),receipt:JSON.parse(readFileSync(file,'utf8'))});
  console.log(JSON.stringify(r,null,2));process.exitCode=r.fixtureFilterBoundariesVerified?0:2;
 }catch{console.error('Test filter check not started. Use a valid private receipt and clean matching checkout.');process.exitCode=1;}
}
