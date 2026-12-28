// Offline fixture data only. No credentials, network, hosted changes or synthetic approval receipts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeSellerOnboardingDetails} from '../src/lib/seller/onboarding.js';
import {sellerProductInput} from '../src/lib/seller/validation.js';
import {normalizeProviderSetup} from '../src/lib/seller/provider-setup.js';
import {normalizeServiceDraft} from '../src/lib/seller/provider-services.js';
import {stockCountInput} from '../src/lib/seller/inventory-actions.js';
const fixture=JSON.parse(readFileSync(new URL('../supabase/test-project/fixtures/marketplace-acceptance-20261228.json',import.meta.url),'utf8'));
const uuid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const unique=(rows,key)=>assert.equal(new Set(rows.map(row=>row[key])).size,rows.length);
const taxonomy=new Map(fixture.taxonomy.map((row,i)=>[row.slug,{...row,id:uuid(100+i)}]));
const proposals=new Map(fixture.proposedServiceCategories.map((row,i)=>[row.slug,{...row,id:uuid(300+i),kind:'service'}]));
const species=[...new Set(fixture.taxonomy.flatMap(row=>row.species))];
const animalIds=new Map(species.map((slug,i)=>[slug,uuid(500+i)]));
const owners=new Map(fixture.ownerSlots.map((row,i)=>[row.key,{...row,id:uuid(10+i)}]));
const toIds=slugs=>slugs.map(s=>{assert.ok(animalIds.has(s),s);return animalIds.get(s);});
const stock=(q)=>{assert.ok(Number.isSafeInteger(q)&&q>=0);assert.equal(stockCountInput(String(q)),q);};
test('synthetic owner slots are valid separate pending business drafts, with no live contacts or credential claims',()=>{
 assert.equal(fixture.environment,'isolated-test-only');assert.equal(fixture.market,'IN');assert.equal(fixture.currency,'INR');
 for(const [flag,value] of Object.entries(fixture.restrictions))assert.equal(value,flag.startsWith('requires'));
 unique(fixture.ownerSlots,'key');unique(fixture.ownerSlots,'name');
 for(const owner of owners.values()){
  assert.match(owner.name,/^Vetit Test /);
  const details=normalizeSellerOnboardingDetails({display_name:owner.name,business_type:owner.businessType});
  assert.equal(details.display_name,owner.name);assert.equal(details.public_email,'');assert.equal(details.public_phone,'');assert.equal(details.website_url,'');
  if(owner.provider){
   const p=owner.provider,n=normalizeProviderSetup({businessId:owner.id,providerType:p.type,city:p.city,stateRegion:p.state,postalCode:p.pin,biography:'Synthetic Test provider, not a real service.'});
   assert.equal(n.addressLine1,'');assert.equal(n.latitude,null);assert.equal(n.longitude,null);
  }
 }
});
test('14 sample product drafts use actual observed Test taxonomy, unique SKU and image targets; cover all 24 animal categories',()=>{
 unique(fixture.products,'key');unique(fixture.products,'title');
 assert.equal(fixture.products.length,14);assert.equal(species.length,24);const covered=new Set(),skus=new Set(),images=new Set();
 const categories=new Map([...taxonomy.values()].filter(c=>c.kind==='product'||c.kind==='both').map(c=>[c.id,new Set(toIds(c.species))]));
 for(const row of fixture.products){
  const cat=taxonomy.get(row.category),owner=owners.get(row.owner);assert.ok(cat&&categories.has(cat.id)&&owner&&!owner.provider);
  assert.match(row.title,/^Test /);assert.ok(row.species.every(s=>cat.species.includes(s)));row.species.forEach(s=>covered.add(s));
  const f=new FormData();f.set('title',row.title);f.set('description',row.description);f.set('category_id',cat.id);
  for(const a of toIds(row.species))f.append('species_ids',a);
  if(row.basePriceRupees!==null)f.set('base_amount_minor',String(row.basePriceRupees));
  for(const v of row.variants){
   assert.ok(!skus.has(v.sku));skus.add(v.sku);stock(v.stock);
   f.append('variant_sku',v.sku);f.append('variant_name',v.optionName);f.append('variant_value',v.optionValue);f.append('variant_amount_minor',String(v.priceRupees));
  }
  const d=sellerProductInput(f,categories);assert.equal(d.title,row.title);
  assert.equal(d.baseAmountMinor,row.basePriceRupees===null?null:row.basePriceRupees*100);assert.equal(d.variants.length,row.variants.length);
  for(let i=0;i<d.variants.length;i++)assert.equal(d.variants[i].amount_minor,row.variants[i].priceRupees*100);
  assert.match(row.photo.file,/^[a-z0-9-]+\.png$/);assert.ok(!images.has(row.photo.file));images.add(row.photo.file);assert.match(row.photo.alt,/^Synthetic /);
 }
 assert.deepEqual([...covered].sort(),[...species].sort());
 assert.ok(fixture.products.some(p=>p.variants.some(v=>v.stock===0)));
 assert.ok(fixture.products.some(p=>p.basePriceRupees!==null));
 const first=fixture.products.filter(p=>p.owner==='pilot-seller');assert.ok(['dogs','cats','fish','cattle','rabbits'].every(species=>first.some(p=>p.species.includes(species))));
});
test('service proposals validate draft fields without claiming missing category approval or available bookings',()=>{
 unique(fixture.services,'key');unique(fixture.proposedServiceCategories,'slug');
 assert.equal(fixture.services.length,6);
 const blocked=[];
 for(const row of fixture.services){
  const owner=owners.get(row.owner);assert.ok(owner?.provider);const actual=taxonomy.get(row.category),candidate=proposals.get(row.category),cat=actual??candidate;
  assert.ok(cat&&cat.kind==='service'&&row.species.every(s=>cat.species.includes(s)));
  assert.ok(!(actual&&candidate));if(!actual)blocked.push(row.category);
  const d=normalizeServiceDraft({businessId:owner.id,title:row.title,description:row.description,categoryId:cat.id,speciesIds:toIds(row.species),amountMinor:row.priceRupees*100,durationMinutes:row.durationMinutes,locationId:uuid(999),deliveryMode:row.deliveryMode});
  assert.equal(d.amountMinor,row.priceRupees*100);
  assert.equal(row.availability.timezone,'Asia/Kolkata');assert.equal(row.availability.durationMinutes,d.durationMinutes);assert.equal(row.availability.capacity,1);
  assert.ok(row.availability.dayOffsetFromApprovedTestDate>0);
 }
 assert.deepEqual(blocked.sort(),[...proposals.keys()].sort());
 assert.equal(fixture.services.find(s=>s.owner==='vet-provider').category,'veterinary-care');
});
