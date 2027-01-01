import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {probePublishedFixtures} from '../scripts/check-test-published-fixtures.mjs';
import {NATIVE_TEST_API_ORIGIN,TEST_REVISION_HEADER} from '../src/lib/api/test-runtime-status.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const manifest=JSON.parse(readFileSync(new URL('../supabase/test-project/fixtures/marketplace-acceptance-20261228.json',import.meta.url),'utf8'));
const revision='a'.repeat(40);
const owners=new Map(manifest.ownerSlots.map(o=>[o.key,o]));
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const minor=n=>Math.round(n*100);
function setup(scope='initial',override=()=>null){
 const include=x=>scope==='expanded'||owners.get(x.owner).phase==='initial';
 const products=manifest.products.filter(include),services=scope==='initial-products'?[]:manifest.services.filter(include);
 const receipt={version:1,environment:'isolated-test-only',projectRef:new URL(TEST_SUPABASE_ORIGIN).hostname.split('.')[0],revision,scope,
  products:Object.fromEntries(products.map((x,i)=>[x.key,id(i+1)])),services:Object.fromEntries(services.map((x,i)=>[x.key,id(i+101)]))};
 const calls=[];
 const response=(body,rev=revision)=>Response.json(body,{headers:{[TEST_REVISION_HEADER]:rev}});
 const fetchImpl=async(url,init)=>{
  const u=new URL(url);calls.push(u.pathname);
  assert.equal(u.origin,NATIVE_TEST_API_ORIGIN);assert.equal(init.method,'GET');
  assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');
  assert.equal(init.headers.authorization,undefined);
  if(u.pathname==='/api/test-readiness')return override({path:u.pathname,response})??response({apiVersion:1,environment:'isolated-test',state:'configured',revision});
  if(u.pathname==='/api/catalog'){
   const p=products.find(x=>receipt.products[x.key]===u.searchParams.get('product'));
   assert.ok(p);assert.equal(u.searchParams.get('pageSize'),'1');
   const price=p.basePriceRupees===null?Math.min(...p.variants.map(v=>minor(v.priceRupees))):minor(p.basePriceRupees);
   const variants=p.variants.map((v,i)=>({id:id(1000+i),active:true,label:v.optionName+': '+v.optionValue,priceMinor:minor(v.priceRupees),currencyCode:'INR'}));
   const row={id:receipt.products[p.key],slug:'synthetic-'+p.key,title:p.title,description:p.description,category:'Synthetic category',categorySlug:p.category,categoryId:id(500),
    sellerName:owners.get(p.owner).name,species:p.species,priceMinor:price,priceIsFrom:p.basePriceRupees===null,currencyCode:'INR',variants,
    imageUrl:TEST_SUPABASE_ORIGIN+'/storage/v1/object/sign/listing-images/synthetic.png?token=synthetic-private-reference',imageAlt:p.photo.alt};
   const body={apiVersion:1,state:'available',marketCode:'IN',products:[row],taxonomy:{animals:[],categories:[]},
    pagination:{page:1,pageSize:1,total:1,pageCount:1,hasPrevious:false,hasNext:false,truncated:false}};
   return override({path:u.pathname,key:p.key,body,row,response})??response(body);
  }
  assert.equal(u.pathname,'/api/services');
  const s=services.find(x=>x.category===u.searchParams.get('category'));
  assert.ok(s);const owner=owners.get(s.owner);
  assert.equal(u.searchParams.get('city'),owner.provider.city);assert.equal(u.searchParams.get('postalCode'),owner.provider.pin);assert.equal(u.searchParams.get('countryCode'),'IN');
  const row={id:receipt.services[s.key],businessId:id(200),title:s.title,description:s.description,categorySlug:s.category,categoryName:'Synthetic category',
   providerName:owner.name,providerSlug:null,mode:s.deliveryMode,city:owner.provider.city,locality:null,distanceKm:null,pricePaise:minor(s.priceRupees),currencyCode:'INR',durationMinutes:s.durationMinutes,appointmentRequired:true};
  const body={apiVersion:1,state:'available',services:[row],categories:[{slug:s.category,name:'Synthetic category',parentSlug:null,requiresProfessionalVerification:false,requiresLegalReview:false}],truncated:false};
  return override({path:u.pathname,key:s.key,body,row,response})??response(body);
 };
 return {receipt,calls,fetchImpl,products,services};
}
test('initial and expanded exact published fixture checks are bounded and do not claim role, stock or device acceptance',async()=>{
 for(const scope of ['initial','expanded']){
  const f=setup(scope),r=await probePublishedFixtures({expectedRevision:revision,receipt:f.receipt,fetchImpl:f.fetchImpl});
  assert.equal(r.publicFixtureDetailsVerified,true,JSON.stringify(r));
  assert.equal(f.calls.length,1+f.products.length+f.services.length);
  assert.equal(r.checks.length,f.products.length+f.services.length);
  for(const field of ['publicationApprovalVerified','photoBytesVerified','stockVerified','slotsVerified','authenticatedRoleVerified','protectedBrowserVerified','nativeBundleVerified','physicalDeviceVerified'])assert.equal(r[field],false);
  assert.doesNotMatch(JSON.stringify(r),/synthetic-private-reference|synthetic.png|00000000-0000/);
 }
});
test('incomplete, wrong project/revision, duplicate or malformed publication IDs fail before any request',async()=>{
 const f=setup(),variants=[{...f.receipt,projectRef:'production'}, {...f.receipt,revision:'b'.repeat(40)}, {...f.receipt,products:{bowl:id(1)}},
  {...f.receipt,products:{...f.receipt.products,bowl:f.receipt.services.vet}}, {...f.receipt,products:{...f.receipt.products,bowl:'synthetic-slug'}},{...f.receipt,credential:'must-not-be-read'}];
 for(const receipt of variants)await assert.rejects(()=>probePublishedFixtures({expectedRevision:revision,receipt,fetchImpl:()=>assert.fail()}));
});
test('metadata mismatch prevents all fixture requests and later revision mismatch stops the pass',async()=>{
 const a=setup('initial',({path,response})=>path==='/api/test-readiness'?response({apiVersion:1,environment:'isolated-test',state:'configured',revision},'b'.repeat(40)):null);
 const r=await probePublishedFixtures({expectedRevision:revision,receipt:a.receipt,fetchImpl:a.fetchImpl});
 assert.equal(r.metadataVerified,false);assert.equal(r.publicFixtureDetailsVerified,false);assert.equal(a.calls.length,1);
 const b=setup('initial',({key,body,response})=>key==='bowl'?response(body,'b'.repeat(40)):null);
 const x=await probePublishedFixtures({expectedRevision:revision,receipt:b.receipt,fetchImpl:b.fetchImpl});
 assert.equal(x.publicFixtureDetailsVerified,false);assert.equal(x.checks[0].reason,'response_revision_mismatch');assert.equal(b.calls.length,2);
});
test('unrelated product, wrong price, wrong image project, wrong variant and unrelated service cannot pass',async()=>{
 const f=setup('initial',({key,row,body,response})=>{
  if(key==='bowl'){row.id=id(800);return response(body);}
  if(key==='litter-tray'){row.variants[0].priceMinor++;return response(body);}
  if(key==='sponge-filter'){row.imageUrl='https://wrong.invalid/image?token=private';return response(body);}
  if(key==='calf-bucket'){row.priceMinor++;return response(body);}
  if(key==='vet'){row.id=id(900);return response(body);}
 });
 const r=await probePublishedFixtures({expectedRevision:revision,receipt:f.receipt,fetchImpl:f.fetchImpl});
 assert.equal(r.publicFixtureDetailsVerified,false);
 for(const reason of ['exact_product_not_found','product_variant_mismatch','product_photo_reference_mismatch','product_price_mismatch','exact_service_not_found'])assert.ok(r.checks.some(x=>x.reason===reason),JSON.stringify(r));
 assert.doesNotMatch(JSON.stringify(r),/wrong.invalid|private/);
});

function withSlotReceipt(scope='initial',mode='match',photoMode=null){
 const f=setup(scope,({key,row,body,response})=>{
  if(mode==='service-mismatch'&&key==='vet'){row.pricePaise++;return response(body);}
  if(photoMode&&manifest.products.some(p=>p.key===key)){
   const listingId=photoMode==='wrong-association'&&key==='bowl'?id(9998):row.id;
   row.imageUrl=TEST_SUPABASE_ORIGIN+'/storage/v1/object/sign/listing-images/'+id(900)+'/'+listingId+'/'+id(901)+'.png?token=synthetic-private-reference';
   if(photoMode==='wrong-origin'&&key==='bowl')row.imageUrl=row.imageUrl.replace(TEST_SUPABASE_ORIGIN,'https://wrong.invalid');
   return response(body);
  }
 });
 const approvedTestDate=new Date(Date.now()+330*60000).toISOString().slice(0,10);
 const slots=Object.fromEntries(f.services.map((s,i)=>[s.key,id(i+300)]));
 const receipt=scope==='initial-products'?{...f.receipt,version:4}:{...f.receipt,version:photoMode?3:2,approvedTestDate,slots};
 const fetchImpl=async(url,init)=>{
  const u=new URL(url);
  if(u.origin===TEST_SUPABASE_ORIGIN){
   f.calls.push('photo');
   assert.ok(photoMode);assert.equal(init.method,'GET');assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
   assert.equal(init.cache,'no-store');assert.equal(init.referrerPolicy,'no-referrer');assert.equal(init.headers.authorization,undefined);
   const listingId=u.pathname.split('/')[7];const spec=f.products.find(x=>receipt.products[x.key]===listingId);assert.ok(spec);
   let bytes=readFileSync(new URL('../supabase/test-project/fixtures/images/'+spec.photo.file,import.meta.url));
   if(spec.key==='bowl'&&photoMode==='redirect')return new Response(null,{status:302,headers:{location:'https://wrong.invalid/photo'}});
   if(spec.key==='bowl'&&photoMode==='wrong-digest'){bytes=Buffer.from(bytes);bytes[bytes.length-10]^=1;}
   if(spec.key==='bowl'&&photoMode==='short-body')bytes=bytes.subarray(0,-1);
   return new Response(bytes,{headers:{'content-type':spec.key==='bowl'&&photoMode==='wrong-mime'?'text/html':'image/png'}});
  }
  if(u.pathname!=='/api/services/slots')return f.fetchImpl(url,init);
  f.calls.push(u.pathname);
  assert.equal(u.origin,NATIVE_TEST_API_ORIGIN);assert.equal(init.method,'GET');
  assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.headers.authorization,undefined);
  const spec=f.services.find(s=>receipt.services[s.key]===u.searchParams.get('serviceListingId'));
  assert.ok(spec);assert.equal(u.searchParams.get('slotId'),receipt.slots[spec.key]);assert.equal(u.searchParams.size,2);
  const a=spec.availability,date=new Date(Date.parse(approvedTestDate+'T00:00:00Z')+a.dayOffsetFromApprovedTestDate*86400000).toISOString().slice(0,10);
  const start=Date.parse(date+'T'+a.localStart+':00+05:30')+(mode==='wrong-time'?60000:0);
  const row={id:receipt.slots[spec.key],service_listing_id:receipt.services[spec.key],starts_at:new Date(start).toISOString(),ends_at:new Date(start+a.durationMinutes*60000).toISOString()};
  const body={apiVersion:1,state:mode==='empty'?'empty':'available',serviceListingId:row.service_listing_id,slotId:row.id,slots:mode==='empty'?[]:[row],truncated:false};
  return Response.json(body,{headers:{[TEST_REVISION_HEADER]:mode==='revision-change'?'b'.repeat(40):revision}});
 };
 return{...f,receipt,fetchImpl};
}

test('slot receipts check exact future India times for both scopes without creating bookings',async()=>{
 for(const scope of ['initial','expanded']){
  const f=withSlotReceipt(scope),r=await probePublishedFixtures({expectedRevision:revision,receipt:f.receipt,fetchImpl:f.fetchImpl});
  assert.equal(r.publicFixtureDetailsVerified,true);assert.equal(r.publicSlotDetailsVerified,true,JSON.stringify(r));assert.equal(r.selectedScopeVerified,true);
  assert.equal(f.calls.length,1+f.products.length+f.services.length*2);
  assert.equal(r.slotsVerified,false);assert.equal(r.authenticatedRoleVerified,false);assert.equal(r.physicalDeviceVerified,false);
  assert.doesNotMatch(JSON.stringify(r),/00000000-0000|startsAt|endsAt/);
 }
});
test('slot receipt malformed date, missing or duplicate slot and past window fail before requests',async()=>{
 const f=withSlotReceipt(),receipts=[{...f.receipt,approvedTestDate:'2026-02-30'},{...f.receipt,approvedTestDate:'2000-01-01'},
  {...f.receipt,slots:{}},{...f.receipt,slots:{vet:f.receipt.services.vet}},{...f.receipt,slots:{vet:'invalid'}}];
 for(const receipt of receipts)await assert.rejects(()=>probePublishedFixtures({expectedRevision:revision,receipt,fetchImpl:()=>assert.fail()}));
});
test('wrong time, empty public slots, revision mismatch and unverified service never certify availability',async()=>{
 for(const [mode,reason] of [['wrong-time','slot_time_mismatch'],['empty','exact_slot_unavailable'],['revision-change','response_revision_mismatch'],['service-mismatch','service_details_unverified']]){
  const f=withSlotReceipt('initial',mode),r=await probePublishedFixtures({expectedRevision:revision,receipt:f.receipt,fetchImpl:f.fetchImpl});
  assert.equal(r.selectedScopeVerified,false);assert.equal(r.publicSlotDetailsVerified,false);assert.equal(r.slotChecks[0].reason,reason,JSON.stringify(r));
  if(mode==='service-mismatch')assert.ok(!f.calls.includes('/api/services/slots'));
 }
});

test('photo bytes match every pinned fictional PNG in one complete acceptance scope, without exposing signed URLs',async()=>{
 for(const scope of ['initial','expanded']){
  const f=withSlotReceipt(scope,'match','match'),r=await probePublishedFixtures({expectedRevision:revision,receipt:f.receipt,fetchImpl:f.fetchImpl});
  assert.equal(r.selectedScopeVerified,true,JSON.stringify(r));assert.equal(r.photoBytesVerified,true);assert.equal(r.photoRenderedVerified,false);
  assert.equal(r.photoChecks.length,f.products.length);assert.equal(f.calls.length,1+2*f.products.length+2*f.services.length);
  assert.doesNotMatch(JSON.stringify(r),/synthetic-private-reference|storage\/v1|00000000-0000/);
 }
});
test('photo reference mismatch, cross-project link, redirect, wrong bytes or MIME cannot pass or disclose link',async()=>{
 for(const [mode,reason] of [['wrong-association','photo_reference_not_exact_test_png'],['wrong-origin','product_details_unverified'],
  ['redirect','photo_redirect_or_wrong_origin'],['wrong-digest','photo_digest_mismatch'],['short-body','photo_byte_count_mismatch'],['wrong-mime','photo_unavailable']]){
  const f=withSlotReceipt('initial','match',mode),r=await probePublishedFixtures({expectedRevision:revision,receipt:f.receipt,fetchImpl:f.fetchImpl});
  assert.equal(r.photoBytesVerified,false);assert.equal(r.selectedScopeVerified,false);assert.equal(r.photoChecks[0].reason,reason,JSON.stringify(r));
  if(['wrong-association','wrong-origin'].includes(mode))assert.equal(f.calls.filter(x=>x==='photo').length,f.products.length-1);
  assert.doesNotMatch(JSON.stringify(r),/synthetic-private-reference|wrong.invalid|storage\/v1/);
 }
});

test('photo verifier bounds attempted reads and hangs without exposing transport errors',async()=>{
 const {verifyTestFixturePhoto}=await import('../scripts/test-fixture-photo.mjs');
 const expected=JSON.parse(readFileSync(new URL('../supabase/test-project/fixtures/images/manifest.json',import.meta.url),'utf8'))[0];
 const listingId=id(1),imageUrl=TEST_SUPABASE_ORIGIN+'/storage/v1/object/sign/listing-images/'+id(8)+'/'+listingId+'/'+id(9)+'.png?token=private';
 for(const [fetchImpl,code] of [
  [()=>new Response(new Uint8Array(expected.bytes+1),{headers:{'content-type':'image/png'}}),'photo_byte_count_mismatch'],
  [()=>new Response(new Uint8Array(expected.bytes),{headers:{'content-type':'image/png'}}),'photo_png_metadata_mismatch'],
  [()=>new Promise(()=>{}),'photo_timeout'],
  [()=>{throw Error('private transport detail');},'photo_connection_failed']
 ])await assert.rejects(()=>verifyTestFixturePhoto({imageUrl,listingId,expected,fetchImpl,deadlineMs:25}),error=>error.message===code&&error.code===code);
});

test('product-only receipt verifies all seven exact product details and photo bytes without requesting services or claiming slot/recovery acceptance',async()=>{
 const f=withSlotReceipt('initial-products','match','match');
 const r=await probePublishedFixtures({expectedRevision:revision,receipt:f.receipt,fetchImpl:f.fetchImpl});
 assert.equal(r.selectedScopeVerified,true,JSON.stringify(r));assert.equal(r.plannedProducts,7);assert.equal(r.plannedServices,0);
 assert.equal(r.serviceScopeIncluded,false);assert.equal(r.publicServiceDetailsVerified,false);assert.equal(r.publicSlotDetailsVerified,false);
 assert.equal(r.photoBytesVerified,true);assert.equal(r.recoveryVerified,false);assert.equal(r.publicationApprovalVerified,false);assert.equal(r.authenticatedRoleVerified,false);
 assert.equal(f.calls.length,15);assert.equal(f.calls.filter(path=>path==='photo').length,7);
 assert.ok(f.calls.every(path=>['photo','/api/catalog','/api/test-readiness'].includes(path)));
});
test('product-only scope requires explicit v4, exactly seven products, no provider/slot fields and matching photo bytes',async()=>{
 const f=withSlotReceipt('initial-products','match','wrong-digest');
 const r=await probePublishedFixtures({expectedRevision:revision,receipt:f.receipt,fetchImpl:f.fetchImpl});
 assert.equal(r.selectedScopeVerified,false);assert.equal(r.photoBytesVerified,false);assert.equal(r.publicSlotDetailsVerified,false);
 const missing={...f.receipt.products};delete missing.bowl;
 for(const receipt of [{...f.receipt,version:1},{...f.receipt,version:3,approvedTestDate:'2027-01-01',slots:{}},{...f.receipt,scope:'initial'},
  {...f.receipt,products:missing},{...f.receipt,services:{vet:id(999)}},{...f.receipt,slots:{}},{...f.receipt,approvedTestDate:'2027-01-01'}])
  await assert.rejects(()=>probePublishedFixtures({expectedRevision:revision,receipt,fetchImpl:()=>assert.fail('must reject before network')}));
});
