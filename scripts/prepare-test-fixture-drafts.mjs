// Offline only: turn a reviewed Test read snapshot into draft-create payloads.
// This has no network client, credentials, direct SQL, approvals or writes to Test.
import {readFileSync,statSync,writeFileSync,realpathSync} from 'node:fs';
import {dirname,relative,resolve,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {selectTestFixtures,TEST_FIXTURE_SCOPES} from './test-fixture-scope.mjs';
import {cleanCheckoutRevision} from './test-build-revision.mjs';
import {isBuildRevision} from '../src/lib/api/test-runtime-status.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {normalizeCatalogueSave,canonicalCatalogueProduct} from '../src/lib/seller/catalogue-contract.js';
import {slugifySellerProduct,normalizeSellerSku} from '../src/lib/seller/validation.js';
import {normalizeServiceDraft,projectProviderServices,validateServiceSelection} from '../src/lib/seller/provider-services.js';

const fixture=JSON.parse(readFileSync(new URL('../supabase/test-project/fixtures/marketplace-acceptance-20261228.json',import.meta.url),'utf8'));
const ownerSpecs=new Map(fixture.ownerSlots.map(o=>[o.key,o]));
const root=fileURLToPath(new URL('../',import.meta.url));
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const slug=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,keys)=>obj(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=v=>typeof v==='string'&&uuid.test(v);
const fail=code=>{throw Object.assign(new Error(code),{code});};
const array=(v,max)=>Array.isArray(v)&&v.length<=max;
const ids=(v,max=400)=>array(v,max)&&v.every(id)&&new Set(v).size===v.length;
const distinct=(v,key)=>new Set(v.map(x=>x[key])).size===v.length;
const safeTitle=v=>typeof v==='string'&&v.length<=160;

function validateTaxonomy(v){
 if(!exact(v,['animals','categories'])||!array(v.animals,200)||!array(v.categories,500)
  ||v.animals.some(a=>!exact(a,['id','slug','active'])||!id(a.id)||typeof a.slug!=='string'||!slug.test(a.slug)||typeof a.active!=='boolean')
  ||v.categories.some(c=>!exact(c,['id','slug','kind','status','speciesIds'])||!id(c.id)||typeof c.slug!=='string'||!slug.test(c.slug)||!['product','service','both'].includes(c.kind)||typeof c.status!=='string'||!ids(c.speciesIds))
  ||!distinct(v.animals,'id')||!distinct(v.animals,'slug')||!distinct(v.categories,'id')||!distinct(v.categories,'slug'))fail('invalid_taxonomy_snapshot');
 return {animals:new Map(v.animals.map(a=>[a.slug,a])),categories:new Map(v.categories.map(c=>[c.slug,c]))};
}

function mapping(spec,kind,tax){
 const c=tax.categories.get(spec.category),animals=spec.species.map(s=>tax.animals.get(s));
 if(!c||c.status!=='active'||![kind,'both'].includes(c.kind))fail('category_not_active');
 if(animals.some(a=>!a?.active||!c.speciesIds.includes(a.id)))fail('species_not_approved');
 return{categoryId:c.id,speciesIds:animals.map(a=>a.id)};
}

function sellerWorkspace(entry,owner){
 if(!exact(entry,['businessId','catalogue'])||!id(entry.businessId))fail('seller_snapshot_invalid');
 const w=entry.catalogue;
 if(!obj(w)||!array(w.businesses,100)||!array(w.animals,200)||!array(w.categories,500)||!array(w.products,100)
  ||w.businesses.some(b=>!obj(b)||!id(b.id)||!safeTitle(b.name))||!distinct(w.businesses,'id')
  ||w.animals.some(a=>!obj(a)||!id(a.id))||!distinct(w.animals,'id')
  ||w.categories.some(c=>!obj(c)||!id(c.id)||!ids(c.species))||!distinct(w.categories,'id')
  ||w.products.some(p=>!obj(p)||!id(p.id)||!id(p.businessId)||!w.businesses.some(b=>b.id===p.businessId)||!obj(p.fields)
   ||!safeTitle(p.fields.title)||!array(p.fields.variant_sku,20)||p.fields.variant_sku.some(s=>typeof s!=='string'||s.length>80))
  ||!distinct(w.products,'id'))fail('seller_snapshot_invalid');
 // Synthetic fixture operators must be dedicated: never prepare a payload for
 // a multi-business or ambiguously named workspace.
 if(w.businesses.length!==1||w.businesses[0].id!==entry.businessId||w.businesses[0].name!==owner.name)fail('seller_identity_mismatch');
 return w;
}
function providerWorkspace(entry,owner){
 if(!exact(entry,['businessId','locationId','provider'])||!id(entry.businessId)||!id(entry.locationId))fail('provider_snapshot_invalid');
 const w=projectProviderServices(entry.provider);
 if(w.state!=='ready'||w.business.id!==entry.businessId||w.business.displayName!==owner.name||w.business.businessType!==owner.businessType||w.business.verificationStatus==='rejected')fail('provider_identity_mismatch');
 // Initial fictional setup is single-location. Reject mismatched geography
 // rather than guessing from a display label or selecting another location.
 const location=w.locations[0],parts=location?.label.split(',').map(s=>s.trim())??[];
 if(w.locations.length!==1||location.id!==entry.locationId||![owner.provider.city,owner.provider.state,owner.provider.pin].every(x=>parts.includes(x)))fail('provider_location_mismatch');
 return w;
}
function draftProduct(spec,entry,owner,tax){
 const w=sellerWorkspace(entry,owner),m=mapping(spec,'product',tax);
 const cat=w.categories.find(c=>c.id===m.categoryId);
 if(!cat||m.speciesIds.some(x=>!cat.species.includes(x)||!w.animals.some(a=>a.id===x)))fail('seller_taxonomy_mismatch');
 const fields={title:spec.title,description:spec.description,category_id:m.categoryId,base_amount_minor:spec.basePriceRupees===null?'':String(spec.basePriceRupees),
  species_ids:m.speciesIds,variant_sku:spec.variants.map(v=>v.sku),variant_name:spec.variants.map(v=>v.optionName),
  variant_value:spec.variants.map(v=>v.optionValue),variant_amount_minor:spec.variants.map(v=>String(v.priceRupees))};
 const command={action:'save',businessId:entry.businessId,listingId:null,fields};
 // The native seller API's shared normalizer does the rupees-to-paise conversion.
 normalizeCatalogueSave(command,w.categories);
 const wantedSlugs=new Set([slugifySellerProduct(spec.title)]),wantedSkus=new Set(spec.variants.map(v=>normalizeSellerSku(v.sku)));
 const found=w.products.filter(p=>p.businessId===entry.businessId&&(wantedSlugs.has(slugifySellerProduct(p.fields.title))||p.fields.variant_sku.some(s=>wantedSkus.has(normalizeSellerSku(s)))));
 if(found.length>1)fail('existing_product_conflict');
 const followUp={photo:{file:spec.photo.file,alt:spec.photo.alt},stockTargets:spec.variants.map(v=>({sku:v.sku,quantity:v.stock})),publicationApprovalRequired:true};
 if(found.length===1){
  const p=found[0];
  if(!['draft','rejected','submitted','published'].includes(p.status)||canonicalCatalogueProduct({businessId:entry.businessId,listingId:p.id,fields:p.fields},w.categories)!==canonicalCatalogueProduct(command,w.categories))fail('existing_product_conflict');
  return{state:'existing_matching_details',listingId:p.id,status:p.status,followUp,requiresFreshRead:true};
 }
 return{state:'draft_candidate',command,followUp,requiresFreshRead:true};
}
function draftService(spec,entry,owner,tax){
 const w=providerWorkspace(entry,owner),m=mapping(spec,'service',tax),cat=w.categories.find(c=>c.id===m.categoryId);
 if(!cat||m.speciesIds.some(x=>!cat.speciesIds.includes(x)||!w.animals.some(a=>a.id===x)))fail('provider_taxonomy_mismatch');
 const details=normalizeServiceDraft({businessId:entry.businessId,title:spec.title,description:spec.description,categoryId:m.categoryId,speciesIds:m.speciesIds,amountMinor:spec.priceRupees*100,
  durationMinutes:spec.durationMinutes,locationId:entry.locationId,deliveryMode:spec.deliveryMode});
 validateServiceSelection(details,w);
 const found=w.services.filter(s=>slugifySellerProduct(s.title)===slugifySellerProduct(spec.title));
 if(found.length>1)fail('existing_service_conflict');
 const followUp={availability:spec.availability,publicationApprovalRequired:true};
 if(found.length===1){
  const p=found[0];
  if(p.status==='draft'&&p.edit&&JSON.stringify(normalizeServiceDraft(p.edit.details))===JSON.stringify(details))return{state:'existing_matching_details',listingId:p.id,status:p.status,followUp,requiresFreshRead:true};
  // Submitted/published or unrelated draft: never infer availability from a
  // title or make a second draft when exact private details are unavailable.
  fail('existing_service_requires_review');
 }
 return{state:'draft_candidate',details,followUp,requiresFreshRead:true};
}

export function prepareTestFixtureDrafts(snapshot,expectedRevision){
 if(!exact(snapshot,['version','environment','projectRef','revision','scope','taxonomy','owners'])||snapshot.version!==1||snapshot.environment!=='isolated-test-only'
  ||snapshot.projectRef!==new URL(TEST_SUPABASE_ORIGIN).hostname.split('.')[0]||!isBuildRevision(expectedRevision)||snapshot.revision!==expectedRevision||!TEST_FIXTURE_SCOPES.includes(snapshot.scope))fail('invalid_test_snapshot');
 const {products,services,serviceScopeIncluded}=selectTestFixtures(fixture,snapshot.scope);
 const ownerKeys=[...new Set([...products,...services].map(x=>x.owner))];
 if(!exact(snapshot.owners,ownerKeys)||ownerKeys.some(k=>!obj(snapshot.owners[k])||!id(snapshot.owners[k].businessId))
  ||new Set(ownerKeys.map(k=>snapshot.owners[k].businessId)).size!==ownerKeys.length)fail('invalid_owner_snapshot');
 const taxonomy=validateTaxonomy(snapshot.taxonomy);
 const safe=new Set(['category_not_active','species_not_approved','seller_snapshot_invalid','seller_identity_mismatch','seller_taxonomy_mismatch','existing_product_conflict',
  'provider_snapshot_invalid','provider_identity_mismatch','provider_location_mismatch','provider_taxonomy_mismatch','existing_service_conflict','existing_service_requires_review']);
 const entries=[];
 for(const [kind,specs,prepare] of [['product',products,draftProduct],['service',services,draftService]])for(const spec of specs){
  try{entries.push({kind,key:spec.key,owner:spec.owner,...prepare(spec,snapshot.owners[spec.owner],ownerSpecs.get(spec.owner),taxonomy)});}
  catch(error){entries.push({kind,key:spec.key,owner:spec.owner,state:'blocked',reason:safe.has(error?.code)?error.code:'invalid_or_unavailable'});}
 }
 return{version:1,environment:'isolated-test-only',projectRef:snapshot.projectRef,revision:expectedRevision,scope:snapshot.scope,serviceScopeIncluded,plannedProducts:products.length,plannedServices:services.length,entries,
  draftCandidates:entries.filter(x=>x.state==='draft_candidate').length,existingDetails:entries.filter(x=>x.state==='existing_matching_details').length,
  blocked:entries.filter(x=>x.state==='blocked').length,approvalGranted:false,actualWritesPerformed:false,publicationVerified:false,recoveryVerified:false};
}

function outsideCheckout(path){
 const rootPath=realpathSync(root),r=relative(rootPath,path);
 return r.startsWith('..')&&(r==='..'||r.startsWith('..'+(process.platform==='win32'?'\\':'/')))||isAbsolute(r);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  if(process.argv.length!==4)fail('invalid_files');
  const source=realpathSync(process.argv[2]),target=resolve(process.argv[3]);
  const parent=realpathSync(dirname(target));
  if(!outsideCheckout(source)||!outsideCheckout(parent)||!statSync(source).isFile()||statSync(source).size>2*1024*1024)fail('invalid_files');
  const plan=prepareTestFixtureDrafts(JSON.parse(readFileSync(source,'utf8')),cleanCheckoutRevision());
  writeFileSync(target,JSON.stringify(plan,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify({scope:plan.scope,plannedProducts:plan.plannedProducts,plannedServices:plan.plannedServices,serviceScopeIncluded:plan.serviceScopeIncluded,recoveryVerified:false,draftCandidates:plan.draftCandidates,existingDetails:plan.existingDetails,blocked:plan.blocked,actualWritesPerformed:false,approvalGranted:false}));
  process.exitCode=plan.blocked?2:0;
 }catch{
  console.error('Offline fixture plan not created. Check the private snapshot, clean revision and new private output path; no contents disclosed.');
  process.exitCode=1;
 }
}
