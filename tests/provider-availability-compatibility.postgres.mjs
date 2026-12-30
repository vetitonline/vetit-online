// Real PostgreSQL replay of the exact old/new FIFO helper and new eligibility
// check. Synthetic catalogue, locks and notifications; no hosted services.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const db=new URL(process.env.VETIT_PROVIDER_AVAILABILITY_TEST_DATABASE_URL||'');
assert.ok(['postgres:','postgresql:'].includes(db.protocol)&&db.hostname==='127.0.0.1'&&/^\/vetit_disposable_provider_availability_[a-z0-9_]+$/.test(db.pathname)&&!db.password&&!db.search&&!db.hash,'Dedicated empty loopback database required');
const read=p=>readFileSync(new URL('../supabase/test-project/'+p,import.meta.url),'utf8');
const old=read('appointment-lifecycle.proposal.sql');
const candidate=read('development/provider-availability-scoped-v2.proposal.sql');
const activation=read('development/provider-activation-scoped-v2.proposal.sql');
function definition(source,name){
 const i=source.search(new RegExp('create (?:or replace )?function '+name.replaceAll('.','\\.')+'\\(','i'));
 assert.ok(i>=0,name);
 const part=source.slice(i),d=part.match(/\bas (\$\w*\$)/i),end=part.indexOf(d[1]+';',d.index+d[0].length);
 assert.ok(end>0,name);return part.slice(0,end+d[1].length+1);
}
function sql(s,error){
 const p=spawnSync(process.env.VETIT_TEST_PSQL||'psql',['-X','-w','-qAt','-v','ON_ERROR_STOP=1','-d',db.toString()],{input:s,encoding:'utf8',timeout:20000});
 if(error){assert.notEqual(p.status,0,'Expected denial');assert.match(p.stderr,error);return;}
 assert.equal(p.status,0,p.stderr);return p.stdout.trim();
}
assert.equal(sql("select count(*) from information_schema.tables where table_schema in ('public','vetit_appointments','vetit_provider_activation');"),'0');
const id=(kind,n)=>"'"+kind+"0000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'";
const S=n=>id(1,n),L=n=>id(2,n),B=id(3,1),U=n=>id(4,n),W=n=>id(5,n),P=n=>id(6,n);
const preflight=candidate.slice(candidate.indexOf('do $preflight$'),candidate.indexOf('end; $preflight$;')+'end; $preflight$;'.length);
const originals=['vetit_appointments.assert_eligible','vetit_appointments.offer_slot','vetit_appointments.command','vetit_appointments.expire_offers','vetit_appointments.assert_manager','public.appointment_lifecycle_command','public.book_my_appointment','public.appointment_lifecycle_policy'];
sql(`create schema vetit_appointments;create schema vetit_provider_activation;
create table public.appointment_slots(id uuid primary key,service_listing_id uuid,status text,starts_at timestamptz,ends_at timestamptz,hold_expires_at timestamptz);
create table vetit_appointments.waitlist(id uuid primary key,service_listing_id uuid,business_id uuid,customer_profile_id uuid,status text,starts_at timestamptz,ends_at timestamptz,market_code text,created_at timestamptz);
create table vetit_appointments.policies(service_listing_id uuid primary key,policy jsonb);
create table public.markets(country_code text primary key,market_status text,currency_code char(3));
create table public.listing_markets(listing_id uuid,market_code text,availability_status text,compliance_status text);
create table public.listing_prices(id uuid primary key,listing_id uuid,market_code text,currency_code char(3),product_variant_id uuid,status text,valid_from timestamptz,valid_to timestamptz,amount_minor bigint,created_at timestamptz);
create table public.service_offerings(listing_id uuid primary key,duration_minutes integer);
create table public.service_availability_exceptions(service_listing_id uuid,is_unavailable boolean,starts_at timestamptz,ends_at timestamptz);
create table vetit_appointments.offers(id uuid default gen_random_uuid() primary key,entry_id uuid,slot_id uuid,business_id uuid,customer_profile_id uuid,expires_at timestamptz,policy_snapshot jsonb,price_minor bigint,currency_code char(3),status text default 'offered');
create table vetit_appointments.notifications(recipient_profile_id uuid,deduplication_key text,event_type text,payload jsonb);
-- Register the exact old definitions to exercise the metadata preflight; only
-- the old/new offer helper and new eligibility/window checks are invoked.
set check_function_bodies=off;
${originals.map(n=>definition(old,n)).join('\n')}
${definition(activation,'vetit_provider_activation.is_live')}
reset check_function_bodies;
revoke all on all functions in schema vetit_appointments,vetit_provider_activation from public,anon,authenticated,service_role;
revoke all on function public.appointment_lifecycle_command(jsonb),public.book_my_appointment(uuid,text),public.appointment_lifecycle_policy(uuid) from public,anon,authenticated,service_role;
grant execute on function public.appointment_lifecycle_command(jsonb),public.book_my_appointment(uuid,text) to authenticated;
grant execute on function public.appointment_lifecycle_policy(uuid) to anon,authenticated;
${preflight}`);
sql(`begin;grant execute on function vetit_appointments.offer_slot(uuid) to authenticated;${preflight}rollback;`,/Provider availability prerequisite differs: vetit_appointments.offer_slot/);
sql(`begin;alter function vetit_appointments.offer_slot(uuid) security definer;${preflight}rollback;`,/Provider availability prerequisite differs: vetit_appointments.offer_slot/);
sql(`begin;create or replace function vetit_appointments.offer_slot(p_slot_id uuid) returns void language plpgsql set search_path='' as $$begin null;end;$$;${preflight}rollback;`,/Provider availability prerequisite differs: vetit_appointments.offer_slot/);
sql(`${preflight}
-- Synthetic provider lock lets this fixture independently switch eligibility.
-- No assertion here that the full provider verification service is installed.
create table vetit_appointments.fixture_bookable(service uuid primary key,allowed boolean);
create function vetit_appointments.lock_bookable(p_service uuid) returns uuid language plpgsql set search_path='' as $$begin if not exists(select 1 from vetit_appointments.fixture_bookable where service=p_service and allowed) then raise exception 'Service unavailable.' using errcode='22023';end if;return ${B};end;$$;
${definition(candidate,'vetit_appointments.window_bookable')}
${definition(candidate,'vetit_appointments.assert_eligible')}
create function vetit_appointments.notify(p_customer uuid,p_key text,p_type text,p_payload jsonb) returns void language sql set search_path='' as $$insert into vetit_appointments.notifications values(p_customer,p_key,p_type,p_payload)$$;
insert into public.markets values ('IN','active','INR'),('GB','active','GBP');
insert into public.service_offerings values(${L(1)},30),(${L(2)},30),(${L(3)},30);
insert into vetit_appointments.fixture_bookable values(${L(1)},true),(${L(2)},false),(${L(3)},true);
insert into vetit_appointments.policies values ${[1,2,3].map(n=>`(${L(n)},'{"offerExpiryMinutes":15}')`).join(',')};
insert into public.listing_markets values ${[1,2,3].map(n=>`(${L(n)},'IN','available','approved')`).join(',')},(${L(1)},'GB','available','approved');
insert into public.listing_prices values
(${P(1)},${L(1)},'IN','INR',null,'active',now()-interval '1 day',null,129900,now()),
(${P(2)},${L(1)},'GB','GBP',null,'active',now()-interval '1 day',null,5500,now()),
(${P(3)},${L(2)},'IN','INR',null,'active',now()-interval '1 day',null,99900,now()),
(${P(4)},${L(3)},'IN','INR',null,'active',now()-interval '1 day',null,89900,now());
insert into public.appointment_slots values
${[[1,1,'available',1],[2,1,'available',2],[3,2,'available',3],[4,3,'available',4],[5,1,'booked',5],[6,1,'held',6]].map(([s,l,status,h])=>`(${S(s)},${L(l)},'${status}',now()+interval '${h} day',now()+interval '${h} day 30 minutes',null)`).join(',')};
insert into public.service_availability_exceptions select service_listing_id,true,starts_at,ends_at from public.appointment_slots where id=${S(4)};
insert into vetit_appointments.waitlist values 
${[[1,1,'GB',3],[2,1,'IN',2],[3,1,'IN',2],[4,2,'IN',1],[5,3,'IN',1],[6,1,'IN',1]].map(([w,l,market,age])=>`(${W(w)},${L(l)},${B},${U(w)},'waiting',now(),now()+interval '10 days','${market}',now()-interval '${age} days')`).join(',')};
-- Old helper selects oldest GB row, then the real India eligibility rejects it.
select vetit_appointments.offer_slot(${S(1)});`);
assert.equal(sql('select count(*) from vetit_appointments.offers;'),'0');
assert.equal(sql(`select status from public.appointment_slots where id=${S(1)};`),'available');
sql(`${definition(candidate,'vetit_appointments.offer_slot')}
revoke all on function vetit_appointments.offer_slot(uuid) from public,anon,authenticated,service_role;
select vetit_appointments.offer_slot(${S(1)});
select vetit_appointments.offer_slot(${S(1)});
select vetit_appointments.offer_slot(${S(2)});
select vetit_appointments.offer_slot(${S(3)});
select vetit_appointments.offer_slot(${S(4)});
select vetit_appointments.offer_slot(${S(5)});
select vetit_appointments.offer_slot(${S(6)});`);
assert.equal(sql(`select string_agg(entry_id::text,',' order by slot_id) from vetit_appointments.offers;`),[W(2),W(3)].map(v=>v.slice(1,-1)).join(','));
assert.equal(sql("select count(*) from vetit_appointments.offers where price_minor=129900 and currency_code='INR' and policy_snapshot->>'offerExpiryMinutes'='15' and expires_at>now() and expires_at<=now()+interval '15 minutes';"),'2');
assert.equal(sql("select count(*) from vetit_appointments.notifications where event_type='slot_offered';"),'2');
assert.equal(sql(`select string_agg(status,',' order by id) from vetit_appointments.waitlist;`),'waiting,offered,offered,waiting,waiting,waiting');
assert.equal(sql(`select string_agg(status,',' order by id) from public.appointment_slots;`),'held,held,available,available,booked,held');
assert.equal(sql("select count(*) from vetit_appointments.offers o join public.appointment_slots s on s.id=o.slot_id and s.hold_expires_at=o.expires_at;"),'2');
assert.equal(sql("select has_function_privilege('authenticated','vetit_appointments.offer_slot(uuid)','execute')::int;"),'0');
console.log('Provider availability FIFO rehearsal passed: exact predecessor drift rejected; India FIFO, tie-break, duplicate call, duration exception, suspended provider, held/booked history, price, hold and notification checks passed.');
