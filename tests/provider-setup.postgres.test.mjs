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
 insert into public.businesses(id,display_name,business_type,verification_status) values ${Array.from({length:9},(_,i)=>"('"+bid(i+1)+"','Synthetic business "+(i+1)+"','company','"+(i===2?'verified':'pending')+"')").join(',')};
 insert into public.business_memberships(business_id,profile_id,member_role,membership_status) values ${Array.from({length:8},(_,i)=>"('"+bid(i+1)+"','"+uid(i+1)+"','owner','"+(i===6?'suspended':'active')+"')").join(',')}, ('${bid(9)}','${uid(8)}','owner','active');
 insert into public.provider_locations(business_id,city,country_code,is_public) values ('${bid(4)}','Legacy area','IN',false);`);
 for(const path of ['migrations/20261008092024_vetit_seller_backend_foundation.sql','migrations/20261008210707_vetit_seller_security_hardening.sql','test-project/20261009010000_business_private_fields.sql','test-project/development/20261205104935_test_catalogue_anon_membership_policy_dependencies.sql','test-project/migrations/20261019102037_vetit_durable_moderation.sql','test-project/development/provider-setup-v1.proposal.sql'])await apply(path);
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
});
