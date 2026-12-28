// Real PostgreSQL acceptance. Only a fresh loopback disposable database;
// never a hosted Supabase project. CI creates a second database in its scratch cluster.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {executePostgresSql} from './appointment-postgres-runner.mjs';
const enabled=process.env.VETIT_PROVIDER_SETUP_DB_TESTS==='1';
const uid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const bid=n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0');
let connection;
const sql=source=>executePostgresSql(source,{connection,executable:process.env.VETIT_TEST_PSQL||'psql'});
const as=(actor,source)=>sql(`set role authenticated; set request.jwt.claim.sub='${actor}'; ${source}`);
const args=(business,city='Pune',lat='18.52',lon='73.85')=>`'${business}','groomer','Synthetic grooming','Private street','Area','${city}','Maharashtra','411001',${lat},${lon}`;
const call=(actor,business,...rest)=>as(actor,`select public.create_provider_setup_v1(${args(business,...rest)});`).then(JSON.parse);
test('provider setup uses real atomic private profile/location creation on composed marketplace PostgreSQL',{skip:!enabled},async t=>{
 const u=new URL(process.env.VETIT_PROVIDER_SETUP_TEST_DATABASE_URL||'');
 assert.ok(['postgres:','postgresql:'].includes(u.protocol)&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&/^\/vetit_disposable_provider_[a-z0-9_]+$/.test(u.pathname)&&!u.password&&!u.search&&!u.hash,'Dedicated empty loopback provider database required');
 connection=u.toString();
 assert.equal(await sql("select count(*) from information_schema.tables where table_schema in ('public','auth','storage','vetit_moderation','vetit_provider_setup');"),'0');
 assert.equal(await sql("select count(*) from pg_roles where rolname in ('anon','authenticated','service_role');"),'3');
 await sql(`create schema auth; create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}',phone text);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
 grant usage on schema auth to anon,authenticated,service_role; grant execute on function auth.uid(),auth.jwt() to anon,authenticated,service_role;
 create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,owner uuid);
 alter table storage.objects enable row level security;
 create function storage.foldername(text) returns text[] language sql immutable as $$ select (string_to_array($1,'/'))[1:array_length(string_to_array($1,'/'),1)-1] $$;
 grant usage on schema storage to anon,authenticated,service_role; grant select,insert,update,delete on storage.objects to authenticated; grant select on storage.objects to anon;`);
 const apply=async path=>sql(await readFile(new URL('../supabase/'+path,import.meta.url),'utf8'));
 await apply('test-project/20261009000000_vetit_marketplace_baseline.sql');
 // Set up synthetic legacy ownership and status before installing write guards.
 await sql(`insert into auth.users(id) values ${Array.from({length:9},(_,i)=>"('"+uid(i+1)+"')").join(',')};
 insert into public.businesses(id,display_name,business_type,verification_status,public_email) values ${Array.from({length:9},(_,i)=>"('"+bid(i+1)+"','Synthetic business "+(i+1)+"','company','"+(i===2?'verified':'pending')+"','synthetic-"+(i+1)+"@example.invalid')").join(',')};
 insert into public.business_memberships(business_id,profile_id,member_role,membership_status) values ${Array.from({length:8},(_,i)=>"('"+bid(i+1)+"','"+uid(i+1)+"','owner','"+(i===6?'suspended':'active')+"')").join(',')}, ('${bid(9)}','${uid(8)}','owner','active');
 insert into public.provider_locations(business_id,city,country_code,is_public) values ('${bid(4)}','Legacy area','IN',false);`);
 for(const path of ['migrations/20261008092024_vetit_seller_backend_foundation.sql','migrations/20261008210707_vetit_seller_security_hardening.sql','test-project/20261009010000_business_private_fields.sql','test-project/development/20261205104935_test_catalogue_anon_membership_policy_dependencies.sql','test-project/20261009100000_vetit_buyer_cart_inventory_fulfilment.sql','test-project/20261009110000_vetit_service_booking_transaction.sql','test-project/appointment-lifecycle.proposal.sql','test-project/migrations/20261019102037_vetit_durable_moderation.sql','test-project/development/provider-setup-v1.proposal.sql'])await apply(path);
 await t.test('two simultaneous exact submissions create one private profile and one location',async()=>{
  const [a,b]=await Promise.all([call(uid(1),bid(1)),call(uid(1),bid(1))]);
  assert.deepEqual([a.outcome,b.outcome].sort(),['created','reused']);assert.equal(a.locationId,b.locationId);
  assert.equal(await sql(`select count(*) from public.provider_profiles where business_id='${bid(1)}' and published_status='draft' and credential_verification_status='pending';`),'1');
  assert.equal(await sql(`select count(*) from public.provider_locations where business_id='${bid(1)}' and not is_public and is_active and country_code='IN' and timezone='Asia/Kolkata' and city='Pune' and latitude=18.52 and longitude=73.85;`),'1');
  await assert.rejects(call(uid(1),bid(1),'Mumbai'),/Existing provider details require review/);
  assert.equal(await sql(`select city from public.provider_locations where business_id='${bid(1)}';`),'Pune');
 });
 await t.test('anonymous, unrelated, suspended, ambiguous and already verified actors cannot create',async()=>{
  await assert.rejects(sql(`set role anon; select public.create_provider_setup_v1(${args(bid(2))});`),/permission denied/i);
  await assert.rejects(call(uid(9),bid(2)),/ownership required/i);
  await assert.rejects(call(uid(3),bid(3)),/review of this business/i);
  await assert.rejects(call(uid(7),bid(7)),/ownership required/i);
  await assert.rejects(call(uid(8),bid(8)),/ownership required/i);
  await assert.rejects(call(uid(4),bid(4)),/Existing locations require review/i);
  await assert.rejects(call(uid(2),bid(2),'Pune','null','73.85'),/invalid provider setup details/i);
  assert.equal(await sql('select count(*) from public.provider_profiles;'),'1');
 });
 await t.test('an in-flight moderation case blocks new setup but returned corrections allow private setup',async()=>{
  await as(uid(5),`select public.moderation_open('seller','${bid(5)}');`);
  await assert.rejects(call(uid(5),bid(5)),/Complete provider setup before verification/i);
  await as(uid(6),`select public.moderation_open('seller','${bid(6)}');`);
  await sql(`update vetit_moderation.cases set state='corrections' where subject_id='${bid(6)}';`);
  assert.equal((await call(uid(6),bid(6))).outcome,'created');
  assert.equal((await call(uid(6),bid(6))).outcome,'reused');
 });
 await t.test('RLS protects drafts; no direct role privilege or publication is introduced',async()=>{
  assert.equal(await as(uid(1),`select count(*) from public.provider_profiles where business_id='${bid(1)}';`),'1');
  assert.equal(await as(uid(2),`select count(*) from public.provider_profiles where business_id='${bid(1)}';`),'0');
  assert.equal(await as(uid(2),`select count(*) from public.provider_locations where business_id='${bid(1)}';`),'0');
  assert.equal(await sql('set role anon; select count(*) from public.provider_profiles;'),'0');
  assert.equal(await sql('set role anon; select count(*) from public.provider_locations;'),'0');
  await assert.rejects(as(uid(1),`update public.provider_profiles set published_status='published' where business_id='${bid(1)}';`),/permission denied/i);
  await assert.rejects(as(uid(1),`update public.provider_locations set is_public=true where business_id='${bid(1)}';`),/permission denied/i);
  assert.equal(await sql("select count(*) from public.provider_profiles where published_status<>'draft' or credential_verification_status<>'pending';"),'0');
  assert.equal(await sql('select count(*) from public.provider_locations where is_public;'),'0');
 });
 await apply('test-project/development/provider-service-draft-v1.proposal.sql');
 await t.test('real service draft is atomic, priced in INR, appointment-only and idempotent',async()=>{
  const cat=uid(101),dog=uid(102),catSpecies=uid(103);
  await sql(`insert into public.markets(country_code,currency_code,market_status) values ('IN','INR','active') on conflict(country_code) do update set currency_code='INR',market_status='active';
    insert into public.categories(id,name,slug,kind) values ('${cat}','Synthetic grooming','test-grooming','service');
    insert into public.animal_species(id,display_name,slug) values ('${dog}','Synthetic dog','test-dog'),('${catSpecies}','Synthetic cat','test-cat');
    insert into public.category_species(category_id,species_id) values ('${cat}','${dog}');`);
  const location=await sql(`select id from public.provider_locations where business_id='${bid(1)}';`);
  const otherLocation=await sql(`select id from public.provider_locations where business_id='${bid(6)}';`);
  const params=(business=bid(1),price=125050,loc=location,species=dog,title='Synthetic grooming session')=>`'${business}','${title}','Private grooming draft','${cat}',array['${species}'::uuid],${price},30,'${loc}','at_provider'`;
  const create=(actor,...args)=>as(actor,`select public.create_provider_service_draft_v1(${params(...args)});`).then(JSON.parse);
  // Start a read-committed retry before either creation transaction. Its
  // transaction timestamp is provably older than the committed active price.
  // Reusing the draft must evaluate that price after acquiring the owner lock.
  const {Client}=await import('pg');
  const older=new Client({connectionString:connection,password:process.env.PGPASSWORD});
  await older.connect();
  let a,b;
  try {
   await older.query('begin');
   await older.query('select now()');
   [a,b]=await Promise.all([create(uid(1)),create(uid(1))]);
   const age=await older.query('select valid_from>now() as newer from public.listing_prices where listing_id=$1 and status=$2',[a.listingId,'active']);
   assert.equal(age.rows[0]?.newer,true);
   await older.query('set role authenticated');
   await older.query("select set_config('request.jwt.claim.sub',$1,true)",[uid(1)]);
   const retry=await older.query("select public.create_provider_service_draft_v1("+params()+") as receipt");
   assert.equal(retry.rows[0].receipt.outcome,'reused');assert.equal(retry.rows[0].receipt.listingId,a.listingId);
   await older.query('commit');
  } finally {await older.end();}
  assert.deepEqual([a.outcome,b.outcome].sort(),['created','reused']);assert.equal(a.listingId,b.listingId);
  assert.equal(a.amountMinor,125050);assert.equal(a.durationMinutes,30);assert.equal(a.status,'draft');assert.equal(a.appointmentRequired,true);
  const listing=a.listingId;
  assert.equal(await sql(`select count(*) from public.listings where id='${listing}' and moderation_status='draft' and kind='service';`),'1');
  assert.equal(await sql(`select count(*) from public.listing_prices where listing_id='${listing}' and amount_minor=125050 and currency_code='INR' and status='active';`),'1');
  assert.equal(await sql(`select count(*) from public.service_offerings where listing_id='${listing}' and appointment_required and duration_minutes=30 and provider_location_id='${location}';`),'1');
  assert.equal(await sql(`select count(*) from public.listing_markets where listing_id='${listing}' and compliance_status='pending';`),'1');
  assert.equal(await as(uid(1),`select count(*) from public.listings where id='${listing}';`),'1');
  assert.equal(await as(uid(2),`select count(*) from public.listings where id='${listing}';`),'0');
  assert.equal(await sql(`set role anon; select count(*) from public.listings where id='${listing}';`),'0');
  await assert.rejects(create(uid(1),bid(1),125051),/Existing service details require review/);
  await assert.rejects(create(uid(1),bid(1),125050,otherLocation),/Owned active service location required/);
  await assert.rejects(create(uid(1),bid(1),125050,location,catSpecies),/Invalid service taxonomy/);
  await assert.rejects(create(uid(2),bid(1)),/Active sole owner required/);
  await assert.rejects(create(uid(2),bid(2)),/Eligible India provider required/);
  await assert.rejects(sql(`set role anon; select public.create_provider_service_draft_v1(${params()});`),/permission denied/i);
  assert.equal(await sql(`select count(*) from public.listings where kind='service';`),'1');
  assert.equal(await sql(`select count(*) from public.listing_prices where listing_id='${listing}';`),'1');
 });

 await apply('test-project/development/provider-service-edit-v1.proposal.sql');
 await t.test('real draft edit preserves listing identity, price history and rejects concurrent stale and unauthorized writes',async()=>{
  const cat=uid(101),dog=uid(102),catSpecies=uid(103);
  const location=await sql(`select id from public.provider_locations where business_id='${bid(1)}';`);
  const otherLocation=await sql(`select id from public.provider_locations where business_id='${bid(6)}';`);
  const read=actor=>as(actor,`select public.read_provider_service_drafts_v1('${bid(1)}');`).then(JSON.parse);
  const [before]=await read(uid(1));const listing=before.listingId;
  assert.match(before.revision,/^[a-f0-9]{64}$/);assert.equal(before.details.amountMinor,125050);
  const params=(revision,price,title='Synthetic grooming updated',loc=location,species=dog)=>`'${bid(1)}','${listing}','${revision}','${title}','Private grooming draft','${cat}',array['${species}'::uuid],${price},45,'${loc}','at_provider'`;
  const edit=(actor,...args)=>as(actor,`select public.edit_provider_service_draft_v1(${params(...args)});`).then(JSON.parse);
  await assert.rejects(read(uid(2)),/Eligible sole provider owner required/);
  await assert.rejects(edit(uid(2),before.revision,140050),/Eligible sole provider owner required/);
  await assert.rejects(edit(uid(1),before.revision,140050,'Synthetic grooming updated',otherLocation),/Owned active service location required/);
  await assert.rejects(edit(uid(1),before.revision,140050,'Synthetic grooming updated',location,catSpecies),/Invalid service taxonomy/);
  const results=await Promise.allSettled([edit(uid(1),before.revision,140050),edit(uid(1),before.revision,150050)]);
  const ok=results.find(x=>x.status==='fulfilled')?.value,failed=results.find(x=>x.status==='rejected');
  assert.ok(ok&&failed);assert.match(failed.reason.message,/Service draft changed; refresh/);assert.equal(ok.outcome,'updated');assert.equal(ok.listingId,listing);assert.notEqual(ok.revision,before.revision);
  assert.equal(ok.details.durationMinutes,45);assert.ok([140050,150050].includes(ok.details.amountMinor));
  assert.deepEqual((await read(uid(1)))[0],{listingId:listing,revision:ok.revision,details:ok.details});
  assert.equal((await edit(uid(1),ok.revision,ok.details.amountMinor)).outcome,'unchanged');
  assert.equal(await sql(`select count(*) from public.listings where id='${listing}' and moderation_status='draft';`),'1');
  assert.equal(await sql(`select count(*) from public.listing_prices where listing_id='${listing}' and status='active' and amount_minor=${ok.details.amountMinor};`),'1');
  assert.equal(await sql(`select count(*) from public.listing_prices where listing_id='${listing}' and status='inactive' and amount_minor=125050;`),'1');
  assert.equal(await sql(`select count(*) from public.listing_prices where listing_id='${listing}';`),'2');
  await assert.rejects(sql(`set role anon; select public.read_provider_service_drafts_v1('${bid(1)}');`),/permission denied/i);
  await assert.rejects(as(uid(1),`select public.save_seller_service('${listing}','${bid(1)}','Bypass','bypass','', '${cat}',array['${dog}'::uuid],1,30,'${location}','at_provider');`),/permission denied/i);
  // The earlier versioned creation wrapper remains callable, despite removal
  // of direct access to the legacy service-save implementation.
  const created=JSON.parse(await as(uid(1),`select public.create_provider_service_draft_v1('${bid(1)}','Additional draft','Private','${cat}',array['${dog}'::uuid],20000,30,'${location}','at_provider');`));
  assert.equal(created.outcome,'created');assert.notEqual(created.listingId,listing);
  await sql(`insert into public.service_availability_rules(service_listing_id,weekday,start_local_time,end_local_time) values ('${listing}',1,'09:00','10:00');`);
  assert.ok(!(await read(uid(1))).some(d=>d.listingId===listing));
  await assert.rejects(edit(uid(1),ok.revision,160000),/Service draft changed; refresh/);
 });

 await apply('test-project/development/provider-service-photos-v1.proposal.sql');
 await t.test('real service photo reservations, retry, storage access and five-slot cap remain private',async()=>{
  const listing=await sql("select id from public.listings where title='Additional draft';");
  const read=(actor=uid(1))=>as(actor,`select public.read_provider_service_photos_v1('${bid(1)}','${listing}');`).then(JSON.parse).then(x=>x[0]);
  const reserve=(rev,object=uid(201),ext='png',actor=uid(1))=>as(actor,`select public.reserve_provider_service_photo_v1('${bid(1)}','${listing}','${rev}','${object}','${ext}');`).then(JSON.parse);
  const before=await read();assert.match(before.revision,/^[a-f0-9]{64}$/);assert.deepEqual(before.images,[]);
  await assert.rejects(read(uid(2)),/Eligible sole provider owner required/);
  await assert.rejects(reserve(before.revision,uid(201),'png',uid(2)),/Eligible sole provider owner required/);
  await assert.rejects(sql(`set role anon; select public.read_provider_service_photos_v1('${bid(1)}','${listing}');`),/permission denied/i);
  await assert.rejects(as(uid(1),`select public.reserve_seller_service_image('${listing}','${uid(201)}','png');`),/permission denied/i);
  const first=await reserve(before.revision),path=`${bid(1)}/${listing}/${uid(201)}.png`;
  assert.equal(first.path,path);assert.equal(first.listingId,listing);
  const pending=await read();assert.notEqual(pending.revision,before.revision);
  assert.deepEqual(pending.images,[{id:first.imageId,path,uploaded:false,visibility:'visible'}]);
  await assert.rejects(reserve(before.revision),/Service photos changed; refresh/);
  assert.deepEqual(await reserve(pending.revision),first);
  await assert.rejects(reserve(pending.revision,uid(201),'webp'),/Photo reservation format changed; refresh/);
  await sql("insert into storage.buckets(id,name,public) values('listing-images','listing-images',false) on conflict(id) do nothing;");
  const insert=(actor,objectPath)=>as(actor,`insert into storage.objects(bucket_id,name,owner) values ('listing-images','${objectPath}','${actor}');`);
  await assert.rejects(insert(uid(2),path),/row-level security/i);
  await assert.rejects(insert(uid(1),`${bid(1)}/${listing}/${uid(299)}.png`),/row-level security/i);
  assert.equal(await as(uid(1),`select public.can_upload_provider_service_photo_v1('${path}');`),'t');
  assert.equal(await as(uid(2),`select public.can_upload_provider_service_photo_v1('${path}');`),'f');
  assert.equal(await as(uid(1),`select public.can_upload_provider_service_photo_v1('${bid(1)}/${listing}/${uid(299)}.png');`),'f');
  await assert.rejects(sql(`set role anon; select public.can_upload_provider_service_photo_v1('${path}');`),/permission denied/i);
  await insert(uid(1),path);
  const saved=await read();assert.equal(saved.images[0].uploaded,true);assert.notEqual(saved.revision,pending.revision);
  assert.equal(await as(uid(1),`select count(*) from storage.objects where name='${path}';`),'1');
  assert.equal(await as(uid(2),`select count(*) from storage.objects where name='${path}';`),'0');
  assert.equal(await sql(`set role anon; select count(*) from storage.objects where name='${path}';`),'0');
  await assert.rejects(reserve(saved.revision),/Uploaded photos cannot be overwritten/);
  for(let i=202;i<=205;i++)await reserve((await read()).revision,uid(i));
  const full=await read();assert.equal(full.images.length,5);assert.equal(full.images.filter(i=>i.uploaded).length,1);
  await assert.rejects(reserve(full.revision,uid(206)),/at most five images/i);
  // Service slots never become editable bytes even if a permissive
  // update/delete policy exists elsewhere in the storage configuration.
  await as(uid(1),`update storage.objects set owner='${uid(2)}' where name='${path}';`);
  await as(uid(1),`delete from storage.objects where name='${path}';`);
  assert.equal(await sql(`select count(*) from storage.objects where name='${path}' and owner='${uid(1)}';`),'1');
  assert.equal((await read()).status,'draft');
  assert.equal(await sql(`select count(*) from public.listings where id='${listing}' and moderation_status='published';`),'0');
 });

 await apply('test-project/development/provider-service-review-v1.proposal.sql');
 await t.test('actual service submission, audited corrections, resubmission and evidence-gated administrator approval',async()=>{
  const listing=await sql("select id from public.listings where title='Additional draft';"),location=await sql(`select id from public.provider_locations where business_id='${bid(1)}';`),cat=uid(101),dog=uid(102);
  const reviewer=uid(9),sellerPolicy=uid(301),servicePolicy=uid(302);
  const asReviewer=(source,actor=reviewer)=>sql(`set role authenticated; set request.jwt.claim.sub='${actor}'; set request.jwt.claims='{"app_metadata":{"vetit_admin":true,"vetit_reviewer":true}}'; ${source}`);
  const read=(actor=uid(1))=>as(actor,`select public.read_provider_service_reviews_v1('${bid(1)}');`).then(JSON.parse).then(rows=>rows.find(r=>r.listingId===listing));
  const change=(rev,action='submit_review',actor=uid(1))=>as(actor,`select public.change_provider_service_review_v1('${bid(1)}','${listing}','${rev}','${action}');`).then(JSON.parse);
  const status=(kind,subject)=>as(uid(1),`select public.moderation_status('${kind}','${subject}');`).then(JSON.parse).then(r=>r.case);
  const decide=(actor,c,action,request,reasons='array[]::text[]',correction='')=>asReviewer(`select public.moderation_decide('${c.caseId}',${c.version},'${action}','${request}',${reasons},'', '${correction}');`,actor).then(JSON.parse);
  const attest=async(c,policy,codes,n)=>{for(let i=0;i<codes.length;i++)await sql(`set role service_role; select public.moderation_attest('${c.caseId}','${c.revision}','${policy}','${codes[i]}','passed','synthetic_ci',clock_timestamp()+interval '1 hour','${uid(n+i)}');`);};
  const before=await read();assert.equal(before.canSubmit,false);assert.deepEqual(before.blockers,['SELLER_NOT_VERIFIED','POLICY_UNAVAILABLE','IMAGES_REQUIRED']);
  await assert.rejects(change(before.revision),/submission requirements are incomplete/i);
  await assert.rejects(read(uid(2)),/Eligible sole provider owner required/);
  await assert.rejects(as(uid(1),`select public.moderation_open('service','${listing}');`),/private service review submission/i);
  await assert.rejects(as(uid(1),`select vetit_provider_services.legacy_moderation_open('service','${listing}');`),/permission denied/i);
  await assert.rejects(sql(`set role anon; select public.read_provider_service_reviews_v1('${bid(1)}');`),/permission denied/i);
  await sql(`insert into vetit_moderation.reviewers(profile_id,enabled) values('${reviewer}',true);
   insert into vetit_moderation.policies(id,version,subject_kind,market,business_type,classification) values('${sellerPolicy}','synthetic-seller-v1','seller','IN','company','ordinary');
   insert into vetit_moderation.policies(id,version,subject_kind,market,category_id,classification) values('${servicePolicy}','synthetic-service-v1','service','IN','${cat}','ordinary');`);
  await as(uid(1),`select public.moderation_open('seller','${bid(1)}');`);
  const seller=await status('seller',bid(1));await attest(seller,sellerPolicy,['content','legal'],310);
  await decide(reviewer,await status('seller',bid(1)),'screen',uid(312));
  await decide(reviewer,await status('seller',bid(1)),'approve',uid(313));
  assert.equal(await sql(`select verification_status from public.businesses where id='${bid(1)}';`),'verified');
  const missing=await read();assert.deepEqual(missing.blockers,['IMAGES_REQUIRED']);assert.notEqual(missing.revision,before.revision);
  for(let i=202;i<=205;i++)await as(uid(1),`insert into storage.objects(bucket_id,name,owner) values('listing-images','${bid(1)}/${listing}/${uid(i)}.png','${uid(1)}');`);
  const complete=await read();assert.equal(complete.canSubmit,true);assert.deepEqual(complete.blockers,[]);
  await assert.rejects(change(missing.revision),/Service review changed; refresh/);
  const attempts=await Promise.allSettled([change(complete.revision),change(complete.revision)]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);assert.match(attempts.find(x=>x.status==='rejected').reason.message,/Service review changed; refresh/);
  const pending=await read();assert.equal(pending.status,'submitted');assert.equal(pending.caseState,'pending');assert.equal(pending.caseCurrent,true);
  assert.equal(await sql(`set role anon; select count(*) from public.listings where id='${listing}';`),'0');
  const submitted=await status('service',listing);
  await assert.rejects(decide(uid(1),submitted,'approve',uid(320)),/Moderator access required/);
  await assert.rejects(decide(reviewer,submitted,'approve',uid(321)),/Mandatory screening has not passed/);
  await decide(reviewer,submitted,'corrections',uid(322),"array['DETAILS_REQUIRED']::text[]",'Clarify service details');
  const correction=await read();assert.equal(correction.status,'rejected');assert.equal(correction.canResume,true);assert.equal(correction.correction,'Clarify service details');
  // A forgeable GUC alone cannot reopen a listing; no private audit is present.
  await assert.rejects(as(uid(1),`select set_config('vetit.seller_action','resume_service_corrections',true); update public.listings set moderation_status='draft',moderated_by=null,moderated_at=null where id='${listing}';`),/permission denied|row-level security|scoped/i).catch(async error=>{if(error.code!=='ERR_ASSERTION')throw error;assert.equal((await read()).status,'rejected');});
  await assert.rejects(change(correction.revision,'resume_corrections',uid(2)),/Eligible sole provider owner required/);
  const reopened=await change(correction.revision,'resume_corrections');assert.equal(reopened.review.status,'draft');assert.equal(reopened.review.caseCurrent,false);assert.equal(reopened.review.caseId,pending.caseId);
  assert.equal(await sql(`select compliance_status from public.listing_markets where listing_id='${listing}';`),'pending');
  assert.equal(await sql(`select count(*) from vetit_moderation.events where case_id='${pending.caseId}' and operation='resume_corrections';`),'1');
  assert.equal(await sql(`select count(*) from vetit_moderation.cases where id='${pending.caseId}' and state='corrections' and not is_current;`),'1');
  await assert.rejects(change(correction.revision,'resume_corrections'),/Service review changed; refresh/);
  const draft=(JSON.parse(await as(uid(1),`select public.read_provider_service_drafts_v1('${bid(1)}');`))).find(d=>d.listingId===listing);
  await as(uid(1),`select public.edit_provider_service_draft_v1('${bid(1)}','${listing}','${draft.revision}','Additional draft corrected','Clarified private service','${cat}',array['${dog}'::uuid],23000,35,'${location}','at_provider');`);
  const resubmitted=await change((await read()).revision);assert.notEqual(resubmitted.review.caseId,pending.caseId);
  const service=await status('service',listing);
  await assert.rejects(decide(reviewer,service,'approve',uid(323)),/Mandatory screening has not passed/);
  await attest(service,servicePolicy,['content','legal','images'],330);
  const screened=await decide(reviewer,await status('service',listing),'screen',uid(333));assert.equal(screened.state,'screened');
  await decide(reviewer,await status('service',listing),'approve',uid(334));
  const published=await read();assert.equal(published.status,'published');assert.equal(published.caseState,'approved');assert.equal(published.canSubmit,false);
  assert.equal(await sql(`select count(*) from public.provider_profiles where business_id='${bid(1)}' and published_status='draft';`),'1');
  assert.equal(await sql(`select count(*) from public.provider_locations where business_id='${bid(1)}' and not is_public;`),'1');
  assert.equal(await sql(`select count(*) from public.bookings where service_listing_id='${listing}';`),'0');
  assert.equal(await sql(`select count(*) from vetit_moderation.cases where subject_kind='service' and subject_id='${listing}';`),'2');
 });

 await apply('test-project/development/provider-activation-v1.proposal.sql');
 await apply('test-project/development/provider-availability-v1.proposal.sql');
 await t.test('provider activation requires owner consent, current trusted evidence and independent approval before service submission',async()=>{
  const owner=uid(6),business=bid(6),reviewer=uid(9),sellerPolicy=uid(301),servicePolicy=uid(302),cat=uid(101),dog=uid(102);
  const location=await sql(`select id from public.provider_locations where business_id='${business}';`);
  const asReviewer=(source,actor=reviewer)=>sql(`set role authenticated; set request.jwt.claim.sub='${actor}'; set request.jwt.claims='{"app_metadata":{"vetit_admin":true,"vetit_reviewer":true}}'; ${source}`);
  const ownerView=(actor=owner,b=business)=>as(actor,`select public.read_provider_activation_v1('${b}');`).then(JSON.parse);
  const queue=(actor=reviewer)=>asReviewer('select public.read_provider_activation_queue_v1();',actor).then(JSON.parse);
  const review=(id,actor=reviewer)=>asReviewer(`select public.read_provider_activation_case_v1('${id}');`,actor).then(JSON.parse);
  const request=(revision,consent=true,actor=owner,loc=location)=>as(actor,`select public.request_provider_activation_v1('${business}','${loc}','${revision}',${consent});`).then(JSON.parse);
  const decide=(c,action='approve',reason='',actor=reviewer)=>asReviewer(`select public.decide_provider_activation_v1('${c.requestId}','${c.decisionRevision}','${action}','${reason}');`,actor).then(JSON.parse);
  const attest=(r,check,status='passed',expires="clock_timestamp()+interval '1 hour'")=>sql(`set role service_role; select public.attest_provider_activation_v1('${r.requestId}','${r.revision}','${check}','${status}','synthetic_ci',${expires});`).then(JSON.parse);
  const anonCount=table=>sql(`set role anon; select count(*) from public.${table} where business_id='${business}';`);
  const before=await ownerView();assert.equal(before.canRequest,false);assert.ok(before.blockers.includes('BUSINESS_NOT_VERIFIED'));assert.equal(before.details.locationId,location);
  await assert.rejects(ownerView(uid(2)),/Active sole provider owner required/);
  await assert.rejects(sql(`set role anon; select public.read_provider_activation_v1('${business}');`),/permission denied/i);
  await assert.rejects(request(before.revision),/requirements are incomplete/);
  // Existing approved service is not retroactively changed; that provider
  // requires an explicit migration/review, rather than silent reactivation.
  assert.ok((await ownerView(uid(1),bid(1))).blockers.includes('EXISTING_SERVICE_REVIEW_REQUIRED'));
  await as(owner,`select public.moderation_open('seller','${business}');`);
  const sellerStatus=()=>as(owner,`select public.moderation_status('seller','${business}');`).then(JSON.parse).then(r=>r.case);
  const seller=await sellerStatus();
  for(const [i,code] of ['content','legal'].entries())await sql(`set role service_role; select public.moderation_attest('${seller.caseId}','${seller.revision}','${sellerPolicy}','${code}','passed','synthetic_ci',clock_timestamp()+interval '1 hour','${uid(401+i)}');`);
  for(const [i,action] of ['screen','approve'].entries()){const c=await sellerStatus();await asReviewer(`select public.moderation_decide('${c.caseId}',${c.version},'${action}','${uid(403+i)}',array[]::text[],'','');`);}
  assert.equal(await sql(`select verification_status from public.businesses where id='${business}';`),'verified');
  const eligible=await ownerView();assert.equal(eligible.canRequest,true);assert.deepEqual(eligible.blockers,[]);
  await assert.rejects(request(eligible.revision,false),/Explicit publication consent required/);
  await assert.rejects(request('0'.repeat(64)),/Provider review changed/);
  await assert.rejects(request(eligible.revision,true,uid(2)),/Active sole provider owner required/);
  await assert.rejects(request(eligible.revision,true,owner,uid(419)),/Provider review changed/);
  assert.equal(await anonCount('provider_profiles'),'0');assert.equal(await anonCount('provider_locations'),'0');
  await assert.rejects(as(owner,`update public.provider_locations set is_public=true where id='${location}';`),/permission denied/i);
  await assert.rejects(sql(`set request.jwt.claim.sub='${reviewer}'; set request.jwt.claims='{"app_metadata":{"vetit_admin":true}}'; update public.provider_profiles set published_status='published',credential_verification_status='verified' where business_id='${business}';`),/Audited provider activation required/);
  const draft=JSON.parse(await as(owner,`select public.create_provider_service_draft_v1('${business}','Synthetic gated service','Private','${cat}',array['${dog}'::uuid],23000,30,'${location}','at_provider');`));
  const listing=draft.listingId;
  const photos=JSON.parse(await as(owner,`select public.read_provider_service_photos_v1('${business}','${listing}');`))[0];
  const photo=JSON.parse(await as(owner,`select public.reserve_provider_service_photo_v1('${business}','${listing}','${photos.revision}','${uid(420)}','png');`));
  await as(owner,`insert into storage.objects(bucket_id,name,owner) values('listing-images','${photo.path}','${owner}');`);
  const appointment=(who,input)=>as(who,`select public.appointment_lifecycle_command('${JSON.stringify(input).replaceAll("'","''")}'::jsonb);`).then(JSON.parse);
  const day=n=>new Date(Date.now()+n*86400000+19800000).toISOString().slice(0,10);
  const instant=(d,time)=>new Date(d+'T'+time+':00+05:30').toISOString();
  const batch=(listingId,dates,resourceKey='room_1',extra={})=>({action:'scheduleBatch',serviceListingId:listingId,localDates:dates,startLocalTime:'09:00',endLocalTime:'11:00',resourceKey,expectedDurationMinutes:30,...extra});
  const legacyListing=await sql("select id from public.listings where title='Additional draft corrected';");
  await assert.rejects(appointment(uid(1),batch(legacyListing,[day(2)])),/Verified provider and published service required/);
  await assert.rejects(appointment(owner,batch(listing,[day(2)])),/Verified provider and published service required/);
  const availability=()=>as(owner,`select public.appointment_provider_availability('${business}');`).then(JSON.parse);
  await assert.rejects(as(uid(2),`select public.appointment_provider_availability('${business}');`),/Provider management is not permitted/);
  await assert.rejects(sql(`set role anon; select public.appointment_provider_availability('${business}');`),/permission denied/);
  const draftSchedule=await availability();assert.equal(draftSchedule.actorId,owner);assert.equal(draftSchedule.businessId,business);assert.equal(draftSchedule.truncated,false);
  assert.deepEqual(draftSchedule.services.find(s=>s.id===listing),{id:listing,title:'Synthetic gated service',durationMinutes:30,canSchedule:false});
  const serviceView=()=>as(owner,`select public.read_provider_service_reviews_v1('${business}');`).then(JSON.parse).then(x=>x.find(s=>s.listingId===listing));
  const submit=rev=>as(owner,`select public.change_provider_service_review_v1('${business}','${listing}','${rev}','submit_review');`).then(JSON.parse);
  const blocked=await serviceView();assert.deepEqual(blocked.blockers,['PROVIDER_ACTIVATION_REQUIRED']);assert.equal(blocked.canSubmit,false);
  await assert.rejects(submit(blocked.revision),/submission requirements are incomplete/i);
  const [a,b]=await Promise.allSettled([request(eligible.revision),request(eligible.revision)]);
  assert.equal([a,b].filter(x=>x.status==='fulfilled').length,1);
  const first=(await ownerView()).request;assert.equal(first.state,'pending');assert.equal(first.canApprove,false);assert.equal(first.details.addressLine1,'Private street');
  assert.equal((await queue()).items[0].requestId,first.requestId);assert.equal((await queue()).hasMore,false);
  await assert.rejects(decide(first),/Trusted provider checks have not passed/);
  await assert.rejects(as(owner,`select public.attest_provider_activation_v1('${first.requestId}','${first.revision}','credentials','passed','synthetic_ci',clock_timestamp()+interval '1 hour');`),/permission denied/i);
  await sql(`insert into vetit_moderation.reviewers(profile_id,enabled) values('${owner}',true);`);
  assert.equal((await queue(owner)).items.length,0);await assert.rejects(review(first.requestId,owner),/Independent reviewer access required/);
  await assert.rejects(decide(first,'approve','',owner),/Self approval denied/);
  await sql(`update vetit_moderation.reviewers set enabled=false where profile_id='${owner}';`);
  await attest(first,'credentials');const changed=await review(first.requestId);assert.notEqual(changed.decisionRevision,first.decisionRevision);
  await assert.rejects(decide(first,'reject','Outdated decision'),/Provider review changed/);
  const rejected=await decide(changed,'reject','Clarify credential details');assert.equal(rejected.state,'rejected');assert.equal(rejected.reason,'Clarify credential details');
  assert.equal(await anonCount('provider_locations'),'0');assert.equal((await ownerView()).canRequest,true);
  const next=(await request((await ownerView()).revision)).request;assert.notEqual(next.requestId,first.requestId);assert.equal(next.checks.credentials.status,'missing');
  await assert.rejects(attest(first,'location'),/Stale provider evidence/);
  await assert.rejects(attest(next,'credentials','passed',"clock_timestamp()+interval '25 hours'"),/Invalid provider evidence/);
  await attest(next,'credentials');await attest(next,'location');
  await attest(next,'profile','passed',"clock_timestamp()+interval '1 second'");
  await sql('select pg_sleep(1.1);');assert.equal((await review(next.requestId)).checks.profile.status,'expired');
  await attest(next,'profile');
  const passed=await review(next.requestId);assert.equal(passed.canApprove,true);
  await attest(next,'credentials','failed');const failed=await review(next.requestId);assert.equal(failed.canApprove,false);
  await assert.rejects(decide(passed),/Provider review changed/);await assert.rejects(decide(failed),/Trusted provider checks have not passed/);
  await attest(next,'credentials');const ready=await review(next.requestId);assert.equal(ready.canApprove,true);
  assert.equal(await anonCount('provider_profiles'),'0');assert.equal(await anonCount('provider_locations'),'0');
  const approved=await decide(ready);assert.equal(approved.state,'approved');assert.equal(approved.canApprove,false);
  const activated=await ownerView();assert.equal(activated.profileStatus,'published');assert.equal(activated.credentialStatus,'verified');assert.equal(activated.locationPublic,true);assert.equal(activated.canRequest,false);
  assert.equal(await anonCount('provider_profiles'),'1');assert.equal(await anonCount('provider_locations'),'1');
  assert.equal((await queue()).items.length,0);await assert.rejects(decide(ready),/Provider review changed/);
  await assert.rejects(sql(`update vetit_provider_activation.evidence set status='passed' where request_id='${next.requestId}';`),/append-only/);
  await assert.rejects(sql(`update public.provider_locations set address_line1='Unreviewed street' where id='${location}';`),/Public location content requires a new review/);
  const allowed=await serviceView();assert.equal(allowed.canSubmit,true);assert.deepEqual(allowed.blockers,[]);
  await assert.rejects(submit(blocked.revision),/Service review changed/);
  const submitted=await submit(allowed.revision);assert.equal(submitted.review.status,'submitted');
  assert.equal(await sql(`set role anon; select count(*) from public.listings where id='${listing}';`),'0');
  // A distinct appointment service runs the entire real approval -> schedule ->
  // public availability -> booking flow without changing the previous fixture.
  await assert.rejects(appointment(owner,batch(listing,[day(2)])),/Verified provider and published service required/);
  const scheduleDraft=JSON.parse(await as(owner,`select public.create_provider_service_draft_v1('${business}','Synthetic appointment service','Private','${cat}',array['${dog}'::uuid],31000,30,'${location}','at_provider');`));
  const scheduleListing=scheduleDraft.listingId;
  const schedulePhotos=JSON.parse(await as(owner,`select public.read_provider_service_photos_v1('${business}','${scheduleListing}');`))[0];
  const schedulePhoto=JSON.parse(await as(owner,`select public.reserve_provider_service_photo_v1('${business}','${scheduleListing}','${schedulePhotos.revision}','${uid(421)}','png');`));
  await as(owner,`insert into storage.objects(bucket_id,name,owner) values('listing-images','${schedulePhoto.path}','${owner}');`);
  const scheduleReview=JSON.parse(await as(owner,`select public.read_provider_service_reviews_v1('${business}');`)).find(r=>r.listingId===scheduleListing);
  assert.equal(scheduleReview.canSubmit,true);
  await as(owner,`select public.change_provider_service_review_v1('${business}','${scheduleListing}','${scheduleReview.revision}','submit_review');`);
  const scheduleCase=()=>as(owner,`select public.moderation_status('service','${scheduleListing}');`).then(JSON.parse).then(r=>r.case);
  const sc=await scheduleCase();
  for(const [i,code] of ['content','legal','images'].entries())await sql(`set role service_role; select public.moderation_attest('${sc.caseId}','${sc.revision}','${servicePolicy}','${code}','passed','synthetic_ci',clock_timestamp()+interval '1 hour','${uid(440+i)}');`);
  for(const [i,action] of ['screen','approve'].entries()){const c=await scheduleCase();await asReviewer(`select public.moderation_decide('${c.caseId}',${c.version},'${action}','${uid(443+i)}',array[]::text[],'','');`);}
  assert.equal(await sql(`select moderation_status from public.listings where id='${scheduleListing}';`),'published');
  const quote=()=>sql(`set role anon; select public.appointment_lifecycle_policy('${scheduleListing}');`).then(JSON.parse);
  const slotCount=()=>sql(`select count(*) from public.appointment_slots where service_listing_id='${scheduleListing}';`).then(Number);
  const publicSlots=()=>sql(`set role anon; select count(*) from public.appointment_slots where service_listing_id='${scheduleListing}';`).then(Number);
  assert.equal((await quote()).priceMinor,31000);
  const approvedAvailability=await availability();
  assert.deepEqual(approvedAvailability.services.find(s=>s.id===scheduleListing),{id:scheduleListing,title:'Synthetic appointment service',durationMinutes:30,canSchedule:true});
  assert.equal(approvedAvailability.slots.length,0);assert.equal(approvedAvailability.truncated,false);

  await assert.rejects(appointment(uid(2),batch(scheduleListing,[day(2)])),/Provider management is not permitted/);
  await assert.rejects(sql(`set role anon; select public.appointment_lifecycle_command('${JSON.stringify(batch(scheduleListing,[day(2)]))}'::jsonb);`),/permission denied/);
  await assert.rejects(as(owner,`select vetit_appointments.command('${JSON.stringify(batch(scheduleListing,[day(2)]))}'::jsonb);`),/permission denied/);
  for(const bad of [
   batch(scheduleListing,[day(2)],'room_1',{expectedDurationMinutes:45}),
   batch(scheduleListing,[day(2),day(2)]),
   batch(scheduleListing,['2026-02-30']),
   batch(scheduleListing,[day(2)],'room_1',{endLocalTime:'10:15'}),
   batch(scheduleListing,[day(2)],'room_1',{startLocalTime:'22:00',endLocalTime:'01:00'}),
   batch(scheduleListing,[day(31)]),
   batch(scheduleListing,[day(2),day(17)]),
   batch(scheduleListing,Array.from({length:14},(_,i)=>day(i+2)),'room_1',{startLocalTime:'00:00',endLocalTime:'08:00'}),
   batch(scheduleListing,[day(2)],'room_1',{credentialStatus:'verified'})
  ])await assert.rejects(appointment(owner,bad));
  assert.equal(await slotCount(),0);
  // Existing service unavailable exceptions cannot be bypassed by a batch or
  // single-slot writer. The first date must remain unmodified if the second fails.
  await sql(`insert into public.service_availability_exceptions(service_listing_id,starts_at,ends_at,is_unavailable) values('${scheduleListing}','${instant(day(3),'09:30')}','${instant(day(3),'10:00')}',true);`);
  await assert.rejects(appointment(owner,batch(scheduleListing,[day(2),day(3)])),/unavailable period/);
  assert.equal(await slotCount(),0);
  await assert.rejects(appointment(owner,{action:'scheduleSlot',serviceListingId:scheduleListing,resourceKey:'room_1',startsAt:instant(day(3),'09:30'),endsAt:instant(day(3),'10:00')}),/Slot must match/);
  await assert.rejects(appointment(owner,{action:'scheduleSlot',serviceListingId:scheduleListing,resourceKey:'room_1',startsAt:instant(day(4),'09:30'),endsAt:instant(day(4),'10:15')}),/Slot must match/);
  const conflict=await appointment(owner,{action:'scheduleSlot',serviceListingId:scheduleListing,resourceKey:'room_1',startsAt:instant(day(5),'10:00'),endsAt:instant(day(5),'10:30')});
  await assert.rejects(appointment(owner,batch(scheduleListing,[day(4),day(5)])),/Resource is already scheduled/);
  assert.equal(await slotCount(),1);
  const wait=await appointment(uid(3),{action:'joinWaitlist',serviceListingId:scheduleListing,startsAt:instant(day(4),'09:00'),endsAt:instant(day(4),'11:00')});assert.ok(wait.entryId);
  const attempts=await Promise.allSettled([appointment(owner,batch(scheduleListing,[day(4),day(6)])),appointment(owner,batch(scheduleListing,[day(4),day(6)]))]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
  const publishedBatch=attempts.find(x=>x.status==='fulfilled').value;
  assert.equal(publishedBatch.count,8);assert.equal(publishedBatch.timezone,'Asia/Kolkata');assert.equal(publishedBatch.slots.length,8);
  assert.equal(new Date(publishedBatch.slots[0].startsAt).toISOString(),instant(day(4),'09:00'));
  assert.equal(await slotCount(),9);assert.equal(await publicSlots(),8);
  const batchReadback=await availability();
  assert.deepEqual(batchReadback.slots.filter(s=>publishedBatch.slots.some(x=>x.slotId===s.id)).map(s=>s.id),publishedBatch.slots.map(x=>x.slotId));
  assert.ok(batchReadback.slots.every(s=>Object.keys(s).sort().join(',')==='endsAt,id,resourceKey,serviceId,startsAt,status'));

  const offerId=await sql(`select id from vetit_appointments.offers where entry_id='${wait.entryId}' and status='offered';`);
  assert.ok(offerId);assert.equal(publishedBatch.slots.filter(x=>x.status==='held').length,1);
  const available=publishedBatch.slots.filter(x=>x.status==='available');
  const booking=await appointment(uid(2),{action:'book',slotId:available[0].slotId,expectedPriceMinor:31000,expectedCurrencyCode:'INR'});
  assert.ok(booking.bookingId);
  assert.equal(await sql(`select status from public.appointment_slots where id='${available[0].slotId}';`),'booked');
  await assert.rejects(appointment(uid(4),{action:'book',slotId:available[1].slotId,expectedPriceMinor:1,expectedCurrencyCode:'INR'}),/price changed/i);
  assert.equal(await sql(`select status from public.appointment_slots where id='${available[1].slotId}';`),'available');
  await appointment(owner,{action:'blockSlot',slotId:conflict.slotId});
  assert.equal(await sql(`select status from public.appointment_slots where id='${conflict.slotId}';`),'cancelled');
  const reopened=await appointment(owner,{action:'reopenSlot',slotId:conflict.slotId});assert.equal(reopened.status,'available');
  await appointment(owner,{action:'blockSlot',slotId:conflict.slotId});

  // A busy provider can publish and manage exact windows beyond the summary cap.
  const probeBatch=(command,who=owner)=>as(who,`select public.appointment_provider_batch_probe('${business}','${JSON.stringify(command)}'::jsonb);`).then(JSON.parse);
  const calendar=(date,cursor=null,slotId=null,who=owner)=>as(who,`select public.appointment_provider_calendar('${business}','${date}',${cursor?"'"+cursor.afterStart+"'":"null"},${cursor?"'"+cursor.afterId+"'":"null"},${slotId?"'"+slotId+"'":"null"});`).then(JSON.parse);
  await sql(`insert into public.appointment_slots(service_listing_id,starts_at,ends_at,lifecycle_resource_key) select '${scheduleListing}','${instant(day(10),'09:00')}','${instant(day(10),'09:30')}','cap_'||i from generate_series(1,201) i;`);
  const capped=await availability();assert.equal(capped.truncated,true);assert.equal(capped.servicesTruncated,false);assert.equal(capped.slotsTruncated,true);assert.equal(capped.slots.length,200);
  const blockedProbe=await probeBatch(batch(scheduleListing,[day(3)]));assert.equal(blockedProbe.windowAllowed,false);
  const allDay=[];let cursor=null,pages=0;
  do{const page=await calendar(day(10),cursor);assert.equal(page.actorId,owner);assert.equal(page.businessId,business);assert.equal(page.localDate,day(10));assert.ok(page.slots.length<=50);allDay.push(...page.slots);cursor=page.nextCursor;assert.equal(page.hasMore,Boolean(cursor));pages++;assert.ok(pages<=5);}while(cursor);
  assert.equal(pages,5);assert.equal(allDay.length,201);assert.equal(new Set(allDay.map(s=>s.id)).size,201);
  const hidden=allDay.find(s=>!capped.slots.some(x=>x.id===s.id));assert.ok(hidden);
  const hiddenConflict=await probeBatch(batch(scheduleListing,[day(10)],hidden.resourceKey));assert.equal(hiddenConflict.conflict,true);assert.equal(hiddenConflict.matches[0].id,hidden.id);
  const freshBatch=batch(scheduleListing,[day(11),day(12)],'new_room');const freshProbe=await probeBatch(freshBatch);assert.equal(freshProbe.conflict,false);assert.equal(freshProbe.windowAllowed,true);assert.deepEqual(freshProbe.matches,[]);
  await assert.rejects(probeBatch(freshBatch,uid(2)),/Provider management is not permitted/);
  await assert.rejects(calendar(day(10),null,hidden.id,uid(2)),/Provider management is not permitted/);
  await assert.rejects(sql(`set role anon; select public.appointment_provider_calendar('${business}','${day(10)}');`),/permission denied/);
  await assert.rejects(sql(`set role anon; select public.appointment_provider_batch_probe('${business}','${JSON.stringify(freshBatch)}'::jsonb);`),/permission denied/);
  await assert.rejects(calendar(day(11),null,hidden.id),/Provider slot not found/);
  assert.equal(await slotCount(),210); // probes never write
  const scalableReceipt=await appointment(owner,freshBatch);assert.equal(scalableReceipt.count,8);assert.equal(await slotCount(),218);
  const verifiedProbe=await probeBatch(freshBatch);assert.equal(verifiedProbe.conflict,true);assert.deepEqual(verifiedProbe.matches.map(s=>s.id),scalableReceipt.slots.map(s=>s.slotId));
  assert.equal((await calendar(day(10),null,hidden.id)).slots[0].id,hidden.id);
  await appointment(owner,{action:'blockSlot',slotId:hidden.id});assert.equal((await calendar(day(10),null,hidden.id)).slots[0].status,'cancelled');
  await appointment(owner,{action:'reopenSlot',slotId:hidden.id});assert.equal((await calendar(day(10),null,hidden.id)).slots[0].status,'available');

  // Suspension immediately removes the public location even before a flag cleanup.
  await sql(`update public.provider_profiles set published_status='suspended' where business_id='${business}';`);
  assert.equal(await anonCount('provider_profiles'),'0');assert.equal(await anonCount('provider_locations'),'0');
  assert.equal(await sql(`select vetit_provider_activation.is_live('${business}','${location}');`),'f');
  // A suspension immediately hides public policy and availability and rejects
  // new allocations, including held offers and the original booking RPC.
  assert.equal(await publicSlots(),0);await assert.rejects(quote(),/Service policy is unavailable/);
  const suspendedAvailability=await availability();assert.equal(suspendedAvailability.services.find(s=>s.id===scheduleListing).canSchedule,false);
  assert.equal(suspendedAvailability.slots.length,200); // bounded summary; exact owner history stays available
  assert.equal((await probeBatch(freshBatch)).service.canSchedule,false);assert.equal((await probeBatch(freshBatch)).matches.length,8);assert.equal((await calendar(day(10),null,hidden.id)).slots[0].canReopen,false);

  await assert.rejects(appointment(owner,batch(scheduleListing,[day(7)])),/Verified provider and published service required/);
  await assert.rejects(appointment(owner,{action:'reopenSlot',slotId:conflict.slotId}),/Verified provider and published service required/);
  await assert.rejects(appointment(uid(4),{action:'book',slotId:available[1].slotId}),/Verified provider and published service required/);
  await assert.rejects(as(uid(4),`select public.book_my_appointment('${available[1].slotId}','IN');`),/Verified provider and published service required/);
  await assert.rejects(appointment(uid(2),{action:'reschedule',bookingId:booking.bookingId,slotId:available[1].slotId,expectedRevision:1}),/Verified provider and published service required/);
  await assert.rejects(appointment(uid(3),{action:'acceptOffer',offerId}),/Verified provider and published service required/);
  assert.equal(await sql(`select status from vetit_appointments.offers where id='${offerId}';`),'offered');
  await assert.rejects(appointment(uid(4),{action:'joinWaitlist',serviceListingId:scheduleListing,startsAt:instant(day(7),'09:00'),endsAt:instant(day(7),'11:00')}),/Verified provider and published service required/);
  await appointment(uid(3),{action:'declineOffer',offerId});await appointment(uid(2),{action:'cancel',bookingId:booking.bookingId,expectedRevision:1});
  assert.equal(await sql(`select status from public.bookings where id='${booking.bookingId}';`),'cancelled');
  assert.equal(await publicSlots(),0);
  const service=JSON.parse(await as(owner,`select public.moderation_status('service','${listing}');`)).case;
  // The previous service is now stale because the provider itself changed.
  await assert.rejects(asReviewer(`select public.moderation_decide('${service.caseId}',${service.version},'approve','${uid(430)}',array[]::text[],'','');`),/changed|screening|activation/i);


 });

 await apply('test-project/development/provider-setup-corrections-v1.proposal.sql');
 await t.test('private provider setup correction is exact-revision, owner-only and leaves review/publication unchanged',async()=>{
  const actor=uid(2),business=bid(2);
  const initial=await call(actor,business);
  const location=initial.locationId;
  const read=(who=actor,b=business,l=location)=>as(who,`select public.read_provider_setup_correction_v1('${b}','${l}');`).then(JSON.parse);
  const edit=(revision,details,who=actor)=>as(who,`select public.edit_provider_setup_correction_v1('${business}','${location}','${revision}','${JSON.stringify(details).replaceAll("'","''")}'::jsonb);`).then(JSON.parse);
  const original=await read();
  assert.equal(original.scope,'private_setup_only');assert.equal(original.outcome,'preview');assert.equal(original.details.city,'Pune');assert.match(original.revision,/^[a-f0-9]{64}$/);
  const unchanged=await edit(original.revision,original.details);assert.equal(unchanged.outcome,'unchanged');assert.equal(unchanged.revision,original.revision);
  for(const role of ['anon','service_role'])await assert.rejects(sql(`set role ${role}; select public.read_provider_setup_correction_v1('${business}','${location}');`),/permission denied/i);
  await assert.rejects(read(uid(9)),/ownership/i);
  await assert.rejects(read(actor,business,uid(999)),/one private India location/i);
  await assert.rejects(edit(original.revision,{...original.details,publishedStatus:'published'}),/Invalid provider correction details/i);
  await assert.rejects(edit(original.revision,{...original.details,latitude:null}),/Invalid provider correction details/i);
  await assert.rejects(edit(original.revision,{...original.details,city:'Mumbai'},uid(9)),/ownership/i);
  // Competing changes from the same loaded snapshot must not overwrite one another.
  const changes=[{...original.details,city:'Mumbai',postalCode:'400001',latitude:null,longitude:null},{...original.details,city:'Nagpur',postalCode:'440001',latitude:null,longitude:null}];
  const results=await Promise.allSettled(changes.map(d=>edit(original.revision,d)));
  const accepted=results.filter(r=>r.status==='fulfilled');assert.equal(accepted.length,1);assert.equal(results.filter(r=>r.status==='rejected').length,1);
  const saved=accepted[0].value;assert.equal(saved.outcome,'updated');assert.notEqual(saved.revision,original.revision);
  const fresh=await read();assert.deepEqual(fresh.details,saved.details);assert.equal(fresh.revision,saved.revision);
  await assert.rejects(edit(original.revision,original.details),/revision changed/i);
  assert.equal(await sql(`select count(*) from public.provider_profiles where business_id='${business}' and published_status='draft' and credential_verification_status='pending';`),'1');
  assert.equal(await sql(`select count(*) from public.provider_locations where business_id='${business}' and id='${location}' and not is_public and is_active;`),'1');
  assert.equal(await sql(`select count(*) from public.listings where business_id='${business}' and kind='service';`),'0');
  await as(actor,`select public.moderation_open('seller','${business}');`);
  await assert.rejects(read(),/independent review/i);
  await assert.rejects(edit(fresh.revision,fresh.details),/independent review/i);
  // Previously published/suspended provider and historical services remain outside this edit path.
  const former=await sql(`select id from public.provider_locations where business_id='${bid(1)}';`);
  await assert.rejects(read(uid(1),bid(1),former),/independent review/i);
 });

});
