// Actual PostgreSQL RLS rehearsal in a new loopback database. The fixture uses
// exact Storage policies and upload predicate; catalogue and read data are synthetic.
// No hosted Supabase Storage calls, publication, or credentials are used.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const db=new URL(process.env.VETIT_PROVIDER_PHOTO_STORAGE_TEST_DATABASE_URL||'');
assert.ok(['postgres:','postgresql:'].includes(db.protocol)&&db.hostname==='127.0.0.1'&&/^\/vetit_disposable_provider_photos_[a-z0-9_]+$/.test(db.pathname)&&!db.password&&!db.search&&!db.hash,'Dedicated empty loopback database required');
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const hardened=read('supabase/migrations/20261008210707_vetit_seller_security_hardening.sql');
const frozen9=read('supabase/test-project/releases/vetit-test-20261021-r1/supabase/migrations/20261021133630_vetit_test_09_vetit_durable_moderation.sql');
const frozen11=read('supabase/test-project/releases/vetit-test-20261021-r1/supabase/migrations/20261021133635_vetit_test_11_vetit_service_storage_boundaries.sql');
const candidate=read('supabase/test-project/development/provider-service-photos-scoped-v2.proposal.sql');
function statement(src,prefix){
 const i=src.indexOf(prefix);assert.ok(i>=0,prefix);return src.slice(i,src.indexOf(';',i)+1);
}
function definition(src,name){
 const i=src.search(new RegExp('create (?:or replace )?function '+name.replaceAll('.','\\.')+'\\(','i'));assert.ok(i>=0,name);
 return src.slice(i,src.indexOf('$$;',src.indexOf('as $$',i)+5)+3);
}
function sql(s,error){
 const p=spawnSync(process.env.VETIT_TEST_PSQL||'psql',['-X','-w','-qAt','-v','ON_ERROR_STOP=1','-d',db.toString()],{input:s,encoding:'utf8',timeout:20000});
 if(error){assert.notEqual(p.status,0,'Expected denial');assert.match(p.stderr,error);return;}
 assert.equal(p.status,0,p.stderr);return p.stdout.trim();
}
assert.equal(sql("select count(*) from information_schema.tables where table_schema in ('public','auth','storage','vetit_moderation');"),'0');
const U=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),B=n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0'),L=n=>'30000000-0000-4000-8000-'+String(n).padStart(12,'0'),O=n=>'40000000-0000-4000-8000-'+String(n).padStart(12,'0');
const path=(b,l,o)=>B(b)+'/'+L(l)+'/'+O(o)+'.png';
const users=[1,2,3,4].map(n=>"('"+U(n)+"')").join(',');
sql(`create schema auth;create schema storage;create schema vetit_moderation;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.businesses(id uuid primary key,is_active boolean,archived_at timestamptz,country_code text,verification_status text);
create table public.business_memberships(business_id uuid,profile_id uuid,member_role text,membership_status text);
create table public.provider_profiles(business_id uuid primary key,published_status text,credential_verification_status text);
create table public.listings(id uuid primary key,business_id uuid,kind text,moderation_status text,archived_at timestamptz);
create table public.listing_images(listing_id uuid,storage_object_path text,visibility_status text);
create table vetit_moderation.cases(subject_kind text,subject_id uuid,is_current boolean);
create table storage.objects(bucket_id text,name text,payload text,primary key(bucket_id,name));
alter table storage.objects enable row level security;
create function storage.foldername(p text) returns text[] language sql immutable as $$select (string_to_array(p,'/'))[1:cardinality(string_to_array(p,'/'))-1]$$;
${definition(hardened,'public.seller_image_path_is_canonical')}
${definition(frozen9,'public.can_write_service_image')}
-- Read helper fixtures only; the read policies are not modified by this change.
create function public.can_read_moderated_listing_image(p text) returns boolean language sql stable security definer as $$select exists(select 1 from public.listing_images i join public.listings l on l.id=i.listing_id join public.business_memberships b on b.business_id=l.business_id where i.storage_object_path=p and b.profile_id=auth.uid() and b.membership_status='active')$$;
create function public.can_read_service_image(p text) returns boolean language sql stable security definer as $$select public.can_read_moderated_listing_image(p)$$;
grant usage on schema auth,storage to anon,authenticated;
grant select on public.businesses,public.business_memberships,public.listings,public.listing_images to authenticated;
grant select on storage.objects to anon;grant select,insert,update,delete on storage.objects to authenticated;
revoke all on schema vetit_moderation from public,anon,authenticated;
${['seller uploads listing images','seller removes own listing images','vetit listing image insert boundary','vetit listing image update boundary','vetit listing image delete boundary','vetit listing image select boundary'].map(n=>statement(hardened,'create policy "'+n+'"')).join('\n')}
create policy "seller and published listing image reads" on storage.objects for select to anon,authenticated using(false);
${['vetit_service_image_insert','vetit_service_image_delete','vetit_service_image_select'].map(n=>statement(frozen9,'create policy '+n)).join('\n')}
${['seller and published listing image reads','vetit listing image select boundary','vetit listing image insert boundary','vetit listing image delete boundary'].map(n=>statement(frozen11,'alter policy "'+n+'"')).join('\n')}
-- Unrelated fixture bucket: separate permissive policies still control access.
create policy other_bucket on storage.objects for all to authenticated using(bucket_id='fixture-other') with check(bucket_id='fixture-other');
insert into auth.users values ${users};
insert into public.businesses values ('${B(1)}',true,null,'IN','verified'),('${B(2)}',true,null,'IN','verified'),('${B(3)}',true,null,'IN','verified');
insert into public.provider_profiles values ('${B(1)}','draft','pending'),('${B(2)}','draft','pending');
insert into public.business_memberships values ('${B(1)}','${U(1)}','owner','active'),('${B(1)}','${U(2)}','catalog_manager','active'),('${B(2)}','${U(3)}','owner','active'),('${B(3)}','${U(4)}','owner','active');
insert into public.listings values ('${L(1)}','${B(1)}','service','draft',null),('${L(2)}','${B(1)}','service','rejected',null),('${L(3)}','${B(1)}','service','draft',null),('${L(4)}','${B(3)}','product','draft',null),('${L(5)}','${B(2)}','service','draft',null);
insert into vetit_moderation.cases values ('service','${L(3)}',true);
insert into public.listing_images values ('${L(1)}','${path(1,1,1)}','visible'),('${L(1)}','${path(1,1,2)}','visible'),('${L(1)}','${path(1,1,3)}','hidden'),('${L(2)}','${path(1,2,4)}','visible'),('${L(3)}','${path(1,3,5)}','visible'),('${L(4)}','${path(3,4,6)}','visible'),('${L(5)}','${path(2,5,7)}','visible');
insert into storage.objects values ('listing-images','${path(1,1,1)}','existing');
`);
const actor=(n,s)=>`set role authenticated;set request.jwt.claim.sub='${U(n)}';${s}`;
const insert=(n,p)=>actor(n,`insert into storage.objects values ('listing-images','${p}','new');`);
const remove=(p)=>`delete from storage.objects where bucket_id='listing-images' and name='${p}' returning name;`;
// The old policy actually allows a manager to delete the uploaded photo; rollback.
assert.equal(sql('begin;'+actor(2,remove(path(1,1,1)))+'rollback;'),path(1,1,1));
const preflight=candidate.slice(candidate.indexOf('set local search_path='),candidate.indexOf('end;$storage_preflight$;')+'end;$storage_preflight$;'.length);
sql('begin;alter policy vetit_service_image_delete on storage.objects using(false);'+preflight+'rollback;',/Reviewed listing image Storage predecessor required/);
sql('begin;'+preflight+'\n'+definition(candidate,'public.can_upload_provider_service_photo_v1')+
 'revoke all on function public.can_upload_provider_service_photo_v1(text) from public,anon,authenticated,service_role;grant execute on function public.can_upload_provider_service_photo_v1(text) to authenticated;'+
 ['vetit_service_image_insert','"vetit listing image insert boundary"','vetit_service_image_delete','"vetit listing image delete boundary"'].map(n=>statement(candidate,'alter policy '+n+' on storage.objects')).join('\n')+'commit;');
// Manager, unrelated owner, hidden/rejected/under-review and unreserved paths fail.
for(const [n,p] of [[2,path(1,1,2)],[3,path(1,1,2)],[1,path(1,1,3)],[1,path(1,2,4)],[1,path(1,3,5)],[1,path(1,1,99)]])sql(insert(n,p),/row-level security policy|permission denied/);
sql("set role anon;insert into storage.objects values ('listing-images','"+path(1,1,2)+"','bad');",/permission denied/);
sql(insert(1,path(1,1,2)));sql(insert(3,path(2,5,7)));
assert.equal(sql(actor(1,remove(path(1,1,1)))),'');
assert.equal(sql(actor(2,remove(path(1,1,1)))),'');
assert.equal(sql(actor(1,`update storage.objects set payload='overwrite' where name='${path(1,1,1)}' returning payload;`)),'');
assert.equal(sql(actor(1,`select payload from storage.objects where name='${path(1,1,1)}';`)),'existing');
sql(insert(4,path(3,4,6)));assert.equal(sql(actor(4,remove(path(3,4,6)))),path(3,4,6));
sql(actor(4,"insert into storage.objects values ('fixture-other','file','other');update storage.objects set payload='changed' where bucket_id='fixture-other';"));
assert.equal(sql(actor(4,"delete from storage.objects where bucket_id='fixture-other' returning payload;")),'changed');
assert.equal(sql("select count(*) from storage.objects where bucket_id='listing-images';"),'3');
console.log('Service-photo Storage RLS rehearsal passed: predecessor drift, exact owner-only upload, foreign/manager/hidden/rejected/current-case denial, immutable uploaded bytes, product/other-bucket continuity.');
