// Exact initial product fixtures, on a new disposable loopback PostgreSQL cluster.
// The Auth/Storage metadata and all passes are synthetic; NEVER execute against hosted Test.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {executePostgresSql} from './appointment-postgres-runner.mjs';
import {syntheticSupabaseSchema} from './synthetic-supabase-schema.mjs';
import {prepareTestFixtureDrafts} from '../scripts/prepare-test-fixture-drafts.mjs';
import {normalizeCatalogueSave} from '../src/lib/seller/catalogue-contract.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';

const db=new URL(process.env.VETIT_INITIAL_PRODUCTS_TEST_DATABASE_URL||'');
assert.ok(['postgres:','postgresql:'].includes(db.protocol)&&db.hostname==='127.0.0.1'&&db.port==='53679'&&db.username==='vetit_test'&&db.pathname==='/vetit_disposable_initial_products_ci'&&!db.password&&!db.search&&!db.hash,'Dedicated empty loopback database required');
const sql=source=>executePostgresSql(source,{connection:db.toString(),executable:process.env.VETIT_TEST_PSQL||'psql'});
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const hash=s=>createHash('sha256').update(s).digest('hex');
assert.equal(await sql("select current_database()||'|'||session_user||'|'||host(inet_server_addr())||'|'||inet_server_port();"),'vetit_disposable_initial_products_ci|vetit_test|127.0.0.1|53679');
assert.equal(await sql("select count(*) from information_schema.tables where table_schema in ('public','auth','storage','vetit_moderation');"),'0');
assert.equal(await sql("select count(*) from pg_roles where rolname in ('anon','authenticated','service_role');"),'3');
const base='supabase/test-project/releases/vetit-test-20261021-r1/';
const manifestSource=await read(base+'release-manifest.json');
assert.equal(hash(manifestSource),'1c23b6b330360e5374dc0ad958ba446bc84327181fb9290026481c741a0d8655');
const manifest=JSON.parse(manifestSource);
assert.equal(manifest.foundationPreserve.length,4);
assert.equal(manifest.entries.length,14);
assert.deepEqual(manifest.entries.map(x=>x.order),Array.from({length:14},(_,i)=>i+1));
const foundation=await Promise.all(manifest.foundationPreserve.map(async e=>{
 const s=await read(e.path);assert.equal(hash(s),e.sha256.toLowerCase(),e.path);return s;
}));
const frozen=await Promise.all(manifest.entries.map(async e=>{
 const s=await read(base+e.migrationPath);assert.equal(hash(s),e.payloadSha256.toLowerCase(),e.migrationPath);return s;
}));
const fixture=JSON.parse(await read('supabase/test-project/fixtures/marketplace-acceptance-20261228.json'));
const ownerSpec=fixture.ownerSlots.find(o=>o.key==='pilot-seller');
const specs=fixture.products.filter(p=>p.owner===ownerSpec.key);
assert.deepEqual(specs.map(p=>p.key),['bowl','litter-tray','sponge-filter','calf-bucket','willow-tunnel','dog-food','cat-food']);
const uid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=uid(1),reviewer=uid(2),limited=uid(3),unscoped=uid(4),customer=uid(5);
const q=v=>v===null?'null':"'"+String(v).replaceAll("'","''")+"'";
const uuidArray=ids=>'array['+ids.map(q).join(',')+']::uuid[]';
const actor=(who,source,review=false)=>sql(`set role authenticated;set request.jwt.claim.sub=${q(who)};set request.jwt.claims=${q(review?'{"app_metadata":{"vetit_reviewer":true}}':'{}')};${source}`);
const asOwner=source=>actor(owner,source);
const asReviewer=(source,who=reviewer)=>actor(who,source,true);
const anon=source=>sql('set role anon;'+source);
const worker=source=>sql('set role service_role;'+source);
const json=p=>p.then(JSON.parse);
const animals=[...new Set(specs.flatMap(p=>p.species))].map((slug,i)=>({id:uid(100+i),slug,active:true}));
const categories=specs.map((p,i)=>({id:uid(200+i),slug:p.category,kind:'product',status:'active',speciesIds:p.species.map(slug=>animals.find(a=>a.slug===slug).id)}));
assert.equal(new Set(categories.map(c=>c.slug)).size,7);
assert.equal(categories.reduce((sum,c)=>sum+c.speciesIds.length,0),8);
await sql(syntheticSupabaseSchema);
await sql(foundation[0]);
await sql(`insert into auth.users(id,raw_app_meta_data) values ${[owner,reviewer,limited,unscoped,customer].map(u=>`(${q(u)},${q([reviewer,limited,unscoped].includes(u)?'{"vetit_reviewer":true}':'{}')})`).join(',')};
insert into public.profiles(id) select id from auth.users on conflict do nothing;
insert into public.markets(country_code,currency_code,market_status) values('IN','INR','active') on conflict(country_code) do update set currency_code='INR',market_status='active';
insert into public.categories(id,name,slug,kind,moderation_status) values ${categories.map(c=>`(${q(c.id)},${q(fixture.taxonomy.find(t=>t.slug===c.slug).name)},${q(c.slug)},'product','active')`).join(',')};
insert into public.animal_species(id,display_name,slug) values ${animals.map(a=>`(${q(a.id)},${q(a.slug)},${q(a.slug)})`).join(',')};
insert into public.category_species values ${categories.flatMap(c=>c.speciesIds.map(a=>`(${q(c.id)},${q(a)})`)).join(',')};`);
for(const source of foundation.slice(1))await sql(source);
for(const source of frozen)await sql(source);
const pinnedSource=await read('supabase/test-project/releases/provider-pilot-baseline-20261230.json');
assert.equal(hash(pinnedSource),'e38d4701eaf0ca9eddc1693ac32c07285ed742b0bb3ae869a0572380adb4bb0a');
const baseline=JSON.parse(pinnedSource).rows;
const additions=[
 ['20261022091620','supabase/test-project/releases/vetit-onboarding-20261022-r2/supabase/migrations/20261022091620_vetit_onboarding_security.sql','f8beeecd7e02690d6178dedffe2c9319394df1ee6ed86a9ca55bd56a8179a8db',s=>s],
 ['20261022134631','supabase/test-project/releases/vetit-catalogue-20261022-r1/supabase/migrations/20261022134631_catalogue_revision_guard.sql','2a0aa8a92bbdb722ec3f5d17a82126faf33e5ad0543f6431355d6f6990b253ab',s=>s],
 ['20261205104248','supabase/migrations/20261024134913_public_catalogue_page.sql','dc2d8f598ee1fb5caac31eebf782f2182c964680c4cdbd8bbf46295ad59d0bd8',s=>s.replace(/^begin;$/m,'').replace(/^commit;\n?$/m,'')],
 ['20261205104431','supabase/migrations/20261024151034_catalogue_indexed_search_cursor.sql','a8586462388521b1c64eec5b1cefa592bf6cec65a82c370cb6ad3b68bccf93be',s=>s.replace(/^\s*(?:begin|commit);\s*$/gmi,'')],
 ['20261205105137','supabase/test-project/development/20261205104935_test_catalogue_anon_membership_policy_dependencies.sql','f66e1cf5fc9c4940b8e593537a1caf1ac6a210841c17362c536a529178030026',s=>s.replace(/^\s*(?:begin|commit);\s*$/gmi,'')],
];
for(const [version,path,rawHash,hostedForm] of additions){
 const source=await read(path);
 assert.equal(hash(source),rawHash,path);
 assert.equal(hash(hostedForm(source)),baseline.find(r=>r.version===version).payload_sha256,'Historical reader statement mismatch: '+version);
 await sql(source);
 console.log('INITIAL PRODUCTS PREREQUISITE '+version);
}

const created=await json(asOwner(`select public.onboard_seller_business_v2(${q(ownerSpec.name)},null,${q(ownerSpec.businessType)},null,null,null);`));
assert.equal(created.outcome,'created');
const business=created.businessId;
const repeat=await json(asOwner(`select public.onboard_seller_business_v2(${q(ownerSpec.name)},null,${q(ownerSpec.businessType)},null,null,null);`));
assert.equal(repeat.outcome,'reused');assert.equal(repeat.businessId,business);
assert.equal(await sql(`select verification_status from public.businesses where id=${q(business)};`),'pending');
const revision='a'.repeat(40); // synthetic offline snapshot marker, not a hosted build
const catalogue={businesses:[{id:business,name:ownerSpec.name}],animals:animals.map(a=>({id:a.id,label:a.slug})),categories:categories.map(c=>({id:c.id,label:c.slug,species:c.speciesIds})),products:[]};
const plan=prepareTestFixtureDrafts({version:1,environment:'isolated-test-only',projectRef:new URL(TEST_SUPABASE_ORIGIN).hostname.split('.')[0],revision,scope:'initial-products',taxonomy:{animals,categories},owners:{[ownerSpec.key]:{businessId:business,catalogue}}},revision);
assert.equal(plan.draftCandidates,7);assert.equal(plan.plannedServices,0);assert.equal(plan.blocked,0);assert.equal(plan.approvalGranted,false);
console.log('PASS exact owner onboarding and seven drafts use the existing product-only preparation contract');

// Represent the observed two ordinary categories with synthetic manual policies;
// their actual hosted values are NOT assumed or copied. Install only the six
// missing simulated policies, without modelling them as approved for hosted Test.
const observed=new Set(['feeding-accessories','livestock-care']);
const createPolicy=(kind,selector,selectorValue,label)=>sql(`insert into vetit_moderation.policies(version,subject_kind,market,${selector},classification,automatic_eligible) values(${q('initial-product-ci-'+label)},${q(kind)},'IN',${q(selectorValue)},'ordinary',false);`);
for(const c of categories.filter(c=>observed.has(c.slug)))await createPolicy('product','category_id',c.id,c.slug);
const existing=()=>sql("select coalesce(jsonb_agg(to_jsonb(p) order by id),'[]') from vetit_moderation.policies p where version in ('initial-product-ci-feeding-accessories','initial-product-ci-livestock-care');");
const before=await existing();
await createPolicy('seller','business_type',ownerSpec.businessType,'seller');
for(const c of categories.filter(c=>!observed.has(c.slug)))await createPolicy('product','category_id',c.id,c.slug);
assert.equal(await existing(),before);
assert.equal(await sql("select count(*) from vetit_moderation.policies where version like 'initial-product-ci-%' and not automatic_eligible;"),'8');
await sql(`insert into vetit_moderation.reviewers(profile_id,enabled) values (${q(reviewer)},true),(${q(limited)},true),(${q(unscoped)},true);
insert into vetit_moderation.reviewer_scopes(profile_id,business_id,can_read,can_review,can_publish,enabled,expires_at) values
(${q(reviewer)},${q(business)},true,true,true,true,now()+interval '1 day'),(${q(limited)},${q(business)},true,true,false,true,now()+interval '1 day');
insert into storage.buckets(id,name,public) values('listing-images','listing-images',false) on conflict(id) do nothing;`);
const status=(kind,id)=>json(asOwner(`select public.moderation_status(${q(kind)},${q(id)});`)).then(v=>v.case);
const decide=(c,action,who=reviewer)=>json(asReviewer(`select public.moderation_decide(${q(c.caseId)},${c.version},${q(action)},${q(randomUUID())});`,who));
const attest=async(c,codes)=>{for(const code of codes)await worker(`select public.moderation_attest(${q(c.caseId)},${q(c.revision)},${q(c.policyId)},${q(code)},'passed','synthetic_ci_only',clock_timestamp()+interval '1 hour',${q(randomUUID())});`);};
const page=(species=null)=>json(anon(`select public.read_public_catalogue_page(p_species_id=>${q(species)});`));
const readWindow=()=>json(anon('select public.read_public_catalogue_window();'));
assert.equal((await page()).products.length,0);
await asOwner(`select public.moderation_open('seller',${q(business)});`);
await attest(await status('seller',business),['content','legal']);
const incomplete=await decide(await status('seller',business),'screen');
assert.ok(incomplete.reasons.includes('APPLICATION_INCOMPLETE'));
await assert.rejects(decide(await status('seller',business),'approve'),/Mandatory screening has not passed/);
const oldCase=await status('seller',business);
// Same narrow compare-and-set predicates as the authenticated contact PATCH.
// No new SQL objects or role grants, no actual contact or notification.
const addContact=address=>`with changed as (update public.businesses set public_email=${q(address)},public_phone=null where id=${q(business)} and country_code='IN' and is_active and archived_at is null and verification_status='pending' and public_email is null and public_phone is null returning id) select count(*) from changed;`;
assert.equal(await actor(customer,addContact('forbidden@example.invalid')),'0');
assert.equal(await asOwner(addContact('initial-product-pilot@example.invalid')),'1');
assert.equal(await asOwner(addContact('stale-overwrite@example.invalid')),'0');
assert.equal(await sql(`select verification_status||'|'||public_email from public.businesses where id=${q(business)};`),'pending|initial-product-pilot@example.invalid');
await assert.rejects(decide(oldCase,'approve'),/Content changed; resubmit/);
await asOwner(`select public.moderation_open('seller',${q(business)});`);
assert.notEqual((await status('seller',business)).caseId,oldCase.caseId);
await attest(await status('seller',business),['content','legal']);
console.log('PASS authenticated missing-contact correction, foreign owner denial, stale retry refusal and old moderation evidence invalidation');
const sellerScreen=await decide(await status('seller',business),'screen');
assert.equal(sellerScreen.state,'screened');assert.deepEqual(sellerScreen.reasons,[],'Seller screening prerequisites');
await assert.rejects(decide(await status('seller',business),'approve',limited),/Business reviewer permission required/);
await assert.rejects(decide(await status('seller',business),'approve',unscoped),/Moderator access required|Business reviewer permission required/);
assert.equal((await decide(await status('seller',business),'approve')).state,'approved');
assert.equal(await sql(`select verification_status from public.businesses where id=${q(business)};`),'verified');
console.log('PASS simulated seller verification requires an independently scoped publisher');

const actual=new Map();
for(const entry of plan.entries){
 const spec=specs.find(s=>s.key===entry.key);
 const p=normalizeCatalogueSave(entry.command,catalogue.categories).product;
 const saved=await json(asOwner(`select public.save_seller_product_v2(null,${q(business)},${q(p.title)},${q(p.slug)},${q(p.description)},${q(p.categoryId)},${uuidArray(p.speciesIds)},${p.baseAmountMinor??'null'},${q(JSON.stringify(p.variants))}::jsonb,null);`));
 const listing=saved.listingId;
 const path=business+'/'+listing+'/'+randomUUID()+'.png';
 await asOwner(`insert into public.listing_images(listing_id,storage_object_path,alt_text) values(${q(listing)},${q(path)},${q(spec.photo.alt)});`);
 // Only the synthetic Storage metadata table, not a real uploaded object or image scan.
 const upload=who=>actor(who,`insert into storage.objects(bucket_id,name,owner) values('listing-images',${q(path)},${q(who)});`);
 if(actual.size===0)await assert.rejects(upload(customer),/row-level security/);
 await upload(owner);
 assert.equal(await anon(`select count(*) from storage.objects where name=${q(path)};`),'0');
 const latest=await asOwner(`select catalogue_revision::text from public.listings where id=${q(listing)};`);
 assert.notEqual(latest,saved.revision);
 await asOwner(`select public.submit_seller_product_v2(${q(business)},${q(listing)},${q(latest)});`);
 const c=await status('product',listing);
 assert.ok(c.caseId&&c.policyId);
 assert.ok(!(await page()).products.some(x=>x.id===listing));
 if(actual.size===0){
  await decide(c,'screen');
  await assert.rejects(decide(await status('product',listing),'approve'),/Mandatory screening has not passed/);
 }
 await attest(await status('product',listing),['content','images','legal']);
 const screened=await decide(await status('product',listing),'screen');
 assert.equal(screened.state,'screened');assert.deepEqual(screened.reasons,[],'Product screening prerequisites: '+entry.key);
 assert.ok(!(await page()).products.some(x=>x.id===listing));
 if(actual.size===0)await assert.rejects(decide(await status('product',listing),'approve',limited),/Business reviewer permission required/);
 assert.equal((await decide(await status('product',listing),'approve')).state,'approved');
 assert.equal(await anon(`select count(*) from storage.objects where name=${q(path)};`),'1');
 actual.set(listing,{spec,path});
 console.log('PASS isolated save, submit, independent manual review and publication: '+entry.key);
}
const checkRows=rows=>{
 assert.equal(rows.length,7);assert.equal(new Set(rows.map(r=>r.id)).size,7);
 for(const row of rows){
  const found=actual.get(row.id);assert.ok(found,'unexpected product');
  const {spec,path}=found;
  assert.equal(row.title,spec.title);assert.equal(row.categorySlug,spec.category);assert.equal(row.sellerName,ownerSpec.name);
  assert.equal(row.currencyCode,'INR');
  assert.equal(Number(row.priceMinor),(spec.basePriceRupees??Math.min(...spec.variants.map(v=>v.priceRupees)))*100);
  assert.equal(row.priceIsFrom,spec.variants.length>0);
  assert.deepEqual([...row.species].sort(),[...spec.species].sort());
  assert.equal(row.imagePath,path);assert.equal(row.imageAlt,spec.photo.alt);
 }
};
const full=await page();
assert.equal(full.pagination.total,7);checkRows(full.products);
checkRows((await readWindow()).products);
for(const animal of animals){
 const wanted=[...actual].filter(([,v])=>v.spec.species.includes(animal.slug)).map(([id])=>id).sort();
 const filtered=await page(animal.id);
 assert.deepEqual(filtered.products.map(p=>p.id).sort(),wanted);
}
assert.equal((await json(actor(customer,'select public.read_public_catalogue_page();'))).pagination.total,7);
console.log('PASS both anonymous catalogue readers, signed-in customer and all six animal filters; seven products with exact prices and photo metadata.');
console.log('SYNTHETIC ONLY: no hosted state, real image bytes, stock activation, policy approval, actual credentials, web/device acceptance or payment evidence.');
