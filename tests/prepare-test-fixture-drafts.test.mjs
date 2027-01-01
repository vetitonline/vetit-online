import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prepareTestFixtureDrafts} from '../scripts/prepare-test-fixture-drafts.mjs';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {normalizeCatalogueSave} from '../src/lib/seller/catalogue-contract.js';
const fixture=JSON.parse(readFileSync(new URL('../supabase/test-project/fixtures/marketplace-acceptance-20261228.json',import.meta.url),'utf8'));
const revision='a'.repeat(40),id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
function snapshot(scope='initial',expandedApproved=true){
 const species=[...new Set(fixture.taxonomy.flatMap(c=>c.species))],animals=species.map((slug,i)=>({id:id(i+100),slug,active:true}));
 const categorySpecs=[...fixture.taxonomy,...fixture.proposedServiceCategories.map(c=>({...c,kind:'service',proposed:true}))];
 const categories=categorySpecs.map((c,i)=>({id:id(i+200),slug:c.slug,kind:c.kind,status:c.proposed&&!expandedApproved?'pending':'active',speciesIds:c.species.map(s=>animals.find(a=>a.slug===s).id)}));
 const included=fixture.ownerSlots.filter(o=>scope==='expanded'||o.phase==='initial'&&(scope!=='initial-products'||!o.provider)),owners={};
 for(const [i,o] of included.entries()){
  const businessId=id(i+1),locationId=id(i+60),animalOptions=animals.map(a=>({id:a.id,label:a.slug}));
  if(!o.provider)owners[o.key]={businessId,catalogue:{businesses:[{id:businessId,name:o.name}],animals:animalOptions,
   categories:categories.filter(c=>c.status==='active'&&['product','both'].includes(c.kind)).map(c=>({id:c.id,label:c.slug,species:c.speciesIds})),products:[]}};
  else owners[o.key]={businessId,locationId,provider:{state:'ready',business:{id:businessId,displayName:o.name,businessType:o.businessType,verificationStatus:'pending'},
   locations:[{id:locationId,label:[o.provider.city,o.provider.state,o.provider.pin].join(', ')}],
   animals:animalOptions,categories:categories.filter(c=>c.status==='active'&&['service','both'].includes(c.kind)).map(c=>({id:c.id,label:c.slug,speciesIds:c.speciesIds})),services:[]}};
 }
 return{version:1,environment:'isolated-test-only',projectRef:new URL(TEST_SUPABASE_ORIGIN).hostname.split('.')[0],revision,scope,taxonomy:{animals,categories},owners};
}

test('offline draft plan uses actual mapped scopes, seller rupees/provider paise and keeps photos, stock and publication separate',()=>{
 for(const scope of ['initial','expanded']){
  const s=snapshot(scope),r=prepareTestFixtureDrafts(s,revision);
  assert.equal(r.draftCandidates,scope==='initial'?8:20);assert.equal(r.blocked,0);assert.equal(r.approvalGranted,false);assert.equal(r.actualWritesPerformed,false);assert.equal(r.publicationVerified,false);
  for(const e of r.entries){
   assert.equal(e.state,'draft_candidate');assert.equal(e.requiresFreshRead,true);assert.equal(e.followUp.publicationApprovalRequired,true);
   if(e.kind==='product'){
    const spec=fixture.products.find(p=>p.key===e.key),workspace=s.owners[e.owner].catalogue;
    assert.equal(e.command.action,'save');assert.equal(e.command.listingId,null);assert.equal(e.command.businessId,s.owners[e.owner].businessId);
    const validated=normalizeCatalogueSave(e.command,workspace.categories).product;
    assert.equal(validated.baseAmountMinor,spec.basePriceRupees===null?null:spec.basePriceRupees*100);
    assert.deepEqual(validated.variants.map(v=>v.amount_minor),spec.variants.map(v=>v.priceRupees*100));
    assert.equal(e.followUp.photo.file,spec.photo.file);assert.equal(e.command.stockTargets,undefined);
    assert.deepEqual(e.followUp.stockTargets,spec.variants.map(v=>({sku:v.sku,quantity:v.stock})));
   }else{const spec=fixture.services.find(x=>x.key===e.key);
    assert.equal(e.details.amountMinor,spec.priceRupees*100);assert.equal(e.details.locationId,s.owners[e.owner].locationId);
    assert.equal(e.details.deliveryMode,spec.deliveryMode);assert.equal(e.details.slotId,undefined);
   }
  }
 }
});
test('unapproved categories, changed species links, ambiguous seller and wrong provider location block only applicable candidates',()=>{
 const s=snapshot('expanded',false);
 const r=prepareTestFixtureDrafts(s,revision);assert.equal(r.blocked,5);assert.ok(r.entries.filter(e=>e.state==='blocked').every(e=>e.kind==='service'&&e.reason==='category_not_active'&&!e.details));
 const t=snapshot();t.owners['pilot-seller'].catalogue.businesses.push({id:id(900),name:'Unrelated business'});
 t.owners['vet-provider'].provider.locations[0].label='Unrelated, Maharashtra, 411001';
 const x=prepareTestFixtureDrafts(t,revision);assert.equal(x.blocked,8);assert.ok(x.entries.every(e=>!e.command&&!e.details));
 const z=snapshot();z.taxonomy.categories.find(c=>c.slug==='feeding-accessories').speciesIds=[];
 assert.equal(prepareTestFixtureDrafts(z,revision).entries.find(e=>e.key==='bowl').reason,'species_not_approved');
});
test('existing exact draft is reused as evidence only; conflicting SKU/title and existing unverified service never generate duplicate create',()=>{
 const s=snapshot(),initial=prepareTestFixtureDrafts(s,revision);
 const bowl=initial.entries.find(e=>e.key==='bowl'),litter=initial.entries.find(e=>e.key==='litter-tray');
 const w=s.owners['pilot-seller'].catalogue;
 w.products.push({id:id(901),businessId:bowl.command.businessId,status:'draft',fields:bowl.command.fields});
 w.products.push({id:id(902),businessId:litter.command.businessId,status:'draft',fields:{...litter.command.fields,title:'Different title'}});
 const vet=initial.entries.find(e=>e.key==='vet');s.owners['vet-provider'].provider.services.push({id:id(903),title:vet.details.title,status:'published'});
 const plan=prepareTestFixtureDrafts(s,revision);
 const b=plan.entries.find(e=>e.key==='bowl'),l=plan.entries.find(e=>e.key==='litter-tray'),v=plan.entries.find(e=>e.key==='vet');
 assert.equal(b.state,'existing_matching_details');assert.equal(b.command,undefined);assert.equal(b.listingId,id(901));
 assert.equal(l.reason,'existing_product_conflict');assert.equal(l.command,undefined);
 assert.equal(v.reason,'existing_service_requires_review');assert.equal(v.details,undefined);
});
test('invalid test environment, wrong revision or duplicate business mappings are rejected before any plan is produced',()=>{
 const s=snapshot();
 for(const wrong of [{...s,projectRef:'production'},{...s,revision:'b'.repeat(40)},{...s,environment:'production'},
  {...s,owners:{...s.owners,'vet-provider':{...s.owners['vet-provider'],businessId:s.owners['pilot-seller'].businessId}}},
  {...s,owners:{'pilot-seller':s.owners['pilot-seller']}}])assert.throws(()=>prepareTestFixtureDrafts(wrong,revision));
});

test('product-only pilot plans the seven exact seller drafts without a provider identity, while never approving recovery or writes',()=>{
 const s=snapshot('initial-products');
 assert.deepEqual(Object.keys(s.owners),['pilot-seller']);
 const r=prepareTestFixtureDrafts(s,revision);
 assert.equal(r.plannedProducts,7);assert.equal(r.plannedServices,0);assert.equal(r.serviceScopeIncluded,false);
 assert.equal(r.draftCandidates,7);assert.equal(r.blocked,0);assert.equal(r.recoveryVerified,false);
 assert.equal(r.approvalGranted,false);assert.equal(r.actualWritesPerformed,false);
 assert.deepEqual(r.entries.map(e=>e.key),['bowl','litter-tray','sponge-filter','calf-bucket','willow-tunnel','dog-food','cat-food']);
 assert.ok(r.entries.every(e=>e.kind==='product'&&e.command.action==='save'&&e.requiresFreshRead));
 assert.throws(()=>prepareTestFixtureDrafts({...s,scope:'initial'},revision));
 assert.throws(()=>prepareTestFixtureDrafts({...s,owners:snapshot().owners},revision));
 s.taxonomy.categories.find(c=>c.slug==='feeding-accessories').speciesIds=[];
 const blocked=prepareTestFixtureDrafts(s,revision);
 assert.equal(blocked.entries.find(e=>e.key==='bowl').reason,'species_not_approved');
});
