// Isolated PostgreSQL authorization rehearsal using the exact scoped functions.
// Evidence, locks and profile fields are synthetic fixtures, not a hosted activation.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const connection=new URL(process.env.VETIT_SCOPED_PROVIDER_TEST_DATABASE_URL||'');
assert.ok(['postgres:','postgresql:'].includes(connection.protocol)&&connection.hostname==='127.0.0.1'&&/^\/vetit_disposable_provider_scoped_[a-z0-9_]+$/.test(connection.pathname)&&!connection.password&&!connection.search&&!connection.hash,'Dedicated empty loopback database required');
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const frozen=read('supabase/test-project/releases/vetit-test-20261021-r1/supabase/migrations/20261021133637_vetit_test_12_business_scoped_moderation.sql');
const activation=read('supabase/test-project/development/provider-activation-scoped-v2.proposal.sql');
const definition=(source,name)=>{
 const start=source.search(new RegExp('create (?:or replace )?function '+name.replaceAll('.','\\.')+'\\(','i'));
 assert.ok(start>=0,name);const end=source.indexOf('$$;',source.indexOf('as $$',start)+5);assert.ok(end>start,name);return source.slice(start,end+3);
};
function sql(source,{denied=false}={}){
 const p=spawnSync(process.env.VETIT_TEST_PSQL||'psql',['-X','-w','-qAt','-v','ON_ERROR_STOP=1','-d',connection.toString()],{input:source,encoding:'utf8',timeout:20000});
 if(denied){assert.notEqual(p.status,0);assert.match(p.stderr,/permission required|reviewer access required|reviewer required|Self approval denied/i);return;}
 assert.equal(p.status,0,p.stderr);return p.stdout.trim();
}
assert.equal(sql("select count(*) from information_schema.tables where table_schema in ('public','auth','vetit_moderation','vetit_provider_activation');"),'0');
const U=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const B=n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0');
const R=n=>'30000000-0000-4000-8000-'+String(n).padStart(12,'0');
const L=n=>'40000000-0000-4000-8000-'+String(n).padStart(12,'0');
const A='a'.repeat(64);
sql(`create schema auth;create table auth.users(id uuid primary key,raw_app_meta_data jsonb not null);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}')$$;
create schema vetit_moderation;create schema vetit_provider_activation;
create table vetit_moderation.reviewers(profile_id uuid primary key,enabled boolean not null);
create table vetit_moderation.reviewer_scopes(profile_id uuid,business_id uuid,enabled boolean,expires_at timestamptz,can_read boolean,can_review boolean,can_publish boolean,primary key(profile_id,business_id));
create table public.business_memberships(business_id uuid,profile_id uuid,membership_status text);
create table public.provider_profiles(business_id uuid primary key,credential_verification_status text,published_status text,updated_at timestamptz);
create table public.provider_locations(id uuid primary key,business_id uuid,is_public boolean,is_active boolean);
create table vetit_provider_activation.requests(id uuid primary key,business_id uuid,location_id uuid,owner_id uuid,revision text,details jsonb,state text,requested_at timestamptz,decided_at timestamptz,reviewer_id uuid,reason text);
${['reviewer_eligible','has_scope','has_any_scope','require_scope','is_admin'].map(n=>definition(frozen,'vetit_moderation.'+n)).join('\n')}
create function vetit_moderation.lock_subject(text,uuid) returns void language plpgsql as $$begin return;end;$$;
-- Synthetic evidence/record projection for testing only; it cannot establish actual provider evidence.
create function vetit_provider_activation.case_view(r vetit_provider_activation.requests) returns jsonb language sql stable as $$select jsonb_build_object('requestId',r.id,'state',r.state,'details',r.details,'decisionRevision',repeat('a',64),'canApprove',r.state='pending')$$;
create function vetit_provider_activation.fingerprint(uuid,uuid) returns text language sql stable as $$select repeat('a',64)$$;
create function vetit_provider_activation.evidence_passed(vetit_provider_activation.requests) returns boolean language sql stable as $$select true$$;
${['require_reviewer','reviewer_case_view','read_queue','read_case','approved_transition','publication_guard','decide'].map(n=>definition(activation,'vetit_provider_activation.'+n)).join('\n')}
create trigger provider_activation_profile_guard before insert or update on public.provider_profiles for each row execute function vetit_provider_activation.publication_guard();
create trigger provider_activation_location_guard before insert or update on public.provider_locations for each row execute function vetit_provider_activation.publication_guard();
${['read_provider_activation_queue_v1','read_provider_activation_case_v1','decide_provider_activation_v1'].map(n=>definition(activation,'public.'+n)).join('\n')}
revoke all on schema vetit_moderation,vetit_provider_activation from public,anon,authenticated,service_role;
grant usage on schema auth,vetit_provider_activation to authenticated;
revoke all on all tables in schema vetit_moderation,vetit_provider_activation from public,anon,authenticated,service_role;
revoke all on all functions in schema vetit_moderation,vetit_provider_activation from public,anon,authenticated,service_role;
grant execute on function vetit_provider_activation.read_queue(),vetit_provider_activation.read_case(uuid),vetit_provider_activation.decide(uuid,text,text,text) to authenticated;
revoke all on function public.read_provider_activation_queue_v1(),public.read_provider_activation_case_v1(uuid),public.decide_provider_activation_v1(uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.read_provider_activation_queue_v1(),public.read_provider_activation_case_v1(uuid),public.decide_provider_activation_v1(uuid,text,text,text) to authenticated;
insert into auth.users values ('${U(1)}','{"vetit_reviewer":"true"}'),('${U(2)}','{"vetit_reviewer":"true"}'),('${U(3)}','{"vetit_admin":"true"}');
insert into vetit_moderation.reviewers values ('${U(1)}',true),('${U(2)}',true),('${U(3)}',true);
insert into vetit_moderation.reviewer_scopes values ('${U(1)}','${B(1)}',true,now()+interval '1 hour',true,true,false),('${U(1)}','${B(2)}',true,now()+interval '1 hour',true,true,true),('${U(2)}','${B(3)}',true,now()+interval '1 hour',true,false,false);
${[1,2,3,4].map(n=>`insert into public.provider_profiles values ('${B(n)}','pending','draft',now());insert into public.provider_locations values ('${L(n)}','${B(n)}',false,true);insert into vetit_provider_activation.requests values ('${R(n)}','${B(n)}','${L(n)}','${U(9)}','${A}','{"fixture":${n}}','pending',now(),null,null,'');`).join('\n')}
insert into vetit_moderation.reviewer_scopes values ('${U(1)}','${B(4)}',true,now()+interval '1 hour',true,true,true);
insert into public.business_memberships values ('${B(4)}','${U(1)}','active');`);
const actor=(n,query)=>`set role authenticated; set request.jwt.claim.sub='${U(n)}'; set request.jwt.claims='{"app_metadata":{"vetit_reviewer":"true","vetit_admin":"true"}}'; ${query}`;
const decide=(n,r,action)=>actor(n,`select public.decide_provider_activation_v1('${R(r)}','${A}','${action}','synthetic reason');`);
const queue=JSON.parse(sql(actor(1,'select public.read_provider_activation_queue_v1();')));
assert.deepEqual(queue.items.map(i=>i.requestId),[R(1),R(2)]);
assert.deepEqual(queue.items.map(i=>i.canApprove),[false,true]);
assert.equal(JSON.parse(sql(actor(2,'select public.read_provider_activation_queue_v1();'))).items.length,0);
sql(actor(1,`select public.read_provider_activation_case_v1('${R(3)}');`),{denied:true});
sql(actor(3,'select public.read_provider_activation_queue_v1();'),{denied:true});
sql(decide(1,1,'approve'),{denied:true});sql(decide(1,3,'reject'),{denied:true});sql(decide(1,4,'approve'),{denied:true});
assert.equal(sql("select count(*) from vetit_provider_activation.requests where state='pending';"),'4');
assert.equal(JSON.parse(sql(decide(1,1,'reject'))).state,'rejected');
assert.equal(JSON.parse(sql(decide(1,2,'approve'))).state,'approved');
assert.equal(sql(`select published_status||':'||credential_verification_status from public.provider_profiles where business_id='${B(2)}';`),'published:verified');
assert.equal(sql(`select is_public from public.provider_locations where id='${L(2)}';`),'t');
assert.equal(sql("select count(*) from public.provider_profiles where published_status='published';"),'1');
sql(`update vetit_moderation.reviewer_scopes set expires_at=now()-interval '1 second' where profile_id='${U(1)}';`);
sql(actor(1,'select public.read_provider_activation_queue_v1();'),{denied:true});
console.log('Scoped provider authorization rehearsal passed: queue isolation, read-only/no-scope/legacy-admin denial, distinct review/publish rights, self-review denial, scoped approval and expiry.');
