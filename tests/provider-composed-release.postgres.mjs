// Compose exact reviewed source in a new empty loopback PostgreSQL database.
// The synthetic Auth and Storage schemas mimic roles/metadata, not hosted APIs.
// No real credentials, payments, actual notifications or hosted migration ledger.
// A synthetic local ledger and receipts exercise atomic releases, not authorization.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {executePostgresSql} from './appointment-postgres-runner.mjs';
import {syntheticSupabaseSchema} from './synthetic-supabase-schema.mjs';
import {stages,verifyProviderSources} from '../scripts/provider-pilot-readiness.mjs';
import {buildDisposableProviderStep,providerRehearsalFingerprintSql,rehearsalBaselineSql,rehearsalLedgerRow} from './provider-disposable-atomic.mjs';
import {loadActivationView,changeActivation} from '../src/lib/seller/provider-activation.server.js';
import {projectOwnerActivation,isActivationApprovalPermissionLimited} from '../src/lib/seller/provider-activation.js';
const db=new URL(process.env.VETIT_PROVIDER_COMPOSED_TEST_DATABASE_URL||'');
assert.ok(['postgres:','postgresql:'].includes(db.protocol)&&db.hostname==='127.0.0.1'&&db.username==='vetit_test'&&/^\/vetit_disposable_provider_composed_[a-z0-9_]+$/.test(db.pathname)&&!db.password&&!db.search&&!db.hash,'New empty loopback database required');
const sql=source=>executePostgresSql(source,{connection:db.toString(),executable:process.env.VETIT_TEST_PSQL||'psql'});
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const hash=s=>createHash('sha256').update(s).digest('hex');
const base='supabase/test-project/releases/vetit-test-20261021-r1/';
const manifestSource=await read(base+'release-manifest.json');
assert.equal(hash(manifestSource),'1c23b6b330360e5374dc0ad958ba446bc84327181fb9290026481c741a0d8655');
const manifest=JSON.parse(manifestSource);
assert.equal(manifest.foundationPreserve.length,4);
assert.equal(manifest.entries.length,14);
assert.deepEqual(manifest.entries.map(x=>x.order),Array.from({length:14},(_,i)=>i+1));
assert.ok(verifyProviderSources().every(s=>s.state==='exact_source_match'),'Provider source drift; review first');
const foundation=await Promise.all(manifest.foundationPreserve.map(async e=>{
 const s=await read(e.path);assert.equal(hash(s),e.sha256.toLowerCase(),e.path);return s;
}));
const frozen=await Promise.all(manifest.entries.map(async e=>{
 const s=await read(base+e.migrationPath);assert.equal(hash(s),e.payloadSha256.toLowerCase(),e.migrationPath);return s;
}));
const dependencies=stages.filter(s=>!['appointment-lifecycle','provider-setup-corrections'].includes(s.id));
assert.deepEqual(dependencies.map(s=>s.id),['provider-setup','provider-service-draft','provider-service-edit','provider-service-photos','provider-service-review','provider-activation','provider-availability']);
assert.equal(await sql("select count(*) from information_schema.tables where table_schema in ('public','auth','storage','vetit_moderation','vetit_appointments','vetit_provider_setup');"),'0');
assert.equal(await sql("select count(*) from pg_roles where rolname in ('anon','authenticated','service_role');"),'3');
const uid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const business=uid(101),otherBusiness=uid(102),cat=uid(103),dog=uid(104),sellerPolicy=uid(105),servicePolicy=uid(106);
const owner=uid(1),customer=uid(2),waiter=uid(3),reviewer=uid(4),reader=uid(5),outside=uid(6),unscoped=uid(7);
const actor=(who,source,review=false)=>sql(`set role authenticated;set request.jwt.claim.sub='${who}';set request.jwt.claims='${review?'{"app_metadata":{"vetit_reviewer":true}}':'{}'}';${source}`);
const asOwner=source=>actor(owner,source);
const asReviewer=(source,who=reviewer)=>actor(who,source,true);
const anon=source=>sql('set role anon;'+source);
const worker=source=>sql('set role service_role;'+source);
const json=p=>p.then(JSON.parse);
const q=v=>"'"+String(v).replaceAll("'","''")+"'";
const command=(who,data)=>json(actor(who,`select public.appointment_lifecycle_command(${q(JSON.stringify(data))}::jsonb);`));
const complete=(name)=>console.log('COMPOSED PASS: '+name);
await sql(syntheticSupabaseSchema);
await sql(foundation[0]);
// Seed only synthetic accounts and business ownership before the write guards.
// All later review, image, booking, and visibility transitions use public APIs.
await sql(`insert into auth.users(id,raw_app_meta_data) values
${[owner,customer,waiter,reviewer,reader,outside,unscoped].map(u=>`('${u}','${[reviewer,reader,outside,unscoped].includes(u)?'{"vetit_reviewer":true}':'{}'}')`).join(',')};
insert into public.profiles(id) select id from auth.users on conflict do nothing;
insert into public.businesses(id,display_name,business_type,public_email) values ('${business}','Synthetic clinic operations','company','provider@example.invalid'),('${otherBusiness}','Synthetic separate provider','company','other@example.invalid');
insert into public.business_memberships(business_id,profile_id,member_role,membership_status) values('${business}','${owner}','owner','active');
insert into public.markets(country_code,currency_code,market_status) values('IN','INR','active') on conflict(country_code) do update set currency_code='INR',market_status='active';
insert into public.categories(id,name,slug,kind) values('${cat}','Synthetic grooming','composed-grooming','service');
insert into public.animal_species(id,display_name,slug) values('${dog}','Synthetic dog','composed-dog');
insert into public.category_species values('${cat}','${dog}');`);
for(const s of foundation.slice(1))await sql(s);
for(let i=0;i<frozen.length;i++){await sql(frozen[i]);console.log('COMPOSED FOUNDATION STEP '+(i+1));}
// Compose the full local source counterpart of today's 23-row hosted ledger.
// Four historical foundation files and step 13 use their exact frozen local
// bytes; the three reader entries use the observed wrapper transformations
// only for comparing the independent hosted digests. Never claim that the
// synthetic schema or its local ledger equals the managed hosted database.
const pinnedSource=await read('supabase/test-project/releases/provider-pilot-baseline-20261230.json');
assert.equal(hash(pinnedSource),'e38d4701eaf0ca9eddc1693ac32c07285ed742b0bb3ae869a0572380adb4bb0a');
const baseline=JSON.parse(pinnedSource).rows;
const baselineName=version=>baseline.find(r=>r.version===version).name;
const additions=[
 ['20261022091620','supabase/test-project/releases/vetit-onboarding-20261022-r2/supabase/migrations/20261022091620_vetit_onboarding_security.sql','f8beeecd7e02690d6178dedffe2c9319394df1ee6ed86a9ca55bd56a8179a8db',s=>s],
 ['20261022134631','supabase/test-project/releases/vetit-catalogue-20261022-r1/supabase/migrations/20261022134631_catalogue_revision_guard.sql','2a0aa8a92bbdb722ec3f5d17a82126faf33e5ad0543f6431355d6f6990b253ab',s=>s],
 ['20261205104248','supabase/migrations/20261024134913_public_catalogue_page.sql','dc2d8f598ee1fb5caac31eebf782f2182c964680c4cdbd8bbf46295ad59d0bd8',s=>s.replace(/^begin;$/m,'').replace(/^commit;\n?$/m,'')],
 ['20261205104431','supabase/migrations/20261024151034_catalogue_indexed_search_cursor.sql','a8586462388521b1c64eec5b1cefa592bf6cec65a82c370cb6ad3b68bccf93be',s=>s.replace(/^\s*(?:begin|commit);\s*$/gmi,'')],
 ['20261205105137','supabase/test-project/development/20261205104935_test_catalogue_anon_membership_policy_dependencies.sql','f66e1cf5fc9c4940b8e593537a1caf1ac6a210841c17362c536a529178030026',s=>s.replace(/^\s*(?:begin|commit);\s*$/gmi,'')],
];
const additionalSources=[];
for(const [version,path,rawHash,hostedForm] of additions){
 const source=await read(path);
 assert.equal(hash(source),rawHash,path);
 assert.equal(hash(hostedForm(source)),baseline.find(r=>r.version===version).payload_sha256,'Historical reader statement mismatch: '+version);
 await sql(source);
 additionalSources.push({version,name:baselineName(version),source});
 console.log('COMPOSED LATER PREREQUISITE '+version);
}
const baselineEntries=[
 ...manifest.foundationPreserve.map((e,i)=>({version:e.version,name:e.name,source:foundation[i]})),
 ...manifest.entries.map((e,i)=>({version:e.version,name:baselineName(e.version),source:frozen[i]})),
 ...additionalSources,
];
assert.equal(baselineEntries.length,23);
assert.deepEqual(baselineEntries.map(r=>r.version).sort(),baseline.map(r=>r.version).sort());
assert.equal(await sql("select count(*) from pg_proc where oid in (to_regprocedure('public.onboard_seller_business_v2(text,text,text,text,text,text)'),to_regprocedure('public.submit_seller_product_v2(uuid,uuid,text)'),to_regprocedure('public.read_public_catalogue_page(text,uuid[],uuid,bigint,bigint,text,integer,integer,text)'),to_regprocedure('public.read_public_catalogue_window(text,uuid[],uuid,bigint,bigint,integer,timestamptz,uuid,text)'));"),'4');
await anon("select public.read_public_catalogue_page();");
await anon("select public.read_public_catalogue_window();");
complete('all 23 local lifecycle, onboarding, seller and reader sources applied; both anonymous catalogue readers execute');

await sql(rehearsalBaselineSql(baselineEntries));
const baseLedger=baselineEntries.map(e=>rehearsalLedgerRow(e.version,e.name,e.source));
const fingerprint=()=>sql("begin;set local search_path=pg_catalog,public;"+providerRehearsalFingerprintSql+";rollback;");
const ledgerCount=()=>sql('select count(*) from supabase_migrations.schema_migrations;');
const receiptCount=()=>sql('select count(*) from vetit_provider_rehearsal.steps;');
const proposal=await Promise.all(dependencies.map(s=>read(s.path)));
const step=async(index,injectFault=false)=>buildDisposableProviderStep({index,source:proposal[index],baseLedger,schemaBefore:await fingerprint(),injectFault});
assert.equal(await ledgerCount(),'23');assert.equal(await receiptCount(),'0');
await assert.rejects(sql(await step(1)),/Synthetic predecessor ledger drift or out-of-order step/);
await assert.rejects(anon('select * from vetit_provider_rehearsal.steps;'),/permission denied/);
complete('attempting an out-of-order stage and client receipt access are rejected before changes');
for(const [i,s] of dependencies.entries()){
 const before=await fingerprint();
 // Inject failure after actual DDL on setup and the policy-changing photo
 // stage: a prior committed prefix must survive and all new DDL roll back.
 if(i===0||i===3){
  await assert.rejects(sql(await step(i,true)),/Injected rehearsal failure after DDL/);
  assert.equal(await fingerprint(),before,'DDL must roll back');
  assert.equal(await ledgerCount(),String(23+i));
  assert.equal(await receiptCount(),String(i));
  assert.equal(await sql('select to_regprocedure('+q(s.rpcs[0].signature)+') is null;'),'t');
  complete('forced post-DDL rollback and preserved prefix at '+s.id);
 }
 // A stale schema fingerprint must not be accepted, even with correct ledger.
 if(i===1){
  const stale=buildDisposableProviderStep({index:i,source:proposal[i],baseLedger,schemaBefore:'0'.repeat(32)});
  await assert.rejects(sql(stale),/Synthetic schema changed after preflight/);
 }
 const command=await step(i);
 await sql(command);
 assert.equal(await ledgerCount(),String(24+i));
 assert.equal(await receiptCount(),String(i+1));
 assert.equal(await sql('select schema_hash from vetit_provider_rehearsal.steps where step='+String(i+1)+';'),await fingerprint());
 await assert.rejects(sql(command),/Synthetic predecessor ledger drift or out-of-order step/);
 assert.equal(await ledgerCount(),String(24+i));
 console.log('COMPOSED ATOMIC PROVIDER STAGE '+s.id);
}
complete('seven atomic provider stages, rollback, resume, exact synthetic ledger/receipt prefix and replay refusal');
await sql(`insert into vetit_moderation.reviewers(profile_id,enabled) values ('${reviewer}',true),('${reader}',true),('${outside}',true),('${unscoped}',true);
insert into vetit_moderation.reviewer_scopes(profile_id,business_id,can_read,can_review,can_publish,enabled,expires_at) values
('${reviewer}','${business}',true,true,true,true,now()+interval '1 day'),
('${reader}','${business}',true,true,false,true,now()+interval '1 day'),
('${outside}','${otherBusiness}',true,true,true,true,now()+interval '1 day');
insert into vetit_moderation.policies(id,version,subject_kind,market,business_type,classification) values('${sellerPolicy}','composed-seller-v1','seller','IN','company','ordinary');
insert into vetit_moderation.policies(id,version,subject_kind,market,category_id,classification) values('${servicePolicy}','composed-service-v1','service','IN','${cat}','ordinary');`);
const setup=await json(asOwner(`select public.create_provider_setup_v1('${business}','groomer','Synthetic grooming','Synthetic private address','Synthetic locality','Pune','Maharashtra','411001',18.52,73.85);`));
assert.equal(setup.outcome,'created');const location=setup.locationId;
assert.equal(await anon(`select count(*) from public.provider_locations where id='${location}';`),'0');
await assert.rejects(actor(customer,`select public.read_provider_activation_v1('${business}');`),/Active sole provider owner required/);
const status=(kind,id)=>json(asOwner(`select public.moderation_status('${kind}','${id}');`)).then(v=>v.case);
const moderate=(c,action,n,who=reviewer,reasons='array[]::text[]',correction='')=>json(asReviewer(`select public.moderation_decide('${c.caseId}',${c.version},'${action}','${uid(n)}',${reasons},'',${q(correction)});`,who));
const attestModeration=async(c,policy,codes,n)=>{for(const [i,code] of codes.entries())await worker(`select public.moderation_attest('${c.caseId}','${c.revision}','${policy}','${code}','passed','synthetic_ci',clock_timestamp()+interval '1 hour','${uid(n+i)}');`);};
await asOwner(`select public.moderation_open('seller','${business}');`);
await attestModeration(await status('seller',business),sellerPolicy,['content','legal'],110);
await moderate(await status('seller',business),'screen',112);
await assert.rejects(moderate(await status('seller',business),'approve',113,reader),/Business reviewer permission required/);
await assert.rejects(moderate(await status('seller',business),'approve',114,outside),/Moderator access required|Business reviewer permission required/);
await moderate(await status('seller',business),'approve',115);
assert.equal(await sql(`select verification_status from public.businesses where id='${business}';`),'verified');
complete('private provider setup and actual seller verification require scoped publication authority');

const draft=await json(asOwner(`select public.create_provider_service_draft_v1('${business}','Composed grooming service','Synthetic private draft','${cat}',array['${dog}'::uuid],31000,30,'${location}','at_provider');`));
const listing=draft.listingId;
const photos=()=>json(asOwner(`select public.read_provider_service_photos_v1('${business}','${listing}');`)).then(v=>v[0]);
const img=await json(asOwner(`select public.reserve_provider_service_photo_v1('${business}','${listing}','${(await photos()).revision}','${uid(120)}','png');`));
await sql("insert into storage.buckets(id,name,public) values('listing-images','listing-images',false) on conflict(id) do nothing;");
const upload=who=>actor(who,`insert into storage.objects(bucket_id,name,owner) values('listing-images','${img.path}','${who}');`);
await assert.rejects(upload(customer),/row-level security/);
await upload(owner);
await asOwner(`delete from storage.objects where name='${img.path}';`);
assert.equal(await sql(`select count(*) from storage.objects where name='${img.path}';`),'1');
assert.equal(await anon(`select count(*) from storage.objects where name='${img.path}';`),'0');
assert.equal((await photos()).images[0].uploaded,true);
const serviceView=()=>json(asOwner(`select public.read_provider_service_reviews_v1('${business}');`)).then(v=>v.find(r=>r.listingId===listing));
const submit=rev=>json(asOwner(`select public.change_provider_service_review_v1('${business}','${listing}','${rev}','submit_review');`));
const blocked=await serviceView();
assert.equal(blocked.canSubmit,false);assert.ok(blocked.blockers.includes('PROVIDER_ACTIVATION_REQUIRED'));
await assert.rejects(submit(blocked.revision),/requirements are incomplete/i);
complete('owner-only private photo reservation/upload, immutable bytes, and pre-activation publication gate');

const ownerView=()=>json(asOwner(`select public.read_provider_activation_v1('${business}');`));
const initial=await ownerView();assert.equal(initial.canRequest,true);
const request=(await json(asOwner(`select public.request_provider_activation_v1('${business}','${location}','${initial.revision}',true);`))).request;
const activationCase=(who=reviewer)=>json(asReviewer(`select public.read_provider_activation_case_v1('${request.requestId}');`,who));
const decideActivation=(snap,who=reviewer)=>json(asReviewer(`select public.decide_provider_activation_v1('${request.requestId}','${snap.decisionRevision}','approve','');`,who));
assert.equal((await activationCase()).canApprove,false);
await assert.rejects(decideActivation(await activationCase()),/Trusted provider checks have not passed/);
assert.equal((await json(asReviewer('select public.read_provider_activation_queue_v1();',outside))).items.length,0);
await assert.rejects(activationCase(outside),/Independent reviewer access required/);
await assert.rejects(activationCase(unscoped),/Current independent reviewer required/);
for(const check of ['credentials','location','profile'])await worker(`select public.attest_provider_activation_v1('${request.requestId}','${request.revision}','${check}','passed','synthetic_ci',clock_timestamp()+interval '1 hour');`);
const approvedCase=await activationCase();
assert.equal(approvedCase.canApprove,true);assert.equal((await activationCase(reader)).canApprove,false);
// Bridge the actual SQL responses through the shared web/native API server
// projection with only the verified reviewer claim, never global admin.
const scopedUser=who=>({id:who,app_metadata:{vetit_reviewer:true}});
let mutationCalls=0;
const scopedClient=who=>({rpc:async(name,args={})=>{
 if(name==='read_provider_activation_queue_v1')return{data:await json(asReviewer('select public.read_provider_activation_queue_v1();',who))};
 if(name==='read_provider_activation_case_v1'){
  assert.equal(args.p_request,request.requestId);
  return{data:await activationCase(who)};
 }
 mutationCalls++;throw Error('Unexpected mutation in scope-denial rehearsal');
}});
const limitedCase=await loadActivationView(scopedClient(reader),scopedUser(reader),{kind:'case',requestId:request.requestId});
assert.equal(limitedCase.canApprove,false);assert.equal(isActivationApprovalPermissionLimited(limitedCase),true);
assert.equal((await loadActivationView(scopedClient(reader),scopedUser(reader),{kind:'queue'})).items[0].canApprove,false);
assert.equal((await loadActivationView(scopedClient(reviewer),scopedUser(reviewer),{kind:'case',requestId:request.requestId})).canApprove,true);
assert.equal(projectOwnerActivation(await ownerView()).request.canApprove,true);
await assert.rejects(changeActivation(scopedClient(reader),scopedUser(reader),{action:'approve',requestId:request.requestId,expectedRevision:limitedCase.decisionRevision,reason:''}),e=>e.status===422);
assert.equal(mutationCalls,0);
complete('actual scoped database responses pass web/native API projection; review-only approval remains denied');
await assert.rejects(decideActivation(approvedCase,reader),/Business reviewer permission required/);
assert.equal((await decideActivation(approvedCase)).state,'approved');
assert.equal(await anon(`select count(*) from public.provider_locations where id='${location}';`),'1');
assert.equal((await ownerView()).credentialStatus,'verified');
complete('actual scoped provider activation, evidence, independent approval and public location release');

const service=await serviceView();
assert.equal(service.canSubmit,true);await assert.rejects(submit(blocked.revision),/Service review changed/);
assert.equal((await submit(service.revision)).review.status,'submitted');
assert.equal(await anon(`select count(*) from public.listings where id='${listing}';`),'0');
// Exercise the exact audited correction branch before resubmission.
let c=await status('service',listing);
await moderate(c,'corrections',125,reader,"array['DETAILS_REQUIRED']::text[]",'Clarify synthetic details');
const returned=await serviceView();assert.equal(returned.canResume,true);
const resumed=await json(asOwner(`select public.change_provider_service_review_v1('${business}','${listing}','${returned.revision}','resume_corrections');`));
assert.equal(resumed.review.status,'draft');assert.equal(resumed.review.caseCurrent,false);
const details=(await json(asOwner(`select public.read_provider_service_drafts_v1('${business}');`))).find(x=>x.listingId===listing);
await asOwner(`select public.edit_provider_service_draft_v1('${business}','${listing}','${details.revision}','Composed grooming service revised','Clarified synthetic service','${cat}',array['${dog}'::uuid],31000,30,'${location}','at_provider');`);
assert.equal((await submit((await serviceView()).revision)).review.status,'submitted');
c=await status('service',listing);assert.notEqual(c.caseId,returned.caseId);
await attestModeration(c,servicePolicy,['content','legal','images'],130);
await moderate(await status('service',listing),'screen',133);
await assert.rejects(moderate(await status('service',listing),'approve',134,reader),/Business reviewer permission required/);
await moderate(await status('service',listing),'approve',135);
assert.equal(await anon(`select count(*) from public.listings where id='${listing}';`),'1');
const quote=()=>json(anon(`select public.appointment_lifecycle_policy('${listing}');`));
assert.equal((await quote()).priceMinor,31000);
complete('real scoped service correction, revision-aware edit, evidence review and INR publication');

const day=n=>new Date(Date.now()+n*86400000+19800000).toISOString().slice(0,10);
const instant=(d,time)=>new Date(d+'T'+time+':00+05:30').toISOString();
const batch={action:'scheduleBatch',serviceListingId:listing,localDates:[day(3)],startLocalTime:'09:00',endLocalTime:'11:00',resourceKey:'room_1',expectedDurationMinutes:30};
await assert.rejects(command(customer,batch),/Provider management is not permitted/);
await assert.rejects(command(waiter,{action:'joinWaitlist',serviceListingId:listing,marketCode:'GB',startsAt:instant(day(3),'09:00'),endsAt:instant(day(3),'11:00')}),/India market required/);
const wait=await command(waiter,{action:'joinWaitlist',serviceListingId:listing,marketCode:'IN',startsAt:instant(day(3),'09:00'),endsAt:instant(day(3),'11:00')});
assert.ok(wait.entryId);
const scheduled=await command(owner,batch);
assert.equal(scheduled.count,4);assert.equal(scheduled.slots.filter(s=>s.status==='held').length,1);
await assert.rejects(command(owner,batch),/Resource is already scheduled/);
const offerId=await sql(`select id from vetit_appointments.offers where entry_id='${wait.entryId}' and status='offered';`);assert.ok(offerId);
const free=scheduled.slots.filter(s=>s.status==='available');
const booked=await command(customer,{action:'book',slotId:free[0].slotId,expectedPriceMinor:31000,expectedCurrencyCode:'INR'});
assert.ok(booked.bookingId);
await assert.rejects(command(waiter,{action:'book',slotId:free[0].slotId}),/unavailable|not available|no longer available|already booked/i);
assert.equal(await sql(`select count(*) from public.bookings where appointment_slot_id='${free[0].slotId}';`),'1');
const availability=()=>json(asOwner(`select public.appointment_provider_availability('${business}');`));
assert.equal((await availability()).services.find(s=>s.id===listing).canSchedule,true);
assert.equal(await anon(`select count(*) from public.appointment_slots where service_listing_id='${listing}';`),'2');
complete('actual appointment schedule, waiting-list offer, slot allocation, public visibility and duplicate prevention');
await sql(`update public.provider_profiles set published_status='suspended' where business_id='${business}';`);
assert.equal(await anon(`select count(*) from public.appointment_slots where service_listing_id='${listing}';`),'0');
await assert.rejects(quote(),/Service policy is unavailable/);
await assert.rejects(command(waiter,{action:'acceptOffer',offerId}),/Verified provider and published service required/);
await assert.rejects(command(customer,{action:'book',slotId:free[1].slotId}),/Verified provider and published service required/);
assert.equal((await availability()).services.find(s=>s.id===listing).canSchedule,false);
await command(waiter,{action:'declineOffer',offerId});
await command(customer,{action:'cancel',bookingId:booked.bookingId,expectedRevision:1});
assert.equal(await sql(`select status from public.bookings where id='${booked.bookingId}';`),'cancelled');
complete('suspension immediately disables new allocations while preserving customer cancellation and offer decline');
console.log('Full composed current provider release rehearsal passed (synthetic loopback, no hosted execution).');
