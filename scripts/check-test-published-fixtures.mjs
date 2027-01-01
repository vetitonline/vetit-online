// Run only after independently reviewed Test publication receipts exist.
// No writes, account credentials, redirects, persisted images or arbitrary endpoints.
import {readFileSync,statSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {selectTestFixtures,TEST_FIXTURE_SCOPES} from './test-fixture-scope.mjs';
import {checkedFetch} from './check-test-runtime.mjs';
import {cleanCheckoutRevision} from './test-build-revision.mjs';
import {NATIVE_TEST_API_ORIGIN,TEST_REVISION_HEADER,isBuildRevision} from '../src/lib/api/test-runtime-status.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {fetchCatalog} from '../src/lib/marketplace/catalog-client.js';
import {requestServices} from '../src/lib/services/service-client.js';
import {requestAppointmentSlots} from '../src/lib/services/appointment-client.js';
import {parseAppointmentTimestamp,sameAppointmentInstant} from '../src/lib/services/appointment-slots.js';
import {verifyTestFixturePhoto} from './test-fixture-photo.mjs';

const manifest=JSON.parse(readFileSync(new URL('../supabase/test-project/fixtures/marketplace-acceptance-20261228.json',import.meta.url),'utf8'));
const imageManifest=JSON.parse(readFileSync(new URL('../supabase/test-project/fixtures/images/manifest.json',import.meta.url),'utf8'));
const imagesByFile=new Map(imageManifest.map(x=>[x.file,x]));
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const exactKeys=(value,keys)=>record(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const sameSet=(a,b)=>Array.isArray(a)&&a.length===b.length&&new Set(a).size===a.length&&b.every(x=>a.includes(x));
const fail=code=>{throw Object.assign(new Error(code),{code});};
const owners=new Map(manifest.ownerSlots.map(x=>[x.key,x]));
const minor=rupees=>Math.round(rupees*100);

function validateReceipt(receipt,revision){
 const baseKeys=['version','environment','projectRef','revision','scope','products','services'];
 const withSlots=[2,3].includes(receipt?.version);
 if(!isBuildRevision(revision)||!exactKeys(receipt,withSlots?[...baseKeys,'approvedTestDate','slots']:baseKeys)
  ||![1,2,3,4].includes(receipt.version)||receipt.environment!=='isolated-test-only'||receipt.projectRef!==new URL(TEST_SUPABASE_ORIGIN).hostname.split('.')[0]
  ||receipt.revision!==revision||!TEST_FIXTURE_SCOPES.includes(receipt.scope)
  ||(receipt.version===4)!==(receipt.scope==='initial-products'))fail('invalid_receipt');
 const {products,services,serviceScopeIncluded}=selectTestFixtures(manifest,receipt.scope);
 if(!exactKeys(receipt.products,products.map(x=>x.key))||!exactKeys(receipt.services,services.map(x=>x.key)))fail('incomplete_receipt');
 const ids=[...Object.values(receipt.products),...Object.values(receipt.services)];
 const slotWindows=new Map();
 if(withSlots){
  if(!exactKeys(receipt.slots,services.map(x=>x.key))||typeof receipt.approvedTestDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(receipt.approvedTestDate))fail('invalid_slot_receipt');
  let date;
  try{date=parseAppointmentTimestamp(receipt.approvedTestDate+'T00:00:00+05:30');}catch{fail('invalid_slot_receipt');}
  const now=Date.now();
  for(const spec of services){
   const a=spec.availability;
   if(a.timezone!=='Asia/Kolkata'||a.durationMinutes!==spec.durationMinutes)fail('invalid_slot_manifest');
   const localDate=new Date(date+330*60000+a.dayOffsetFromApprovedTestDate*86400000).toISOString().slice(0,10);
   const start=parseAppointmentTimestamp(localDate+'T'+a.localStart+':00+05:30');
   if(start<=now||start>=now+31*86400000)fail('slot_window_unavailable');
   slotWindows.set(spec.key,{start:new Date(start).toISOString(),end:new Date(start+a.durationMinutes*60000).toISOString()});
  }
  ids.push(...Object.values(receipt.slots));
 }
 if(ids.some(x=>typeof x!=='string'||!uuid.test(x))||new Set(ids).size!==ids.length)fail('invalid_receipt_ids');
 return{products,services,serviceScopeIncluded,slotWindows};
}

function testPhoto(value){
 try{
  const u=new URL(value);
  return u.origin===TEST_SUPABASE_ORIGIN&&!u.username&&!u.password&&!u.hash
   &&u.pathname.startsWith('/storage/v1/object/sign/listing-images/')
   &&u.pathname.length>'/storage/v1/object/sign/listing-images/'.length
   &&Boolean(u.searchParams.get('token'));
 }catch{return false;}
}

function checkProduct(data,spec,id){
 if(data.state!=='available'||data.marketCode!=='IN'||data.pagination.truncated)fail('catalogue_unavailable_or_limited');
 if(data.products.length!==1||data.products[0].id!==id)fail('exact_product_not_found');
 const p=data.products[0];
 if(p.title!==spec.title||p.description!==spec.description||p.categorySlug!==spec.category
  ||p.sellerName!==owners.get(spec.owner)?.name||!sameSet(p.species,spec.species)||p.currencyCode!=='INR')fail('product_details_mismatch');
 const variantPrices=spec.variants.map(v=>minor(v.priceRupees));
 const expected=spec.basePriceRupees===null?Math.min(...variantPrices):minor(spec.basePriceRupees);
 if(p.priceMinor!==expected||p.priceIsFrom!==(spec.basePriceRupees===null))fail('product_price_mismatch');
 const variants=p.variants??[];
 const variantKeys=spec.variants.map(v=>JSON.stringify([v.optionName+': '+v.optionValue,minor(v.priceRupees)]));
 if(!sameSet(variants.map(v=>JSON.stringify([v.label,v.priceMinor])),variantKeys))fail('product_variant_mismatch');
 if(p.imageAlt!==spec.photo.alt||!testPhoto(p.imageUrl))fail('product_photo_reference_mismatch');
}
function checkService(data,spec,id){
 if(data.state!=='available'||data.truncated)fail('service_unavailable_or_limited');
 if(!data.categories.some(c=>c.slug===spec.category))fail('service_category_missing');
 const matches=data.services.filter(s=>s.id===id);
 if(matches.length!==1)fail('exact_service_not_found');
 const s=matches[0],owner=owners.get(spec.owner);
 if(s.title!==spec.title||s.description!==spec.description||s.categorySlug!==spec.category||s.providerName!==owner.name
  ||s.city!==owner.provider.city||s.mode!==spec.deliveryMode||s.currencyCode!=='INR'||s.pricePaise!==minor(spec.priceRupees)
  ||s.durationMinutes!==spec.durationMinutes||s.appointmentRequired!==true)fail('service_details_mismatch');
}

export async function probePublishedFixtures({expectedRevision,receipt,fetchImpl=fetch,deadlineMs=6000}={}){
 if(!Number.isInteger(deadlineMs)||deadlineMs<10||deadlineMs>10000)fail('invalid_deadline');
 const {products,services,serviceScopeIncluded,slotWindows}=validateReceipt(receipt,expectedRevision);
 const requiresSlots=[2,3].includes(receipt.version),requiresPhotos=[3,4].includes(receipt.version);
 const checks=[],slotChecks=[],photoChecks=[];
 let metadataVerified=false,interrupted=false;
 const result=()=>{
  const publicFixtureDetailsVerified=metadataVerified&&checks.length===products.length+services.length&&checks.every(x=>x.state==='passed');
  const publicSlotDetailsVerified=metadataVerified&&serviceScopeIncluded&&requiresSlots&&!interrupted&&slotChecks.length===services.length&&slotChecks.every(x=>x.state==='passed');
  const photoBytesVerified=metadataVerified&&requiresPhotos&&photoChecks.length===products.length&&photoChecks.every(x=>x.state==='passed');
  return{expectedRevision,scope:receipt.scope,serviceScopeIncluded,plannedProducts:products.length,plannedServices:services.length,metadataVerified,
  checks,publicFixtureDetailsVerified,slotChecks,publicSlotDetailsVerified,photoChecks,selectedScopeVerified:publicFixtureDetailsVerified&&(!requiresSlots||publicSlotDetailsVerified)&&(!requiresPhotos||photoBytesVerified),
  publicServiceDetailsVerified:serviceScopeIncluded&&metadataVerified&&checks.filter(x=>x.kind==='service').length===services.length&&checks.filter(x=>x.kind==='service').every(x=>x.state==='passed'),
  recoveryVerified:false,
  // A receipt maps independently published IDs; this command does not certify approval or deeper application behaviour.
  publicationApprovalVerified:false,photoBytesVerified,photoRenderedVerified:false,stockVerified:false,slotsVerified:false,
  authenticatedRoleVerified:false,protectedBrowserVerified:false,nativeBundleVerified:false,physicalDeviceVerified:false};
 };
 const read=url=>checkedFetch(url,expectedRevision,fetchImpl,{deadlineMs});
 try{
  const response=await read(new URL('/api/test-readiness',NATIVE_TEST_API_ORIGIN).href);
  const b=await response.json();
  if(response.status!==200||b?.apiVersion!==1||b.environment!=='isolated-test'||b.state!=='configured'
   ||b.revision!==expectedRevision||response.headers.get(TEST_REVISION_HEADER)!==expectedRevision)fail('test_metadata_unavailable');
  metadataVerified=true;
 }catch{
  return result();
 }
 async function guarded(kind,key,action,sink=checks){
  if(interrupted)return;
  let transportCode;
  const wrap=async url=>{try{return await read(url);}catch(error){transportCode=error.code;throw error;}};
  try{await action(wrap);sink.push({kind,key,state:'passed'});}
  catch(error){
   const code=transportCode??error.code;
   const safeCodes=new Set(['catalogue_unavailable_or_limited','exact_product_not_found','product_details_mismatch','product_price_mismatch','product_variant_mismatch',
    'product_photo_reference_mismatch','service_unavailable_or_limited','service_category_missing','exact_service_not_found','service_details_mismatch','exact_slot_unavailable','slot_time_mismatch',
    'response_revision_mismatch','redirect_or_wrong_origin','unexpected_origin','non_json_response','response_too_large','empty_response','invalid_response','timeout','connection_failed',
    'invalid_photo_expectation','photo_reference_not_exact_test_png','photo_redirect_or_wrong_origin','photo_unavailable','photo_byte_count_mismatch','photo_png_metadata_mismatch','photo_digest_mismatch','photo_timeout','photo_connection_failed']);
   sink.push({kind,key,state:'failed',reason:safeCodes.has(code)?code:'invalid_or_unavailable'});
   // Do not keep probing a changed deployment, a redirect, or a failing transport.
   if(transportCode)interrupted=true;
  }
 }
 for(const p of products){
  if(interrupted)break;
  let signedUrl;
  await guarded('product',p.key,async wrap=>{
   const data=await fetchCatalog({product:receipt.products[p.key],pageSize:1},{baseUrl:NATIVE_TEST_API_ORIGIN,fetchImpl:wrap});
   checkProduct(data,p,receipt.products[p.key]);
   if(requiresPhotos)signedUrl=data.products[0].imageUrl;
  });
  if(requiresPhotos&&!interrupted){
   if(!checks.some(c=>c.kind==='product'&&c.key===p.key&&c.state==='passed')){
    photoChecks.push({kind:'photo',key:p.key,state:'blocked',reason:'product_details_unverified'});
   }else await guarded('photo',p.key,async()=>{
    await verifyTestFixturePhoto({imageUrl:signedUrl,listingId:receipt.products[p.key],expected:imagesByFile.get(p.photo.file),fetchImpl,deadlineMs});
   },photoChecks);
  }
 }
 for(const s of services)await guarded('service',s.key,async wrap=>{
  const location=owners.get(s.owner).provider;
  const data=await requestServices({baseUrl:NATIVE_TEST_API_ORIGIN,filters:{category:s.category,city:location.city,postalCode:location.pin,countryCode:'IN',limit:100},fetchImpl:wrap});
  checkService(data,s,receipt.services[s.key]);
 });
 if(requiresSlots)for(const s of services){
  if(interrupted)break;
  if(!checks.some(c=>c.kind==='service'&&c.key===s.key&&c.state==='passed')){
   slotChecks.push({kind:'slot',key:s.key,state:'blocked',reason:'service_details_unverified'});
   continue;
  }
  await guarded('slot',s.key,async wrap=>{
   const data=await requestAppointmentSlots({baseUrl:NATIVE_TEST_API_ORIGIN,serviceListingId:receipt.services[s.key],slotId:receipt.slots[s.key],fetchImpl:wrap});
   if(data.state!=='available'||data.truncated||data.slots.length!==1||data.slots[0].id!==receipt.slots[s.key])fail('exact_slot_unavailable');
   const expected=slotWindows.get(s.key);
   if(!sameAppointmentInstant(data.slots[0].startsAt,expected.start)||!sameAppointmentInstant(data.slots[0].endsAt,expected.end)
    ||parseAppointmentTimestamp(data.slots[0].startsAt)<=Date.now())fail('slot_time_mismatch');
  },slotChecks);
 }
 return result();
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  if(process.argv.length!==3||statSync(process.argv[2]).size>16384)fail('invalid_receipt_file');
  const receipt=JSON.parse(readFileSync(process.argv[2],'utf8'));
  const report=await probePublishedFixtures({expectedRevision:cleanCheckoutRevision(),receipt});
  console.log(JSON.stringify(report,null,2));process.exitCode=report.selectedScopeVerified?0:2;
 }catch{
  console.error('Fixture check not started. Use a clean matching checkout and a complete private Test publication-ID receipt for the selected scope; no contents disclosed.');
  process.exitCode=1;
 }
}
