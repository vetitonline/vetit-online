/** Opt-in REAL two-session PostgreSQL tests. NOT run in the current task.
 * Requires an explicitly approved, empty local database named vetit_disposable_*.
 * Creates test schema only there; no remote/Supabase host or automatic cleanup.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { executePostgresSql } from './appointment-postgres-runner.mjs';
import { testAppointmentOperations } from './appointment-operations.postgres.mjs';
import { verifyReturnEvidenceHandoff } from './return-evidence-handoff.postgres-cases.mjs';
const enabled = process.env.VETIT_APPOINTMENT_DB_TESTS === '1';
const fullMarketplace = process.env.VETIT_APPOINTMENT_FULL_MARKETPLACE_TESTS === '1';
const owner = '10000000-0000-4000-8000-000000000001', alice = '10000000-0000-4000-8000-000000000002', bob = '10000000-0000-4000-8000-000000000003', charlie = '10000000-0000-4000-8000-000000000004', manager = '10000000-0000-4000-8000-000000000005';
const business = '20000000-0000-4000-8000-000000000001', category = '30000000-0000-4000-8000-000000000001', service = '40000000-0000-4000-8000-000000000001';
let connection;
function target() {
  if (!enabled) throw new Error('Database tests are disabled.');
  const url = new URL(process.env.VETIT_APPOINTMENT_TEST_DATABASE_URL || '');
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['localhost','127.0.0.1','[::1]'].includes(url.hostname)
    || !/^\/vetit_disposable_[a-z0-9_]+$/.test(url.pathname) || url.search || url.hash || url.password) throw new Error('Only a named, empty, local disposable database without embedded credentials is permitted.');
  return url.toString();
}
async function sql(source) {
  return executePostgresSql(source, { connection, executable: process.env.VETIT_TEST_PSQL || 'psql' });
}
async function command(actor,input) {
  const body = JSON.stringify(input).replaceAll("'","''");
  const result = await sql(`set role authenticated; set request.jwt.claim.sub = '${actor}'; select public.appointment_lifecycle_command('${body}'::jsonb);`);
  return JSON.parse(result);
}
const fixtures = `
  insert into auth.users(id) values ('${owner}'),('${alice}'),('${bob}'),('${charlie}'),('${manager}');
  insert into public.businesses(id,display_name,verification_status) values ('${business}','Disposable clinic','verified');
  insert into public.business_memberships(business_id,profile_id,member_role) values ('${business}','${owner}','owner'),('${business}','${manager}','catalog_manager');
  insert into public.categories(id,name,slug,kind) values ('${category}','Disposable appointments','disposable-appointments','service');
  insert into public.markets(country_code,currency_code,market_status) values ('IN','INR','active');
  insert into public.listings(id,business_id,category_id,kind,title,slug,moderation_status) values ('${service}','${business}','${category}','service','Disposable consultation','disposable-consultation','published');
  insert into public.service_offerings(listing_id,appointment_required,duration_minutes) values ('${service}',true,30);
  insert into public.listing_markets(listing_id,market_code,availability_status,compliance_status) values ('${service}','IN','available','approved');
  insert into public.listing_prices(listing_id,market_code,currency_code,amount_minor) values ('${service}','IN','INR',25000);
`;
const returnCategory='d1000000-0000-4000-8000-000000000001',returnProduct='d1000000-0000-4000-8000-000000000002',returnVariant='d1000000-0000-4000-8000-000000000003';
const stockForeignBusiness='d7800000-0000-4000-8000-000000000001',stockForeignListing='d7800000-0000-4000-8000-000000000002',stockForeignVariant='d7800000-0000-4000-8000-000000000003',stockInactiveVariant='d7800000-0000-4000-8000-000000000004';
const policyCategory='d1000000-0000-4000-8000-000000000091',policyListing='d1000000-0000-4000-8000-000000000092',policyVariant='d1000000-0000-4000-8000-000000000093';
const returnCatalogueFixture=`
 insert into public.categories(id,name,slug,kind) values ('${policyCategory}','Disposable release category','bird-housing','product');
 insert into public.listings(id,business_id,category_id,kind,title,slug,moderation_status) values ('${policyListing}','${business}','${policyCategory}','product','Disposable disclosure product','disposable-release-product','published');
 insert into public.product_variants(id,listing_id,seller_sku) values ('${policyVariant}','${policyListing}','DISCLOSURE-TEST');
 insert into public.listing_markets(listing_id,market_code,availability_status,compliance_status) values ('${policyListing}','IN','available','approved');

 insert into public.categories(id,name,slug,kind) values ('${returnCategory}','Disposable return products','disposable-return-products','product');
 insert into public.listings(id,business_id,category_id,kind,title,slug,moderation_status) values ('${returnProduct}','${business}','${returnCategory}','product','Disposable return product','disposable-return-product','draft');
 insert into public.product_variants(id,listing_id,seller_sku) values ('${returnVariant}','${returnProduct}','RETURN-TEST');
 insert into public.businesses(id,display_name,verification_status) values ('${stockForeignBusiness}','Other disposable stock shop','verified');
 insert into public.listings(id,business_id,category_id,kind,title,slug,moderation_status) values ('${stockForeignListing}','${stockForeignBusiness}','${returnCategory}','product','Other disposable stock product','other-disposable-stock-product','draft');
 insert into public.product_variants(id,listing_id,seller_sku,active_status) values ('${stockForeignVariant}','${stockForeignListing}','FOREIGN-STOCK-TEST',true),('${stockInactiveVariant}','${stockForeignListing}','INACTIVE-STOCK-TEST',false);
`;
const favouriteProduct='d5000000-0000-4000-8000-000000000001',favouriteProvider='d5000000-0000-4000-8000-000000000002';
const reviewService='d5000000-0000-4000-8000-000000000003';
const favouriteFixture=`
 insert into public.businesses(id,display_name,verification_status) values ('${favouriteProvider}','Disposable saved provider','verified');
 insert into public.provider_profiles(business_id,provider_type,credential_verification_status,published_status) values ('${favouriteProvider}','veterinary_clinic','verified','published');
 insert into public.listings(id,business_id,category_id,kind,title,slug,moderation_status) values ('${favouriteProduct}','${business}','${returnCategory}','product','Disposable saved product','disposable-saved-product','published');
 insert into public.listing_markets(listing_id,market_code,availability_status,compliance_status) values ('${favouriteProduct}','IN','available','approved');
 insert into public.listings(id,business_id,category_id,kind,title,slug,moderation_status) values ('${reviewService}','${favouriteProvider}','${category}','service','Disposable review service','disposable-review-service','published');
 insert into public.service_offerings(listing_id,appointment_required,duration_minutes) values ('${reviewService}',true,30);
 insert into public.listing_markets(listing_id,market_code,availability_status,compliance_status) values ('${reviewService}','IN','available','approved');
 insert into public.favourites(profile_id,listing_id) values ('${bob}','${returnProduct}');
`;
const expiryService='40000000-0000-4000-8000-000000000002';
const expiryFixtures=`
  insert into public.listings(id,business_id,category_id,kind,title,slug,moderation_status) values ('${expiryService}','${business}','${category}','service','Expiry fixture','expiry-fixture','published');
  insert into public.service_offerings(listing_id,appointment_required,duration_minutes) values ('${expiryService}',true,30);
  insert into public.listing_markets(listing_id,market_code,availability_status,compliance_status) values ('${expiryService}','IN','available','approved');
  insert into public.listing_prices(listing_id,market_code,currency_code,amount_minor) values ('${expiryService}','IN','INR',25000);
`;
test('appointment lifecycle: isolated PostgreSQL transactions, FIFO, security and payment review', { skip: !enabled }, async t => {
  connection = target();
  // Do not create roles outside this database or overwrite an existing schema.
  assert.equal(await sql("select count(*) from pg_roles where rolname in ('anon','authenticated','service_role');"),'3','Dedicated test cluster must already have API roles.');
  assert.equal(await sql("select count(*) from information_schema.tables where table_schema in ('public','auth','vetit_appointments');"),'0','Refusing a nonempty database.');
  await sql(`create schema auth; create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}', phone text, email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
    grant usage on schema auth to anon,authenticated,service_role;
    grant execute on function auth.uid(),auth.jwt() to anon,authenticated,service_role;`);
  if (fullMarketplace) {
    // Minimal local SQL compatibility shim; this does not emulate Storage delivery.
    await sql(`create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,owner uuid);
      alter table storage.objects enable row level security;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select (string_to_array($1,'/'))[1:array_length(string_to_array($1,'/'),1)-1] $$;
      grant usage on schema storage to anon,authenticated,service_role;
      grant select,insert,update,delete on storage.objects to authenticated; grant select on storage.objects to anon;`);
  }
  const files = fullMarketplace ? [
    'test-project/20261009000000_vetit_marketplace_baseline.sql',
    'migrations/20261008092024_vetit_seller_backend_foundation.sql',
    'migrations/20261008210707_vetit_seller_security_hardening.sql',
    'test-project/20261009010000_business_private_fields.sql',
    'test-project/development/20261205104935_test_catalogue_anon_membership_policy_dependencies.sql',
    'test-project/20261009100000_vetit_buyer_cart_inventory_fulfilment.sql',
    'test-project/20261009110000_vetit_service_booking_transaction.sql',
    'test-project/appointment-lifecycle.proposal.sql',
  ] : ['test-project/20261009000000_vetit_marketplace_baseline.sql','test-project/20261009110000_vetit_service_booking_transaction.sql','test-project/appointment-lifecycle.proposal.sql'];
  for (const file of files) {
    const source=await readFile(new URL(`../supabase/${file}`,import.meta.url),'utf8');
    if(fullMarketplace && file.endsWith('appointment-lifecycle.proposal.sql')) {
      // Fail safely before accepting ambiguous legacy capacity; all DDL rolls back.
      await assert.rejects(()=>sql(`begin;
        insert into public.appointment_slots(service_listing_id,starts_at,ends_at) values
        ('${service}',now()+interval '50 days',now()+interval '50 days 30 minutes'),
        ('${expiryService}',now()+interval '50 days',now()+interval '50 days 30 minutes');
        ${source}`),/Reconcile legacy overlapping provider resources/);
      assert.equal(await sql("select count(*) from information_schema.columns where table_schema='public' and table_name='appointment_slots' and column_name='lifecycle_resource_key';"),'0');
    }
    await sql(source);
    if(fullMarketplace && file.endsWith('vetit_marketplace_baseline.sql')) {
      // Fixtures precede seller write guards; do not weaken those guards for tests.
      await sql(fixtures+expiryFixtures+returnCatalogueFixture+favouriteFixture+`
        insert into public.appointment_slots(id,service_listing_id,starts_at,ends_at,status) values
        ('50000000-0000-4000-8000-000000000001','${service}',now()+interval '40 days',now()+interval '40 days 30 minutes','booked');
        insert into public.bookings(id,customer_profile_id,provider_business_id,service_listing_id,appointment_slot_id,requested_start,requested_end,price_minor,currency_code,cancellation_policy_snapshot)
        select '60000000-0000-4000-8000-000000000001','${alice}','${business}','${service}',id,starts_at,ends_at,25000,'INR','Legacy terms require provider review' from public.appointment_slots where id='50000000-0000-4000-8000-000000000001';
      `);
    }
  }
  if(!fullMarketplace) await sql(fixtures);
  if(fullMarketplace) await sql(await readFile(new URL('../supabase/test-project/appointment-finance-review.proposal.sql',import.meta.url),'utf8'));
  if(fullMarketplace) await t.test('legacy terms remain unchanged, customers fail closed and provider cancellation preserves history',async()=>{
    const bookingId='60000000-0000-4000-8000-000000000001';
    assert.equal(await sql(`select cancellation_policy_snapshot || ':' || (lifecycle_policy_snapshot is null)::text from public.bookings where id='${bookingId}';`),'Legacy terms require provider review:true');
    await assert.rejects(()=>command(alice,{action:'cancel',bookingId}),/policy|required/i);
    await command(owner,{action:'cancel',bookingId,providerCancellation:true});
    assert.equal(await sql(`select status || ':' || (appointment_slot_id is null)::text from public.bookings where id='${bookingId}';`),'cancelled:true');
  });
  let offset = 3;
  async function slot(resourceKey='default', listingId=service, days=offset++) {
    const startsAt = new Date(Date.now() + days * 86400000).toISOString(), endsAt = new Date(Date.parse(startsAt)+1800000).toISOString();
    const result = await command(owner,{ action:'scheduleSlot',serviceListingId:listingId,startsAt,endsAt,resourceKey });
    return { id:result.slotId, startsAt, endsAt };
  }
  await t.test('two real concurrent sessions claim one slot: one winner and one conflict',async()=>{
    const s=await slot();
    const results=await Promise.allSettled([alice,bob].map(actor=>command(actor,{ action:'book',slotId:s.id })));
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(await sql(`select count(*) from public.bookings where appointment_slot_id = '${s.id}';`),'1');
  });
  await t.test('separate daycare places can share a start; overlapping times for the same resource are rejected',async()=>{
    const first=await slot('place_1');
    const second=await command(owner,{action:'scheduleSlot',serviceListingId:service,startsAt:first.startsAt,endsAt:first.endsAt,resourceKey:'place_2'});
    assert.notEqual(second.slotId,first.id);
    await assert.rejects(()=>command(owner,{action:'scheduleSlot',serviceListingId:service,startsAt:new Date(Date.parse(first.startsAt)+1000).toISOString(),endsAt:first.endsAt,resourceKey:'place_1'}));
    await Promise.all([command(alice,{action:'book',slotId:first.id}),command(bob,{action:'book',slotId:second.slotId})]);
    assert.equal(await sql(`select count(*) from public.bookings where appointment_slot_id in ('${first.id}','${second.slotId}');`),'2');
  });
  await t.test('cancellation releases capacity, preserves history and requests rather than executes a refund',async()=>{
    const s=await slot(); const {bookingId}=await command(alice,{action:'book',slotId:s.id});
    await sql(`insert into public.payments(booking_id,customer_profile_id,provider,status,amount_minor,currency_code) values ('${bookingId}','${alice}','disposable','captured',25000,'INR');`);
    await command(alice,{action:'cancel',bookingId}); await command(alice,{action:'cancel',bookingId});
    assert.equal(await sql(`select status || ':' || (appointment_slot_id is null)::text from public.bookings where id='${bookingId}';`),'cancelled:true');
    assert.equal(await sql(`select refund_minor || ':' || status from vetit_appointments.refund_requests where booking_id='${bookingId}';`),'25000:review_required');
    assert.equal(await sql(`select status from public.payments where booking_id='${bookingId}';`),'captured');
    assert.equal(await sql(`select count(*) from vetit_appointments.events where booking_id='${bookingId}' and event_type='cancelled';`),'1');
    const replacement=await command(bob,{action:'book',slotId:s.id}); assert.notEqual(replacement.bookingId,bookingId);
  });
  if(fullMarketplace) await t.test('appointment finance rejects ambiguous records, preserves cancellation and restricts staff review',async()=>{
    const dashboard=async actor=>JSON.parse(await sql(`set role authenticated; set request.jwt.claim.sub='${actor}'; select public.appointment_lifecycle_dashboard(null);`));
    const queue=async (claims,args='null,null')=>JSON.parse(await sql(`set role authenticated; set request.jwt.claim.sub='${alice}'; set request.jwt.claims='${JSON.stringify(claims)}'; select public.vetit_admin_appointment_finance_queue(${args});`));
    const created=[];
    for(const records of [
      [[alice,25000,'INR'],[alice,25000,'INR']],
      [[bob,25000,'INR']],
      [[alice,25000,'USD']],
      [[alice,30000,'INR']],
    ]){
      const s=await slot(), {bookingId}=await command(alice,{action:'book',slotId:s.id});created.push(bookingId);
      for(const [who,amount,currency] of records)await sql(`insert into public.payments(booking_id,customer_profile_id,provider,status,amount_minor,currency_code) values ('${bookingId}','${who}','disposable','captured',${amount},'${currency}');`);
      await command(alice,{action:'cancel',bookingId});
      assert.equal(await sql(`select status from public.appointment_slots where id='${s.id}';`),'available');
      assert.equal(await sql(`select action||':'||status||':'||refund_minor from vetit_appointments.refund_requests where booking_id='${bookingId}';`),'review:review_required:0');
      assert.equal(await sql(`select count(*) from public.payments where booking_id='${bookingId}' and status='captured';`),String(records.length));
      const own=await dashboard(alice),finance=own.finance.find(r=>r.bookingId===bookingId);
      assert.equal(finance.paymentState,'review_required');assert.equal(finance.amountMinor,null);assert.equal(finance.refund.requestedMinor,null);assert.equal(finance.reviewRequired,true);
      assert.ok(!own.payments.some(r=>r.booking_id===bookingId));
      assert.ok(!(await dashboard(bob)).finance.some(r=>r.bookingId===bookingId));
    }
    // Late-arriving capture cannot turn an earlier no-payment cancellation into settled funds.
    const lateSlot=await slot(), {bookingId:late}=await command(alice,{action:'book',slotId:lateSlot.id});
    await command(alice,{action:'cancel',bookingId:late});
    await sql(`insert into public.payments(booking_id,customer_profile_id,provider,status,amount_minor,currency_code) values ('${late}','${alice}','disposable','captured',25000,'INR');`);
    const lateRecord=(await dashboard(alice)).finance.find(r=>r.bookingId===late);
    assert.equal(lateRecord.refund.action,'review');assert.equal(lateRecord.refund.requestedMinor,null);assert.equal(lateRecord.reviewRequired,true);
    const scope={app_metadata:{vetit_admin:true}};
    assert.equal((await queue({})).state,'restricted');
    assert.equal((await queue({user_metadata:{vetit_admin:true}})).state,'restricted');
    const page=await queue(scope);assert.equal(page.state,'available');
    for(const id of created)assert.equal(page.rows.find(r=>r.bookingId===id)?.paymentState,'review_required');
    const paid=page.rows.find(r=>r.paymentState==='captured'&&r.refund.action==='refund');
    assert.equal(paid.refund.requestedMinor,25000);assert.equal(paid.refund.status,'review_required');
    assert.ok(!JSON.stringify(page).includes('customer_profile_id'));assert.ok(!JSON.stringify(page).includes('provider_payment_reference'));
    const last=page.rows.at(-1);
    assert.equal((await queue(scope,`'${last.requestedAt}','${last.bookingId}'`)).rows.length,0);
    assert.equal((await queue(scope,`null,'${last.bookingId}'`)).state,'invalid_request');
    await assert.rejects(()=>sql("set role anon; select public.vetit_admin_appointment_finance_queue(null,null);"));
    await assert.rejects(()=>sql("set role vetit_appointment_finance_reader; select provider_payment_reference from public.payments;"));
    await assert.rejects(()=>sql("set role vetit_appointment_finance_reader; update public.payments set status='refunded';"));
  });
  if(fullMarketplace) await t.test('signed appointment capture uses exact intent, independent evidence and atomic booking lock',async()=>{
    const {createAppointmentCaptureRehearsal}=await import('../src/lib/payments/appointment-capture.server.js');
    const {createHmac}=await import('node:crypto');
    const {Pool}=await import('pg');
    await sql(await readFile(new URL('../supabase/test-project/appointment-payment-capture.proposal.sql',import.meta.url),'utf8'));
    const pool=new Pool({connectionString:connection,max:4});
    const configuration={environment:'test',accountId:'acc_Rehearsal',secret:'disposable-synthetic-secret'};
    const scope={provider:'razorpay',environment:'test',accountId:configuration.accountId};
    const payments=new Map();
    const lookup={
      appointmentOrder:async(id,receipt)=>({...scope,id,receipt,status:'created',currency:'INR',amountMinor:25000,paidMinor:0,dueMinor:25000,attempts:0}),
      payment:async id=>payments.get(id)
    };
    const adapter=createAppointmentCaptureRehearsal({enabled:true,databaseMode:'disposable-test',configuration,pool,lookup});
    const dashboard=async actor=>JSON.parse(await sql(`set role authenticated; set request.jwt.claim.sub='${actor}'; select public.appointment_lifecycle_dashboard(null);`));
    const delivery=(order,payment,amount,event)=>{
      payments.set(payment,{...scope,id:payment,orderId:order,amountMinor:amount,currency:'INR',status:'captured',captured:true,amountRefundedMinor:0});
      const rawBody=Buffer.from(JSON.stringify({entity:'event',account_id:scope.accountId,event:'payment.captured',created_at:1760000000,payload:{payment:{entity:{entity:'payment',id:payment,order_id:order,amount,currency:'INR',status:'captured',captured:true}}}}));
      return {rawBody,signature:createHmac('sha256',configuration.secret).update(rawBody).digest('hex'),eventId:event};
    };
    async function booking(){
      const s=await slot(), {bookingId}=await command(alice,{action:'book',slotId:s.id});
      return {bookingId,customerId:alice,revision:1,slotId:s.id};
    }
    async function bind(b,order){
      const prepared=await adapter.prepare(b);assert.equal(prepared.state,'prepared');
      assert.equal((await adapter.bind({intentId:prepared.intentId,providerOrderId:order})).state,'bound');
      return prepared;
    }
    try{
      const b=await booking();
      assert.equal((await adapter.prepare({...b,customerId:bob})).state,'review_required');
      assert.equal((await adapter.prepare({...b,revision:2})).state,'review_required');
      const results=await Promise.all([adapter.prepare(b),adapter.prepare(b)]);
      assert.deepEqual(results.map(r=>r.state).sort(),['existing_intent','prepared']);
      assert.equal(results[0].intentId,results[1].intentId);assert.match(results[0].receipt,/^va_[a-f0-9]{32}$/);
      const args={intentId:results[0].intentId,providerOrderId:'order_AppointmentOne'};
      assert.equal((await adapter.bind(args)).state,'bound');assert.equal((await adapter.bind(args)).state,'already_bound');
      assert.equal((await adapter.bind({...args,providerOrderId:'order_Another'})).state,'review_required');
      const captured=delivery(args.providerOrderId,'pay_AppointmentOne',25000,'evt_AppointmentOne');
      const outcomes=await Promise.all([adapter.recordCapture(captured),adapter.recordCapture(captured)]);
      assert.deepEqual(outcomes.map(r=>r.state).sort(),['already_recorded','capture_recorded']);
      assert.equal((await adapter.recordCapture({...captured,eventId:'evt_ReplayDifferentId'})).state,'already_recorded');
      assert.equal(await sql(`select count(*) from public.payments where booking_id='${b.bookingId}';`),'1');
      assert.equal(await sql(`select status from public.bookings where id='${b.bookingId}';`),'requested');
      assert.equal(await sql(`select count(*) from vetit_appointments.capture_observations where booking_id='${b.bookingId}';`),'1');
      let own=(await dashboard(alice)).finance.find(x=>x.bookingId===b.bookingId);
      assert.equal(own.paymentState,'captured');assert.equal(own.amountMinor,25000);assert.equal(own.reviewRequired,false);
      assert.ok(!(await dashboard(bob)).finance.some(x=>x.bookingId===b.bookingId));
      await command(alice,{action:'cancel',bookingId:b.bookingId});
      assert.equal(await sql(`select refund_minor||':'||status from vetit_appointments.refund_requests where booking_id='${b.bookingId}';`),'25000:review_required');
      assert.equal(await sql(`select status from public.payments where booking_id='${b.bookingId}';`),'captured');

      const late=await booking();await bind(late,'order_AppointmentLate');
      await command(alice,{action:'cancel',bookingId:late.bookingId});
      assert.equal((await adapter.recordCapture(delivery('order_AppointmentLate','pay_AppointmentLate',25000,'evt_AppointmentLate'))).state,'capture_recorded');
      own=(await dashboard(alice)).finance.find(x=>x.bookingId===late.bookingId);
      assert.equal(own.paymentState,'captured');assert.equal(own.refund.requestedMinor,null);assert.equal(own.reviewRequired,true);
      assert.equal(await sql(`select status from public.bookings where id='${late.bookingId}';`),'cancelled');
      assert.equal(await sql(`select status from public.appointment_slots where id='${late.slotId}';`),'available');

      const conflicting=await booking();await bind(conflicting,'order_AppointmentConflict');
      const wrong=delivery('order_AppointmentConflict','pay_WrongAmount',24000,'evt_AppointmentConflict');
      assert.equal((await adapter.recordCapture(wrong)).state,'review_required');
      assert.equal(await sql(`select reason from vetit_appointments.capture_observations where booking_id='${conflicting.bookingId}';`),'amount_mismatch');
      assert.equal(await sql(`select count(*) from public.payments where booking_id='${conflicting.bookingId}';`),'0');
      own=(await dashboard(alice)).finance.find(x=>x.bookingId===conflicting.bookingId);
      assert.equal(own.paymentState,'review_required');assert.equal(own.refund,null);assert.equal(own.amountMinor,null);
      const page=JSON.parse(await sql(`set role authenticated; set request.jwt.claim.sub='${alice}'; set request.jwt.claims='{"app_metadata":{"vetit_admin":true}}'; select public.vetit_admin_appointment_finance_queue(null,null);`));
      assert.equal(page.rows.find(x=>x.bookingId===conflicting.bookingId)?.paymentState,'review_required');
      assert.ok(!JSON.stringify(page).includes('pay_WrongAmount'));
      // Same unsigned event ID, different signed body cannot be acknowledged.
      assert.equal((await adapter.recordCapture(delivery(args.providerOrderId,'pay_SecondCapture',25000,'evt_AppointmentOne'))).state,'event_conflict');
      assert.equal((await adapter.recordCapture(delivery(args.providerOrderId,'pay_SecondCapture',25000,'evt_AppointmentSecond'))).state,'review_required');
      assert.equal(await sql(`select count(*) from public.payments where booking_id='${b.bookingId}';`),'1');
      assert.equal((await dashboard(alice)).finance.find(x=>x.bookingId===b.bookingId).paymentState,'review_required');
      assert.equal((await adapter.recordCapture(delivery('order_Unknown','pay_Unknown',25000,'evt_Unknown'))).state,'unknown_binding');
      for(const role of ['anon','authenticated','service_role'])await assert.rejects(()=>sql(`set role ${role}; select vetit_appointments.prepare_payment_intent('${b.bookingId}','${alice}',1,'acc_Rehearsal');`));
      await assert.rejects(()=>sql('set role vetit_appointment_payment_worker; select * from vetit_appointments.capture_observations;'));
      await assert.rejects(()=>sql("set role vetit_appointment_payment_worker; update public.payments set status='refunded';"));
      await assert.rejects(()=>sql('set role vetit_appointment_finance_reader; select payment_id from vetit_appointments.capture_observations;'));
    }finally{await pool.end();}
  });
  if(fullMarketplace) await t.test('appointment refund ledger verifies exact full and partial evidence without issuing money or restoring capacity',async()=>{
    const {createAppointmentCaptureRehearsal}=await import('../src/lib/payments/appointment-capture.server.js');
    const {createAppointmentRefundRehearsal}=await import('../src/lib/payments/appointment-refund.server.js');
    const {INITIAL_APPOINTMENT_POLICY}=await import('../src/lib/services/appointment-lifecycle.js');
    const {projectAppointmentFinance,normalizeAppointmentFinanceQueue}=await import('../src/lib/services/appointment-finance.js');
    const {createHmac}=await import('node:crypto'),{Pool}=await import('pg');
    await sql(await readFile(new URL('../supabase/test-project/appointment-refund-evidence.proposal.sql',import.meta.url),'utf8'));
    const pool=new Pool({connectionString:connection,max:4});
    const configuration={environment:'test',accountId:'acc_RefundRehearsal',secret:'disposable-refund-secret'},scope={provider:'razorpay',environment:'test',accountId:configuration.accountId};
    const payments=new Map(),refunds=new Map();
    const lookup={appointmentOrder:async(id,receipt)=>({...scope,id,receipt,status:'created',currency:'INR',amountMinor:25000,paidMinor:0,dueMinor:25000,attempts:0}),
      payment:async id=>payments.get(id),refund:async(payment,id)=>refunds.get(id)};
    const capture=createAppointmentCaptureRehearsal({enabled:true,databaseMode:'disposable-test',configuration,pool,lookup});
    const adapter=createAppointmentRefundRehearsal({enabled:true,databaseMode:'disposable-test',configuration,reviewerPool:pool,workerPool:pool,lookup});
    const signed=(event,entity,eventId)=>{
      const rawBody=Buffer.from(JSON.stringify({entity:'event',account_id:scope.accountId,event,created_at:1760000001,payload:{[entity.entity]:{entity}}}));
      return {rawBody,signature:createHmac('sha256',configuration.secret).update(rawBody).digest('hex'),eventId};
    };
    async function current(b,actor=alice){
      const data=JSON.parse(await sql(`set role authenticated; set request.jwt.claim.sub='${actor}'; select public.appointment_lifecycle_dashboard(null);`));
      const booking=data.bookings.find(x=>x.id===b.bookingId);return booking?projectAppointmentFinance(data,booking):null;
    }
    async function setup(name,basisPoints=10000){
      if(basisPoints!==10000)await command(owner,{action:'setPolicy',serviceListingId:service,policy:{...INITIAL_APPOINTMENT_POLICY,refundBasisPoints:basisPoints}});
      let s,b;try{s=await slot();b=await command(alice,{action:'book',slotId:s.id});}
      finally{if(basisPoints!==10000)await command(owner,{action:'setPolicy',serviceListingId:service,policy:INITIAL_APPOINTMENT_POLICY});}
      const orderId='order_Refund'+name,paymentId='pay_Refund'+name,refundId='rfnd_Refund'+name,amountMinor=Math.floor(25000*basisPoints/10000);
      const prepared=await capture.prepare({bookingId:b.bookingId,customerId:alice,revision:1});
      assert.equal(prepared.state,'prepared');assert.equal((await capture.bind({intentId:prepared.intentId,providerOrderId:orderId})).state,'bound');
      payments.set(paymentId,{...scope,id:paymentId,orderId,currency:'INR',amountMinor:25000,amountRefundedMinor:0,status:'captured',captured:true});
      assert.equal((await capture.recordCapture(signed('payment.captured',{entity:'payment',id:paymentId,order_id:orderId,amount:25000,currency:'INR',status:'captured',captured:true},'evt_Capture'+name))).state,'capture_recorded');
      await command(alice,{action:'cancel',bookingId:b.bookingId});
      assert.equal(await sql(`select refund_minor from vetit_appointments.refund_requests where booking_id='${b.bookingId}';`),String(amountMinor));
      return {bookingId:b.bookingId,revision:2,reviewerId:owner,amountMinor,paymentId,refundId,slotId:s.id,name};
    }
    const bind=async(b,intentId)=>{
      refunds.set(b.refundId,{...scope,id:b.refundId,paymentId:b.paymentId,amountMinor:b.amountMinor,currency:'INR',status:'pending'});
      return adapter.bind({intentId,paymentId:b.paymentId,providerRefundId:b.refundId});
    };
    function processed(b,aggregate=b.amountMinor,refundId=b.refundId,amount=b.amountMinor,event='evt_Refund'+b.name){
      refunds.set(refundId,{...scope,id:refundId,paymentId:b.paymentId,currency:'INR',amountMinor:amount,status:'processed'});
      payments.set(b.paymentId,{...payments.get(b.paymentId),amountRefundedMinor:aggregate,status:aggregate===25000?'refunded':'captured'});
      return signed('refund.processed',{entity:'refund',id:refundId,payment_id:b.paymentId,amount,currency:'INR',status:'processed'},event);
    }
    try{
      const full=await setup('Full');
      assert.equal((await adapter.reserve({...full,amountMinor:24000})).state,'review_required');
      assert.equal((await adapter.reserve({...full,revision:1})).state,'review_required');
      const prepared=await Promise.all([adapter.reserve(full),adapter.reserve(full)]);
      assert.deepEqual(prepared.map(x=>x.state).sort(),['existing_intent','reserved']);assert.equal(prepared[0].intentId,prepared[1].intentId);
      assert.equal((await bind(full,prepared[0].intentId)).state,'bound');assert.equal((await bind(full,prepared[0].intentId)).state,'already_bound');
      const fullEvent=processed(full);
      const outcomes=await Promise.all([adapter.recordRefund(fullEvent),adapter.recordRefund(fullEvent)]);
      assert.deepEqual(outcomes.map(x=>x.state).sort(),['already_recorded','refund_recorded']);
      assert.equal((await adapter.recordRefund({...fullEvent,eventId:'evt_FullReplay'})).state,'already_recorded');
      assert.equal(await sql(`select status from public.payments where booking_id='${full.bookingId}';`),'refunded');
      assert.equal(await sql(`select status from vetit_appointments.refund_requests where booking_id='${full.bookingId}';`),'completed');
      assert.equal(await sql(`select count(*) from vetit_appointments.refund_observations where booking_id='${full.bookingId}';`),'1');
      assert.equal(await sql(`select status from public.bookings where id='${full.bookingId}';`),'cancelled');
      assert.equal(await sql(`select status from public.appointment_slots where id='${full.slotId}';`),'available');
      let view=await current(full);assert.deepEqual(view.providerRefund,{status:'processed',amountMinor:25000});assert.equal(view.reviewRequired,false);assert.equal(await current(full,bob),null);
      const partial=await setup('Partial',5000),reservation=await adapter.reserve(partial);
      assert.equal(reservation.state,'reserved');assert.equal((await bind(partial,reservation.intentId)).state,'bound');
      const partialEvent=processed(partial);
      assert.equal((await adapter.recordRefund(partialEvent)).state,'refund_recorded');
      assert.equal(await sql(`select status from public.payments where booking_id='${partial.bookingId}';`),'captured');
      view=await current(partial);assert.deepEqual(view.providerRefund,{status:'processed',amountMinor:12500});assert.equal(view.refund.retainedMinor,12500);
      // A later unknown refund/changed aggregate invalidates an otherwise
      // recorded partial refund display, but never overwrites the evidence.
      const additional=processed(partial,14500,'rfnd_Additional',2000,'evt_Additional');
      assert.equal((await adapter.recordRefund(additional)).state,'review_required');
      assert.equal((await adapter.recordRefund(partialEvent)).state,'review_required');
      view=await current(partial);assert.equal(view.paymentState,'review_required');assert.equal(view.providerRefund,undefined);
      assert.equal(await sql(`select count(*) from vetit_appointments.refund_observations where booking_id='${partial.bookingId}' and disposition='recorded';`),'1');

      const mismatch=await setup('Mismatch'),mr=await adapter.reserve(mismatch);assert.equal((await bind(mismatch,mr.intentId)).state,'bound');
      assert.equal((await adapter.recordRefund(processed(mismatch,20000))).state,'review_required');
      assert.equal(await sql(`select reason from vetit_appointments.refund_observations where booking_id='${mismatch.bookingId}';`),'aggregate_mismatch');
      assert.equal(await sql(`select status from vetit_appointments.refund_requests where booking_id='${mismatch.bookingId}';`),'review_required');
      assert.equal(await sql(`select status from public.payments where booking_id='${mismatch.bookingId}';`),'captured');
      assert.equal((await current(mismatch)).paymentState,'review_required');
      // The same signed notification at a later matching aggregate cannot
      // resolve an earlier discrepancy without explicit reviewed resolution.
      assert.equal((await adapter.recordRefund(processed(mismatch,25000))).state,'review_required');
      assert.equal(await sql(`select count(*) from vetit_appointments.refund_observations where booking_id='${mismatch.bookingId}' and disposition='recorded';`),'0');

      const unknown=await setup('Unknown');
      assert.equal((await adapter.recordRefund(processed(unknown))).state,'review_required');
      assert.equal((await adapter.reserve(unknown)).state,'review_required');
      assert.equal(await sql(`select status from vetit_appointments.refund_requests where booking_id='${unknown.bookingId}';`),'review_required');
      assert.equal(await sql(`select reason from vetit_appointments.refund_observations where booking_id='${unknown.bookingId}';`),'unknown_binding');
      const raw=JSON.parse(await sql(`set role authenticated; set request.jwt.claim.sub='${alice}'; set request.jwt.claims='{"app_metadata":{"vetit_admin":true}}'; select public.vetit_admin_appointment_finance_queue(null,null);`));
      const page=normalizeAppointmentFinanceQueue(raw);assert.equal(page.rows.find(x=>x.bookingId===full.bookingId)?.providerRefund?.amountMinor,25000);
      assert.equal(page.rows.find(x=>x.bookingId===unknown.bookingId)?.paymentState,'review_required');assert.ok(!JSON.stringify(raw).includes(unknown.refundId));
      for(const role of ['anon','authenticated','service_role','vetit_appointment_refund_worker'])await assert.rejects(()=>sql(`set role ${role}; select vetit_appointments.reserve_refund_intent('${full.bookingId}',2,'${owner}','acc_RefundRehearsal',25000);`));
      await assert.rejects(()=>sql(`set role vetit_appointment_refund_reviewer; select vetit_appointments.bind_refund_evidence('${prepared[0].intentId}','acc_RefundRehearsal','${full.paymentId}','${full.refundId}',25000);`));
      await assert.rejects(()=>sql('set role vetit_appointment_refund_worker; select * from vetit_appointments.refund_observations;'));
      await assert.rejects(()=>sql("set role vetit_appointment_refund_worker; update public.payments set status='refunded';"));
      await assert.rejects(()=>sql('set role vetit_appointment_finance_reader; select provider_refund_id from vetit_appointments.refund_observations;'));
    }finally{await pool.end();}
  });
  if(fullMarketplace) await t.test('appointment event inbox commits signed intake, atomic evidence and notices, lease recovery and unknown-order review',async()=>{
    const {createAppointmentCaptureRehearsal}=await import('../src/lib/payments/appointment-capture.server.js');
    const {createAppointmentRefundRehearsal}=await import('../src/lib/payments/appointment-refund.server.js');
    const {createAppointmentPaymentInbox}=await import('../src/lib/payments/appointment-payment-inbox.server.js');
    const {projectAppointmentFinance,normalizeAppointmentFinanceQueue}=await import('../src/lib/services/appointment-finance.js');
    const {createHmac}=await import('node:crypto'),{Pool}=await import('pg');
    await sql(await readFile(new URL('../supabase/test-project/appointment-payment-inbox.proposal.sql',import.meta.url),'utf8'));
    const pool=new Pool({connectionString:connection,max:5});
    const configuration={environment:'test',accountId:'acc_InboxRehearsal',secret:'synthetic-inbox-rehearsal-secret'},scope={provider:'razorpay',environment:'test',accountId:configuration.accountId};
    const payments=new Map(),refunds=new Map(),orders=new Map();let failPayment=false;
    const lookup={
     appointmentOrder:async(id,receipt)=>({...scope,id,receipt,status:'created',currency:'INR',amountMinor:25000,paidMinor:0,dueMinor:25000,attempts:0}),
     payment:async id=>{if(failPayment)throw Error('synthetic temporary outage');return payments.get(id);},
     refund:async(payment,id)=>refunds.get(id),appointmentOrderCandidate:async id=>orders.get(id)??null
    };
    const capture=createAppointmentCaptureRehearsal({enabled:true,databaseMode:'disposable-test',configuration,pool,lookup});
    const refund=createAppointmentRefundRehearsal({enabled:true,databaseMode:'disposable-test',configuration,reviewerPool:pool,workerPool:pool,lookup});
    const inbox=createAppointmentPaymentInbox({enabled:true,databaseMode:'disposable-test',configuration,intakePool:pool,workerPool:pool,lookup});
    function signed(event,entity,eventId){
      const rawBody=Buffer.from(JSON.stringify({entity:'event',account_id:scope.accountId,event,created_at:1760000002,payload:{[entity.entity]:{entity}}}));
      return {rawBody,signature:createHmac('sha256',configuration.secret).update(rawBody).digest('hex'),eventId};
    }
    async function setup(name,bound=true){
      const s=await slot(),b=await command(alice,{action:'book',slotId:s.id});
      const orderId='order_Inbox'+name,paymentId='pay_Inbox'+name;
      const prepared=await capture.prepare({bookingId:b.bookingId,customerId:alice,revision:1});assert.equal(prepared.state,'prepared');
      if(bound)assert.equal((await capture.bind({intentId:prepared.intentId,providerOrderId:orderId})).state,'bound');
      payments.set(paymentId,{...scope,id:paymentId,orderId,currency:'INR',amountMinor:25000,amountRefundedMinor:0,status:'captured',captured:true});
      orders.set(orderId,{...scope,id:orderId,receipt:prepared.receipt,currency:'INR',amountMinor:25000,paidMinor:25000,dueMinor:0,attempts:1,status:'paid'});
      const delivery=signed('payment.captured',{entity:'payment',id:paymentId,order_id:orderId,status:'captured',captured:true,amount:25000,currency:'INR',email:'private@example.invalid'},'evt_Inbox'+name);
      return {bookingId:b.bookingId,slotId:s.id,orderId,paymentId,intentId:prepared.intentId,delivery};
    }
    async function view(b){
      const raw=JSON.parse(await sql(`set role authenticated; set request.jwt.claim.sub='${alice}'; select public.appointment_lifecycle_dashboard(null);`));
      return projectAppointmentFinance(raw,raw.bookings.find(x=>x.id===b.bookingId));
    }
    async function notices(b,event){
      return sql(`select count(*) from vetit_appointments.notifications where recipient_profile_id='${alice}' and event_type='${event}' and payload->>'bookingId'='${b.bookingId}';`);
    }
    try{
      const paid=await setup('Paid');
      const both=await Promise.all([inbox.accept(paid.delivery),inbox.accept(paid.delivery)]);
      assert.deepEqual(both.map(x=>x.state).sort(),['duplicate','stored']);
      assert.equal((await inbox.accept({...paid.delivery,eventId:'evt_InboxAlias'})).state,'duplicate');
      const aliasConflict=signed('payment.captured',{entity:'payment',id:'pay_Conflicting',order_id:paid.orderId,status:'captured',captured:true,amount:25000,currency:'INR'},'evt_InboxAlias');
      await assert.rejects(()=>inbox.accept(aliasConflict));
      assert.equal(await sql(`select count(*) from vetit_appointments.payment_inbox where account_id='${scope.accountId}';`),'1');
      assert.equal(await sql(`select count(*) from vetit_appointments.payment_inbox_deliveries where account_id='${scope.accountId}';`),'2');
      assert.equal(await sql(`select count(*) from public.payments where booking_id='${paid.bookingId}';`),'0');
      const work=await Promise.all([inbox.runOne(),inbox.runOne()]);
      assert.deepEqual(work.map(x=>x.state).sort(),['idle','processed']);
      assert.equal(await sql(`select count(*) from public.payments where booking_id='${paid.bookingId}';`),'1');
      assert.equal(await notices(paid,'payment_recorded'),'1');
      assert.equal(await sql(`select count(*) from vetit_appointments.notification_outbox o join vetit_appointments.notifications n on n.id=o.notification_id where n.event_type='payment_recorded' and n.payload->>'bookingId'='${paid.bookingId}' and o.status<>'disabled';`),'0');
      assert.equal(await sql(`select status from public.bookings where id='${paid.bookingId}';`),'requested');
      assert.equal((await inbox.accept(paid.delivery)).state,'duplicate');assert.equal((await inbox.runOne()).state,'idle');

      await command(alice,{action:'cancel',bookingId:paid.bookingId});
      const reservation=await refund.reserve({bookingId:paid.bookingId,revision:2,reviewerId:owner,amountMinor:25000});assert.equal(reservation.state,'reserved');
      const refundId='rfnd_InboxPaid';refunds.set(refundId,{...scope,id:refundId,paymentId:paid.paymentId,currency:'INR',amountMinor:25000,status:'pending'});
      assert.equal((await refund.bind({intentId:reservation.intentId,paymentId:paid.paymentId,providerRefundId:refundId})).state,'bound');
      refunds.set(refundId,{...refunds.get(refundId),status:'processed'});payments.set(paid.paymentId,{...payments.get(paid.paymentId),amountRefundedMinor:25000,status:'refunded'});
      const refundEvent=signed('refund.processed',{entity:'refund',id:refundId,payment_id:paid.paymentId,status:'processed',amount:25000,currency:'INR'},'evt_InboxRefund');
      assert.equal((await inbox.accept(refundEvent)).state,'stored');assert.deepEqual(await inbox.runOne(),{state:'processed',outcome:'refund_recorded'});
      assert.equal((await view(paid)).providerRefund.amountMinor,25000);assert.equal(await notices(paid,'refund_processed_recorded'),'1');
      assert.equal(await sql(`select status from public.appointment_slots where id='${paid.slotId}';`),'available');
      assert.equal((await inbox.accept(refundEvent)).state,'duplicate');assert.equal((await inbox.runOne()).state,'idle');

      const unbound=await setup('Unbound',false);
      await inbox.accept(unbound.delivery);assert.deepEqual(await inbox.runOne(),{state:'review_required',outcome:'unbound_intent'});
      assert.equal((await view(unbound)).paymentState,'review_required');
      assert.equal(await sql(`select count(*) from public.payments where booking_id='${unbound.bookingId}';`),'0');
      assert.equal(await sql(`select count(*) from vetit_appointments.payment_bindings where intent_id='${unbound.intentId}';`),'0');
      assert.equal(await notices(unbound,'payment_recorded'),'0');

      const otherOrder='order_UnmatchedInbox',otherPay='pay_UnmatchedInbox';
      payments.set(otherPay,{...scope,id:otherPay,orderId:otherOrder,currency:'INR',amountMinor:25000,amountRefundedMinor:0,status:'captured',captured:true});
      const unmatched=signed('payment.captured',{entity:'payment',id:otherPay,order_id:otherOrder,status:'captured',captured:true,amount:25000,currency:'INR'},'evt_UnmatchedInbox');
      await inbox.accept(unmatched);assert.deepEqual(await inbox.runOne(),{state:'review_required',outcome:'unknown_binding'});
      assert.equal(await sql(`select (booking_id is null)::text from vetit_appointments.payment_inbox where first_event_id='evt_UnmatchedInbox';`),'true');

      const transient=await setup('Transient');await inbox.accept(transient.delivery);
      failPayment=true;assert.deepEqual(await inbox.runOne(),{state:'pending'});failPayment=false;
      assert.equal(await sql(`select attempts||':'||work_state from vetit_appointments.payment_inbox where first_event_id='evt_InboxTransient';`),'1:pending');
      await sql("update vetit_appointments.payment_inbox set available_at=clock_timestamp()-interval '1 second' where first_event_id='evt_InboxTransient';");
      assert.deepEqual(await inbox.runOne(),{state:'processed',outcome:'capture_recorded'});assert.equal(await notices(transient,'payment_recorded'),'1');

      // Expired final lease and stale token must never apply an event.
      const abandoned=await setup('Abandoned');await inbox.accept(abandoned.delivery);
      const lease=JSON.parse(await sql(`set role vetit_appointment_inbox_worker; select vetit_appointments.claim_payment_event('${scope.accountId}');`));
      await sql(`update vetit_appointments.payment_inbox set attempts=8,lease_until=clock_timestamp()-interval '1 second' where body_digest='${lease.event.bodyDigest}';`);
      await assert.rejects(()=>sql(`set role vetit_appointment_inbox_worker; select vetit_appointments.finish_payment_event('${scope.accountId}','${lease.event.bodyDigest}','${lease.token}',${lease.attempt},null,null,null);`));
      assert.equal((await inbox.runOne()).state,'idle');
      assert.equal(await sql(`select work_state||':'||outcome from vetit_appointments.payment_inbox where first_event_id='evt_InboxAbandoned';`),'exhausted:retry_exhausted');
      assert.equal(await sql(`select count(*) from public.payments where booking_id='${abandoned.bookingId}';`),'0');
      assert.equal((await view(abandoned)).paymentState,'review_required');

      const raw=JSON.parse(await sql(`set role authenticated; set request.jwt.claim.sub='${alice}'; set request.jwt.claims='{"app_metadata":{"vetit_admin":true}}'; select public.vetit_admin_appointment_finance_queue(null,null);`));
      const page=normalizeAppointmentFinanceQueue(raw);
      assert.deepEqual(page.inbox,{awaiting:0,reviewRequired:2,exhausted:1,unlinked:1});
      assert.equal(page.rows.find(x=>x.bookingId===unbound.bookingId)?.paymentState,'review_required');
      assert.ok(!JSON.stringify(raw).includes('pay_UnmatchedInbox'));assert.ok(!JSON.stringify(raw).includes('private@example.invalid'));
      for(const role of ['anon','authenticated','service_role','vetit_appointment_inbox_intake'])await assert.rejects(()=>sql(`set role ${role}; select vetit_appointments.claim_payment_event('${scope.accountId}');`));
      await assert.rejects(()=>sql("set role vetit_appointment_inbox_worker; select vetit_appointments.store_payment_event('{}');"));
      await assert.rejects(()=>sql('set role vetit_appointment_inbox_worker; select * from vetit_appointments.payment_inbox;'));
      await assert.rejects(()=>sql('set role vetit_appointment_finance_reader; select payment_id from vetit_appointments.payment_inbox;'));
    }finally{await pool.end();}
  });
  await t.test('failed reschedule rolls back both allocations; successful move preserves identity and agreed price',async()=>{
    const original=await slot(), replacement=await slot(), busy=await slot();
    const {bookingId}=await command(alice,{action:'book',slotId:original.id}); await command(bob,{action:'book',slotId:busy.id});
    await assert.rejects(()=>command(alice,{action:'reschedule',bookingId,slotId:busy.id}));
    assert.equal(await sql(`select appointment_slot_id from public.bookings where id='${bookingId}';`),original.id);
    await command(alice,{action:'reschedule',bookingId,slotId:replacement.id});
    assert.equal(await sql(`select appointment_slot_id || ':' || price_minor from public.bookings where id='${bookingId}';`),`${replacement.id}:25000`);
    assert.equal(await sql(`select status from public.appointment_slots where id='${original.id}';`),'available');
  });
  await t.test('cancelled slot offers FIFO to one customer; another cannot book or steal the offer',async()=>{
    const s=await slot(); const {bookingId}=await command(alice,{action:'book',slotId:s.id});
    const startsAt=new Date(Date.parse(s.startsAt)-1000).toISOString(), endsAt=new Date(Date.parse(s.endsAt)+1000).toISOString();
    await command(bob,{action:'joinWaitlist',serviceListingId:service,startsAt,endsAt});
    await command(charlie,{action:'joinWaitlist',serviceListingId:service,startsAt,endsAt});
    await command(alice,{action:'cancel',bookingId});
    const offerId=await sql(`select id from vetit_appointments.offers where slot_id='${s.id}' and status='offered';`);
    assert.equal(await sql(`select customer_profile_id from vetit_appointments.offers where id='${offerId}';`),bob);
    await assert.rejects(()=>command(charlie,{action:'acceptOffer',offerId}));
    await assert.rejects(()=>command(charlie,{action:'book',slotId:s.id}));
    await command(bob,{action:'acceptOffer',offerId});
    const retry=await command(bob,{action:'acceptOffer',offerId}); assert.ok(retry.bookingId);
    assert.equal(await sql(`select count(*) from public.bookings where appointment_slot_id='${s.id}';`),'1');
  });
  await t.test('concurrent rescheduling uses booking revisions so only one move can succeed',async()=>{
    const original=await slot(), first=await slot(), second=await slot();
    const {bookingId}=await command(alice,{action:'book',slotId:original.id});
    const results=await Promise.allSettled([first,second].map(s=>command(alice,{action:'reschedule',bookingId,slotId:s.id,expectedRevision:1})));
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(await sql(`select lifecycle_revision from public.bookings where id='${bookingId}';`),'2');
    assert.equal(await sql(`select count(*) from public.appointment_slots where id in ('${first.id}','${second.id}') and status='booked';`),'1');
  });
  await t.test('expiry worker rotates to the next waiting customer and disabled outbox never sends',async()=>{
    // Isolate this queue from all earlier active waiting-list entries.
    if(!fullMarketplace) await sql(expiryFixtures);
    const s=await slot('expiry_place',expiryService); const {bookingId}=await command(alice,{action:'book',slotId:s.id});
    const startsAt=s.startsAt, endsAt=s.endsAt;
    await command(bob,{action:'joinWaitlist',serviceListingId:expiryService,startsAt,endsAt}); await command(charlie,{action:'joinWaitlist',serviceListingId:expiryService,startsAt,endsAt});
    await command(alice,{action:'cancel',bookingId});
    await sql(`update vetit_appointments.offers set expires_at=now()-interval '1 second' where slot_id='${s.id}' and status='offered'; select public.appointment_lifecycle_tick();`);
    assert.equal(await sql(`select customer_profile_id from vetit_appointments.offers where slot_id='${s.id}' and status='offered';`),charlie);
    assert.equal(await sql("select count(*) from vetit_appointments.notification_outbox where status <> 'disabled';"),'0');
  });
  await t.test('provider/customer role overlap requires authorised provider mode',async()=>{
    const own=await slot('owner_overlap',service,0.04);
    const {bookingId}=await command(owner,{action:'book',slotId:own.id});
    await assert.rejects(()=>command(owner,{action:'cancel',bookingId}));
    await command(owner,{action:'cancel',bookingId,providerCancellation:true});
    assert.equal(await sql(`select status from public.appointment_slots where id='${own.id}';`),'cancelled');
    for(const actor of [alice,manager]) {
      const ownSlot=await slot(actor===alice?'customer_overlap':'catalog_overlap',service,0.05);
      const booking=await command(actor,{action:'book',slotId:ownSlot.id});
      await assert.rejects(()=>command(actor,{action:'cancel',bookingId:booking.bookingId,providerCancellation:true}));
      assert.equal(await sql(`select status from public.bookings where id='${booking.bookingId}';`),'requested');
    }
  });
  await t.test('shared resource conflicts across services and reopening roll back safely',async()=>{
    const otherService='40000000-0000-4000-8000-000000000002';
    const existing=await slot('shared_clinician');
    await assert.rejects(()=>command(owner,{action:'scheduleSlot',serviceListingId:otherService,startsAt:existing.startsAt,endsAt:existing.endsAt,resourceKey:'shared_clinician'}));
    await command(owner,{action:'blockSlot',slotId:existing.id});
    const replacement=await command(owner,{action:'scheduleSlot',serviceListingId:otherService,startsAt:existing.startsAt,endsAt:existing.endsAt,resourceKey:'shared_clinician'});
    await assert.rejects(()=>command(owner,{action:'reopenSlot',slotId:existing.id}));
    assert.equal(await sql(`select status from public.appointment_slots where id='${existing.id}';`),'cancelled');
    assert.equal(await sql(`select status from public.appointment_slots where id='${replacement.slotId}';`),'available');
  });
  await t.test('customers and catalogue managers cannot manage schedules, other histories, or lifecycle ledgers',async()=>{
    const startsAt=new Date(Date.now()+20*86400000).toISOString(),endsAt=new Date(Date.parse(startsAt)+1800000).toISOString();
    for(const actor of [alice,manager]) {
      await assert.rejects(()=>command(actor,{action:'scheduleSlot',serviceListingId:service,startsAt,endsAt}));
      await assert.rejects(()=>sql(`set role authenticated; set request.jwt.claim.sub='${actor}'; select public.appointment_lifecycle_dashboard('${business}');`));
    }
    await assert.rejects(()=>sql(`set role authenticated; set request.jwt.claim.sub='${alice}'; select * from vetit_appointments.offers;`));
    await assert.rejects(()=>sql(`set role authenticated; select public.appointment_lifecycle_tick();`));
  });
  if(fullMarketplace) await t.test('community pilot: verified accounts, private review, safe reports and withdrawal',async()=>{
    await sql(await readFile(new URL('../supabase/test-project/community-pilot.proposal.sql',import.meta.url),'utf8'));
    await sql(`update auth.users set email_confirmed_at=now() where id in ('${owner}','${alice}','${bob}','${manager}');`);
    const rpc=async(actor,fn,input,claims={})=>JSON.parse(await sql(`set role authenticated; set request.jwt.claim.sub = '${actor}'; set request.jwt.claims = '${JSON.stringify(claims).replaceAll("'","''")}'; select public.vetit_community_${fn}('${JSON.stringify(input).replaceAll("'","''")}'::jsonb);`));
    const staff={app_metadata:{vetit_admin:true}}, fakeStaff={user_metadata:{vetit_admin:true}};
    const read=(actor,view='feed',extra={},claims={})=>rpc(actor,'read',{view,...extra},claims);
    const cmd=(actor,input,claims={})=>rpc(actor,'command',input,claims);
    const post={action:'submit',clientRequestId:'90000000-0000-4000-8000-000000000001',parentId:null,species:'livestock',topic:'products',title:'Cattle bedding experience',body:'We tried clean bedding and found it easy to manage.',relationship:'member',guidelinesAccepted:true};
    assert.equal((await read(charlie)).state,'verification_required');
    assert.equal((await read(alice,'feed',{},{is_anonymous:true})).state,'verification_required');
    assert.equal((await cmd(charlie,post)).state,'verification_required');
    assert.equal((await read(alice,'admin',{},fakeStaff)).state,'restricted');
    await assert.rejects(()=>sql("set role anon; select public.vetit_community_read('{}');"),/permission denied/);
    await assert.rejects(()=>sql("set role authenticated; select * from vetit_community.entries;"),/permission denied/);
    assert.equal((await cmd(alice,{...post,body:'Please contact me at example@example.com'})).state,'invalid_request');
    const submitted=await cmd(alice,post);assert.equal(submitted.state,'submitted');assert.equal(submitted.status,'pending');
    assert.equal((await cmd(alice,post)).entryId,submitted.entryId);
    assert.equal((await cmd(alice,{...post,body:'A different submission with the same identifier.'})).state,'conflict');
    assert.equal((await read(bob)).rows.length,0);
    assert.equal((await read(alice,'mine')).rows[0].status,'pending');
    assert.equal((await read(owner,'admin',{},staff)).rows[0].openReports,0);
    const review={action:'moderate',entryId:submitted.entryId,expectedRevision:1,expectedReports:0,decision:'approve',reason:'suitable'};
    assert.equal((await cmd(alice,review,staff)).state,'restricted');
    assert.equal((await cmd(bob,review,fakeStaff)).state,'not_found');
    assert.equal((await cmd(owner,review,staff)).status,'published');
    const visible=(await read(bob,'feed',{species:'livestock'})).rows[0];
    assert.equal(visible.id,submitted.entryId);assert.equal(visible.own,false);assert.equal(visible.authorId,undefined);assert.equal(visible.reportReasons,undefined);
    assert.equal((await read(bob,'feed',{species:'dogs'})).rows.length,0);
    const reply={...post,clientRequestId:'90000000-0000-4000-8000-000000000002',parentId:submitted.entryId,title:null,body:'Thanks for explaining your experience with the bedding.',relationship:'seller_provider'};
    assert.equal((await cmd(bob,{...reply,species:'dogs'})).state,'not_found');
    const replyReceipt=await cmd(bob,reply);assert.equal(replyReceipt.status,'pending');
    assert.equal((await read(alice,'thread',{thread:submitted.entryId})).rows.length,0);
    assert.equal((await cmd(owner,{...review,entryId:replyReceipt.entryId},staff)).status,'published');
    assert.equal((await read(alice,'thread',{thread:submitted.entryId})).rows[0].relationship,'seller_provider');
    // A block hides both sides' public content, not staff evidence or own history.
    const block={action:'block',entryId:replyReceipt.entryId};
    assert.equal((await cmd(charlie,block)).state,'verification_required');
    assert.equal((await cmd(bob,block)).state,'invalid_request');
    await assert.rejects(()=>sql("set role authenticated; select * from vetit_community.member_blocks;"),/permission denied/);
    await assert.rejects(()=>sql("set role service_role; select * from vetit_community.member_blocks;"),/permission denied/);
    const [blocked,repeated]=await Promise.all([cmd(alice,block),cmd(alice,block)]);
    assert.deepEqual([blocked.state,repeated.state].sort(),['already_blocked','blocked']);
    assert.equal(blocked.blockId,repeated.blockId);
    assert.equal((await read(alice,'thread',{thread:submitted.entryId})).rows.length,0);
    assert.equal((await read(bob)).rows.length,0);
    assert.equal((await read(bob,'thread',{thread:submitted.entryId})).state,'not_found');
    assert.equal((await cmd(bob,{...reply,clientRequestId:'90000000-0000-4000-8000-000000000009'})).state,'not_found');
    assert.equal((await read(bob,'mine')).rows[0].id,replyReceipt.entryId);
    assert.equal((await read(manager,'thread',{thread:submitted.entryId})).rows[0].id,replyReceipt.entryId);
    const blockedList=await read(alice,'blocked');
    assert.deepEqual(blockedList.rows,[]);assert.equal(blockedList.blocks.length,1);
    assert.equal(blockedList.blocks[0].id,blocked.blockId);
    assert.deepEqual(Object.keys(blockedList.blocks[0]).sort(),['createdAt','id','title']);
    assert.equal((await read(bob,'blocked')).blocks.length,0);
    assert.equal((await cmd(bob,{action:'unblock',blockId:blocked.blockId})).state,'not_found');
    const hiddenSource={...post,clientRequestId:'90000000-0000-4000-8000-000000000008',title:'Unpublished example'};
    const pendingBob=await cmd(bob,hiddenSource);
    assert.equal((await cmd(alice,{action:'block',entryId:pendingBob.entryId})).state,'not_found');
    assert.equal((await read(alice,'admin',{},staff)).rows.some(x=>x.id===pendingBob.entryId),true);
    assert.equal((await cmd(alice,{...review,entryId:pendingBob.entryId},staff)).state,'moderated');
    assert.equal((await cmd(alice,{action:'unblock',blockId:blocked.blockId})).state,'unblocked');
    assert.equal((await cmd(alice,{action:'unblock',blockId:blocked.blockId})).state,'not_found');
    assert.equal((await read(alice,'blocked')).blocks.length,0);
    assert.equal((await read(bob)).rows.some(x=>x.id===submitted.entryId),true);
    assert.equal((await read(alice,'thread',{thread:submitted.entryId})).rows[0].id,replyReceipt.entryId);
    const blockedFromPost=await cmd(alice,{action:'block',entryId:pendingBob.entryId});
    assert.equal(blockedFromPost.state,'blocked');
    assert.equal((await read(alice)).rows.some(x=>x.id===pendingBob.entryId),false);
    assert.equal((await read(alice,'blocked')).blocks[0].title,'Unpublished example');
    assert.equal((await cmd(alice,{action:'unblock',blockId:blockedFromPost.blockId})).state,'unblocked');
    await cmd(bob,{action:'withdraw',entryId:pendingBob.entryId,expectedRevision:2});
    const report={action:'report',entryId:submitted.entryId,reason:'animal_welfare'};
    assert.equal((await cmd(bob,report)).state,'reported');
    assert.equal((await cmd(bob,report)).state,'already_reported');
    assert.equal((await read(bob)).rows.length,0);
    assert.equal((await read(bob,'thread',{thread:submitted.entryId})).state,'not_found');
    const queue=(await read(owner,'admin',{},staff)).rows[0];assert.equal(queue.openReports,1);assert.deepEqual(queue.reportReasons,['animal_welfare']);
    const hide={...review,expectedRevision:2,expectedReports:1,decision:'hide',reason:'animal_welfare'};
    assert.equal((await cmd(owner,{...hide,expectedReports:0},staff)).state,'conflict');
    assert.equal((await cmd(owner,hide,staff)).status,'hidden');
    assert.equal((await read(alice,'thread',{thread:submitted.entryId})).state,'not_found');
    assert.equal((await cmd(bob,{action:'withdraw',entryId:replyReceipt.entryId,expectedRevision:2})).status,'withdrawn');
    assert.equal((await read(bob,'mine')).rows[0].status,'withdrawn');
    for(let i=3;i<=6;i++)assert.equal((await cmd(alice,{...post,clientRequestId:'90000000-0000-4000-8000-00000000000'+i})).state,'submitted');
    assert.equal((await cmd(alice,{...post,clientRequestId:'90000000-0000-4000-8000-000000000007'})).state,'quota');
  });
  if(fullMarketplace) await t.test('item return intake: exact delivered allocation, race, private staff triage and no commerce mutation',async()=>{
    await sql(await readFile(new URL('../supabase/test-project/customer-item-return-intake.proposal.sql',import.meta.url),'utf8'));
    const order='d2000000-0000-4000-8000-000000000001',foreign='d2000000-0000-4000-8000-000000000002';
    const item='d3000000-0000-4000-8000-000000000001',bad='d3000000-0000-4000-8000-000000000002',foreignItem='d3000000-0000-4000-8000-000000000003';
    const delivered='d4000000-0000-4000-8000-000000000001',packed='d4000000-0000-4000-8000-000000000002',foreignParcel='d4000000-0000-4000-8000-000000000003';
    await sql(`begin;
      insert into public.orders(id,customer_profile_id,market_code,order_status,currency_code,subtotal_minor,total_minor,delivery_address_snapshot) values
       ('${order}','${alice}','IN','processing','INR',4000,4000,'{"address":"PRIVATE_RETURN_ADDRESS"}'),
       ('${foreign}','${bob}','IN','fulfilled','INR',1000,1000,'{"address":"PRIVATE_FOREIGN_ADDRESS"}');
      insert into public.order_items(id,order_id,listing_id,business_id,product_variant_id,title_snapshot,quantity,unit_price_minor,currency_code) values
       ('${item}','${order}','${returnProduct}','${business}','${returnVariant}','Bedding',3,1000,'INR'),
       ('${bad}','${order}','${returnProduct}','${business}','${returnVariant}','Another item',1,1000,'INR'),
       ('${foreignItem}','${foreign}','${returnProduct}','${business}','${returnVariant}','Foreign item',1,1000,'INR');
      insert into public.fulfilments(id,order_id,business_id,status,shipped_at,delivered_at) values
       ('${delivered}','${order}','${business}','delivered',now()-interval '2 days',now()-interval '1 day'),
       ('${packed}','${order}','${business}','packed',null,null),
       ('${foreignParcel}','${foreign}','${business}','delivered',now()-interval '2 days',now()-interval '1 day');
      insert into public.fulfilment_items(fulfilment_id,order_item_id,quantity_shipped) values
       ('${delivered}','${item}',2),('${packed}','${item}',1),('${foreignParcel}','${bad}',1),('${foreignParcel}','${foreignItem}',1);
      commit;
    `);
    const rpc=async(actor,fn,args,claims={})=>JSON.parse(await sql(`set role authenticated; set request.jwt.claim.sub='${actor}';set request.jwt.claims='${JSON.stringify(claims)}';select public.${fn}(${args});`));
    const administrator={app_metadata:{vetit_admin:true}},fake={user_metadata:{vetit_admin:true}};
    const read=(actor,id=order,claims={})=>rpc(actor,'vetit_buyer_return_intakes',"'"+id+"'",claims);
    const send=(actor,id=order,line=item,quantity=2,reason='damaged')=>rpc(actor,'vetit_request_item_return',`'${id}','${line}',${quantity},'${reason}'`);
    const queue=(actor,claims={})=>rpc(actor,'vetit_return_intake_queue','',claims);
    const review=(actor,request,disposition='refer_for_return_validation',claims=administrator,line=item)=>rpc(actor,'vetit_review_item_return',`'${order}','${line}','${request}','${disposition}'`,claims);
    const before=await read(alice);assert.deepEqual(before.rows.map(r=>r.recordedDeliveredQuantity),[2,0]);
    assert.equal((await read(bob)).state,'not_found');assert.equal((await read(alice,foreign)).state,'not_found');
    assert.equal((await read(alice,order,{is_anonymous:true})).state,'not_found');
    assert.equal((await read(owner,order,administrator)).state,'not_found');
    assert.equal((await send(alice,order,item,3)).state,'not_available');
    assert.equal((await send(alice,order,bad,1)).state,'not_available');
    assert.equal((await send(alice,foreign,foreignItem,1)).state,'not_found');
    assert.equal((await send(bob)).state,'not_found');
    assert.equal((await send(alice,order,item,0)).state,'invalid_request');
    const [first,retry]=await Promise.all([send(alice),send(alice)]);assert.equal(first.state,'requested');assert.deepEqual(first,retry);
    assert.equal((await send(alice,order,item,1)).state,'conflict');
    assert.equal((await send(alice,order,item,2,'other')).state,'conflict');
    assert.equal((await read(alice)).rows[0].request.requestId,first.requestId);
    assert.equal((await queue(alice)).state,'restricted');assert.equal((await queue(owner,fake)).state,'restricted');
    const staffQueue=await queue(owner,administrator);assert.equal(staffQueue.rows.length,1);assert.equal(staffQueue.rows[0].recordedDeliveredQuantity,2);
    assert.doesNotMatch(JSON.stringify(staffQueue),/PRIVATE_RETURN_ADDRESS|customer_profile_id|reviewer_profile_id/);
    assert.equal((await review(alice,first.requestId)).state,'not_found');
    assert.equal((await review(bob,first.requestId,'refer_for_return_validation',fake)).state,'restricted');
    assert.equal((await review(owner,first.requestId,'refer_for_return_validation',administrator,bad)).state,'not_found');
    assert.equal((await review(owner,first.requestId,'approve_refund')).state,'invalid_request');
    const [reviewed,reviewRetry]=await Promise.all([review(owner,first.requestId),review(owner,first.requestId)]);
    assert.equal(reviewed.state,'reviewed');assert.deepEqual(reviewed,reviewRetry);assert.equal((await read(alice)).rows[0].request.review.disposition,'refer_for_return_validation');
    assert.equal((await review(owner,first.requestId,'support_review')).state,'conflict');
    assert.equal(await sql(`select order_status from public.orders where id='${order}'`),'processing');
    assert.equal(await sql(`select status from public.fulfilments where id='${delivered}'`),'delivered');
    assert.equal(await sql(`select count(*) from public.payments where order_id='${order}'`),'0');
    assert.equal(await sql(`select count(*) from public.inventory_movements where related_order_item_id='${item}'`),'0');
    await assert.rejects(()=>sql("set role authenticated;select * from vetit_return_intake.requests"),/permission denied/);
    await assert.rejects(()=>sql("set role anon;select public.vetit_buyer_return_intakes('"+order+"')"),/permission denied/);
    await assert.rejects(()=>sql("set role vetit_return_intake_runtime;update public.orders set order_status='refunded'"),/permission denied/);
    await assert.rejects(()=>sql("set role vetit_return_intake_runtime;update vetit_return_intake.reviews set disposition='support_review'"),/permission denied/);
    // Test-only decision extension: durable, policy-referenced and independent of money/stock.
    await sql(await readFile(new URL('../supabase/test-project/customer-return-decision.proposal.sql',import.meta.url),'utf8'));
    const decide=(actor,r,reason='policy_eligible',patch={},claims=administrator)=>{
      const a={order:r.orderId,item:r.orderItemId,request:r.requestId,expectedActor:actor,qty:r.quantity,expectedReason:r.reason,reviewedAt:r.review?.reviewedAt??'2026-12-26T10:00:00Z',reason,policy:'INDIA-TEST-V1',confirmed:true,...patch};
      return rpc(actor,'vetit_decide_item_return',`'${a.order}','${a.item}','${a.request}','${a.expectedActor}',${a.qty},'${a.expectedReason}','${a.reviewedAt}','${a.reason}','${a.policy}',${a.confirmed}`,claims);
    };
    const ready=(await read(alice)).rows[0].request;
    assert.equal((await decide(alice,ready)).state,'not_found');
    assert.equal((await decide(owner,ready,'policy_eligible',{},fake)).state,'restricted');
    assert.equal((await decide(owner,ready,'policy_eligible',{}, {...administrator,is_anonymous:true})).state,'restricted');
    assert.equal((await decide(owner,ready,'policy_eligible',{expectedActor:bob})).state,'restricted');
    assert.equal((await decide(owner,ready,'policy_eligible',{item:bad})).state,'not_found');
    assert.equal((await decide(owner,ready,'policy_eligible',{qty:1})).state,'conflict');
    assert.equal((await decide(owner,ready,'policy_eligible',{reviewedAt:'2026-01-01T00:00:00Z'})).state,'conflict');
    assert.equal((await decide(owner,ready,'policy_eligible',{confirmed:false})).state,'invalid_request');
    assert.equal((await decide(owner,ready,'policy_eligible',{policy:'invalid policy!'})).state,'invalid_request');
    assert.equal((await decide(owner,ready,'approve_refund')).state,'invalid_request');
    await sql(`update public.fulfilments set delivered_at=null where id='${delivered}'`);
    assert.equal((await decide(owner,ready)).state,'not_available');
    assert.equal((await read(alice)).rows[0].request.decision,undefined);
    await sql(`update public.fulfilments set delivered_at=now()-interval '1 day' where id='${delivered}'`);
    const [approval,approvalRetry]=await Promise.all([decide(owner,ready),decide(owner,ready)]);
    assert.equal(approval.state,'decided');assert.deepEqual(approval,approvalRetry);
    assert.equal(approval.decision.outcome,'arrange_return');assert.equal((await decide(owner,ready,'policy_ineligible')).state,'conflict');
    assert.equal((await decide(owner,ready,'policy_eligible',{policy:'INDIA-TEST-V2'})).state,'conflict');
    const observed=(await read(alice)).rows[0].request;
    assert.deepEqual(observed.decision,approval.decision);
    assert.doesNotMatch(JSON.stringify(observed),/INDIA-TEST-V1|decision_actor_id|policyReference|decisionPolicyReference/);
    const staffDecision=(await queue(owner,administrator)).rows.find(r=>r.requestId===ready.requestId);
    assert.equal(staffDecision.decisionPolicyReference,'INDIA-TEST-V1');
    assert.equal((await read(bob)).state,'not_found');
    const second=await send(bob,foreign,foreignItem,1,'wrong_item');
    assert.equal(second.state,'requested');assert.equal((await decide(owner,second,'policy_ineligible')).state,'not_available');
    await rpc(owner,'vetit_review_item_return',`'${foreign}','${foreignItem}','${second.requestId}','refer_for_return_validation'`,administrator);
    const secondReady=(await read(bob,foreign)).rows[0].request;
    const race=await Promise.all([decide(owner,secondReady,'policy_ineligible'),decide(owner,secondReady,'previously_resolved')]);
    assert.equal(race.filter(r=>r.state==='decided').length,1);assert.equal(race.filter(r=>r.state==='conflict').length,1);
    const declined=(await read(bob,foreign)).rows[0].request.decision;assert.equal(declined.outcome,'declined');
    assert.equal(await sql('select count(*) from vetit_return_intake.decisions'),'2');
    assert.equal(await sql(`select order_status from public.orders where id='${order}'`),'processing');
    assert.equal(await sql(`select count(*) from public.payments where order_id in ('${order}','${foreign}')`),'0');
    assert.equal(await sql(`select count(*) from public.inventory_movements where related_order_item_id in ('${item}','${foreignItem}')`),'0');
    await assert.rejects(()=>sql("set role authenticated;select * from vetit_return_intake.decisions"),/permission denied/);
    await assert.rejects(()=>sql("set role vetit_return_intake_runtime;update vetit_return_intake.decisions set reason='policy_ineligible'"),/permission denied/);
    await assert.rejects(()=>sql("set role anon;select public.vetit_decide_item_return(null,null,null,null,null,null,null,null,null,false)"),/permission denied/);
    // Staff-recorded instructions and physical inspection, never a payment or stock change.
    await sql(await readFile(new URL('../supabase/test-project/customer-return-progress.proposal.sql',import.meta.url),'utf8'));
    const progress=(actor,r,stage='arrange',patch={},claims=administrator)=>{
      const a={order:r.orderId,item:r.orderItemId,request:r.requestId,expectedActor:actor,qty:r.quantity,expectedAt:(stage==='arrange'?r.decision?.decidedAt:r.arrangement?.recordedAt)??'2026-12-26T10:00:00Z',stage,detail:stage==='arrange'?'collection_instructions':'do_not_restock',reference:stage==='arrange'?'RETURN-INSTRUCTIONS-1':'RETURN-INSPECTION-1',policy:stage==='arrange'?'INDIA-TEST-V1':'INSPECTION-TEST-V1',confirmed:true,...patch};
      return rpc(actor,'vetit_record_return_progress',`'${a.order}','${a.item}','${a.request}','${a.expectedActor}',${a.qty},'${a.expectedAt}','${a.stage}','${a.detail}','${a.reference}','${a.policy}',${a.confirmed}`,claims);
    };
    assert.equal((await progress(alice,observed)).state,'not_found');
    assert.equal((await progress(owner,observed,'arrange',{},fake)).state,'restricted');
    assert.equal((await progress(owner,observed,'arrange',{}, {...administrator,is_anonymous:true})).state,'restricted');
    assert.equal((await progress(owner,observed,'arrange',{expectedActor:bob})).state,'restricted');
    assert.equal((await progress(owner,observed,'arrange',{item:bad})).state,'not_found');
    assert.equal((await progress(owner,observed,'arrange',{qty:1})).state,'conflict');
    assert.equal((await progress(owner,observed,'arrange',{expectedAt:'2026-01-01T00:00:00Z'})).state,'conflict');
    assert.equal((await progress(owner,observed,'arrange',{policy:'INDIA-TEST-V2'})).state,'conflict');
    assert.equal((await progress(owner,observed,'arrange',{detail:'carrier_collected'})).state,'invalid_request');
    assert.equal((await progress(owner,observed,'inspect')).state,'not_available');
    assert.equal((await progress(owner,(await read(bob,foreign)).rows[0].request)).state,'not_available');
    await sql(`update public.fulfilments set delivered_at=null where id='${delivered}'`);
    assert.equal((await progress(owner,observed)).state,'not_available');
    await sql(`update public.fulfilments set delivered_at=now()-interval '1 day' where id='${delivered}'`);
    const arrangedRace=await Promise.all([progress(owner,observed),progress(owner,observed)]);
    assert.equal(arrangedRace[0].state,'recorded');assert.deepEqual(arrangedRace[0],arrangedRace[1]);
    const arranged=(await read(alice)).rows[0].request;
    assert.equal(arranged.arrangement.method,'collection_instructions');
    assert.equal((await progress(owner,observed,'arrange',{reference:'OTHER-INSTRUCTIONS'})).state,'conflict');
    assert.doesNotMatch(JSON.stringify(arranged),/RETURN-INSTRUCTIONS-1|instructionReference|staff_actor_id/);
    assert.equal((await progress(owner,arranged,'inspect',{qty:1})).state,'conflict');
    assert.equal((await progress(owner,arranged,'inspect',{expectedAt:observed.decision.decidedAt})).state,'conflict');
    assert.equal((await progress(owner,arranged,'inspect',{confirmed:false})).state,'invalid_request');
    await sql(`update public.fulfilments set delivered_at=null where id='${delivered}'`);
    assert.equal((await progress(owner,arranged,'inspect')).state,'not_available');
    await sql(`update public.fulfilments set delivered_at=now()-interval '1 day' where id='${delivered}'`);
    assert.equal((await progress(owner,arranged,'inspect',{detail:'routine_condition_confirmed',policy:'CM-CONDITION-TEST-V1'})).state,'invalid_request');
    const inspectedRace=await Promise.all([progress(owner,arranged,'inspect'),progress(owner,arranged,'inspect',{detail:'stock_review_candidate'})]);
    assert.equal(inspectedRace.filter(x=>x.state==='recorded').length,1);assert.equal(inspectedRace.filter(x=>x.state==='conflict').length,1);
    const winner=inspectedRace.find(x=>x.state==='recorded');
    assert.deepEqual(await progress(owner,arranged,'inspect',{detail:winner.inspectionDisposition}),winner);
    const inspected=(await read(alice)).rows[0].request;assert.equal(inspected.inspection.quantityReceived,2);
    assert.doesNotMatch(JSON.stringify(inspected),/RETURN-INSPECTION-1|INSPECTION-TEST-V1|inspectionDisposition|inspectionReference|staff_actor_id/);
    const staffProgress=(await queue(owner,administrator)).rows.find(r=>r.requestId===ready.requestId);
    assert.equal(staffProgress.instructionReference,'RETURN-INSTRUCTIONS-1');assert.equal(staffProgress.inspectionReference,'RETURN-INSPECTION-1');
    assert.equal(staffProgress.inspectionDisposition,winner.inspectionDisposition);
    // A second legitimate return must have its own instruction and inspection evidence.
    await sql(`delete from public.fulfilment_items where fulfilment_id='${foreignParcel}' and order_item_id='${bad}';insert into public.fulfilment_items(fulfilment_id,order_item_id,quantity_shipped) values('${delivered}','${bad}',1)`);
    const third=await send(alice,order,bad,1,'other');assert.equal(third.state,'requested');
    await review(owner,third.requestId,'refer_for_return_validation',administrator,bad);
    const thirdReady=(await read(alice)).rows.find(r=>r.orderItemId===bad).request;
    assert.equal((await decide(owner,thirdReady)).state,'decided');
    const thirdApproved=(await read(alice)).rows.find(r=>r.orderItemId===bad).request;
    assert.equal((await progress(owner,thirdApproved)).state,'conflict');
    assert.equal((await progress(owner,thirdApproved,'arrange',{reference:'RETURN-INSTRUCTIONS-3'})).state,'recorded');
    const thirdArranged=(await read(alice)).rows.find(r=>r.orderItemId===bad).request;
    assert.equal((await progress(owner,thirdArranged,'inspect')).state,'conflict');
    assert.equal(await sql('select count(*) from vetit_return_intake.arrangements'),'2');
    assert.equal(await sql('select count(*) from vetit_return_intake.inspections'),'1');
    assert.equal(await sql(`select order_status from public.orders where id='${order}'`),'processing');
    assert.equal(await sql(`select count(*) from public.payments where order_id in ('${order}','${foreign}')`),'0');
    assert.equal(await sql(`select count(*) from public.inventory_movements where related_order_item_id in ('${item}','${foreignItem}','${bad}')`),'0');
    await assert.rejects(()=>sql("set role authenticated;select * from vetit_return_intake.inspections"),/permission denied/);
    await assert.rejects(()=>sql("set role vetit_return_intake_runtime;update vetit_return_intake.inspections set disposition='stock_review_candidate'"),/permission denied/);
    await assert.rejects(()=>sql("set role anon;select public.vetit_record_return_progress(null,null,null,null,null,null,null,null,null,null,false)"),/permission denied/);
    // Current-category safety hints visible only to staff; never a purchase snapshot.
    await sql(await readFile(new URL('../supabase/test-project/customer-return-safety.proposal.sql',import.meta.url),'utf8'));
    const classified=(await queue(owner,administrator)).rows.find(r=>r.requestId===ready.requestId);
    assert.equal(classified.currentCategorySlug,'disposable-return-products');
    // Stage-specific read: exercise the existing real workflow records first.
    const stageQueue=(actor,stage,claims=administrator,afterAt=null,afterId=null)=>rpc(actor,'vetit_return_intake_queue_stage',`${stage===null?'null':"'"+stage+"'"},${afterAt?"'"+afterAt+"'":'null'},${afterId?"'"+afterId+"'":'null'}`,claims);
    for(const [stage,request] of [['inspected',first.requestId],['declined',second.requestId],['awaiting_inspection',third.requestId]]){
      const result=await stageQueue(owner,stage);assert.equal(result.stage,stage);assert.deepEqual(result.rows.map(r=>r.requestId),[request]);
      assert.equal(result.more,false);assert.equal((await stageQueue(owner,stage,administrator,result.rows[0].requestedAt,request)).rows.length,0);
    }
    assert.equal((await stageQueue(alice,'inspected',{})).state,'restricted');
    assert.equal((await stageQueue(owner,'inspected',fake)).state,'restricted');
    assert.equal((await stageQueue(owner,'inspected',{...administrator,is_anonymous:true})).state,'restricted');
    for(const invalid of [null,'all','refund_ready'])assert.equal((await stageQueue(owner,invalid)).state,'invalid_request');
    assert.equal((await stageQueue(owner,'inspected',administrator,classified.requestedAt)).state,'invalid_request');
    await assert.rejects(()=>sql("set role anon;select public.vetit_return_intake_queue_stage('inspected',null,null)"),/permission denied/);
    await sql(await readFile(new URL('../supabase/test-project/customer-return-workload.proposal.sql',import.meta.url),'utf8'));
    const workload=(actor,claims=administrator)=>rpc(actor,'vetit_return_intake_workload','',claims);
    const beforeWorkload=await workload(owner);
    assert.equal(beforeWorkload.state,'available');assert.equal(beforeWorkload.total,3);
    assert.deepEqual(Object.fromEntries(beforeWorkload.stages.map(r=>[r.stage,r.count])),{awaiting_review:0,support_review:0,awaiting_decision:0,awaiting_instructions:0,awaiting_inspection:1,inspected:1,declined:1});
    assert.ok(beforeWorkload.stages.every(r=>r.ownCount===0&&(r.count?typeof r.oldestRequestedAt==='string':r.oldestRequestedAt===null)));
    assert.equal((await workload(alice)).stages.reduce((n,r)=>n+r.ownCount,0),2);
    assert.deepEqual(await workload(alice,{}),{state:'restricted'});
    assert.deepEqual(await workload(owner,fake),{state:'restricted'});
    assert.deepEqual(await workload(owner,{...administrator,is_anonymous:true}),{state:'restricted'});
    for(const role of ['anon','service_role'])await assert.rejects(()=>sql(`set role ${role};select public.vetit_return_intake_workload()`),/permission denied/);
    assert.doesNotMatch(JSON.stringify(beforeWorkload),/requestId|orderId|customer_profile_id|PRIVATE_RETURN_ADDRESS/);
    await sql(await readFile(new URL('../supabase/test-project/customer-return-history.proposal.sql',import.meta.url),'utf8'));
    const history=(actor,claims={},at=null,id=null)=>rpc(actor,'vetit_my_return_history',`${at?"'"+at+"'":'null'},${id?"'"+id+"'":'null'}`,claims);
    const aliceHistory=await history(alice);
    assert.equal(aliceHistory.accountId,alice);assert.equal(aliceHistory.more,false);
    assert.deepEqual(new Set(aliceHistory.rows.map(r=>r.requestId)),new Set([first.requestId,third.requestId]));
    assert.equal(aliceHistory.rows.find(r=>r.requestId===first.requestId).inspection.quantityReceived,first.quantity);
    assert.deepEqual((await history(bob)).rows.map(r=>r.requestId),[second.requestId]);
    assert.deepEqual((await history(owner,administrator)).rows,[]);
    assert.deepEqual((await history(alice,administrator)),aliceHistory);
    assert.deepEqual(await history(alice,{is_anonymous:true}),{state:'restricted'});
    assert.deepEqual(await history(alice,{},aliceHistory.rows[0].requestedAt),{state:'invalid_request'});
    assert.doesNotMatch(JSON.stringify(aliceHistory),/instructionReference|inspectionReference|decisionPolicyReference|inspectionDisposition|customer_profile_id|reviewer_profile_id|PRIVATE_RETURN_ADDRESS/);
    for(const role of ['anon','service_role'])await assert.rejects(()=>sql(`set role ${role};select public.vetit_my_return_history(null,null)`),/permission denied/);


    assert.equal((await read(alice)).rows[0].request.currentCategorySlug,undefined);
    assert.equal((await queue(alice)).state,'restricted');
    await assert.rejects(()=>sql(`set role authenticated;select vetit_return_intake.current_category_slug('${order}','${item}')`),/permission denied/);
    await sql(`update public.categories set slug='disposable-category-reclassified' where id='${returnCategory}'`);
    try {
      assert.equal((await queue(owner,administrator)).rows.find(r=>r.requestId===ready.requestId).currentCategorySlug,'disposable-category-reclassified');
      assert.equal((await read(alice)).rows[0].request.currentCategorySlug,undefined);
    } finally {
      await sql(`update public.categories set slug='disposable-return-products' where id='${returnCategory}'`);
    }
    // Changing delivery evidence does not erase a committed request or grant a refund.
    await sql(`update public.fulfilments set delivered_at=null where id='${delivered}'`);
    const changed=await read(alice);assert.equal(changed.rows[0].recordedDeliveredQuantity,0);assert.equal(changed.rows[0].request.requestId,first.requestId);
    assert.equal((await send(alice)).requestId,first.requestId);
    // Bounded queue rehearsal with disposable synthetic stage evidence only.
    // Same requested_at on 29 rows exercises deterministic tie-break pagination;
    // no customer or financial action is authorized by this seeded evidence.
    const queueOrder='d2100000-0000-4000-8000-000000000001';let seededQueue=false;
    try {
      await sql(`begin;
       insert into public.orders(id,customer_profile_id,market_code,order_status,currency_code,subtotal_minor,total_minor,delivery_address_snapshot)
         values('${queueOrder}','${alice}','IN','processing','INR',29000,29000,'{}');
       insert into public.order_items(id,order_id,listing_id,business_id,product_variant_id,title_snapshot,quantity,unit_price_minor,currency_code)
         select ('d3100000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'${queueOrder}','${returnProduct}','${business}','${returnVariant}','Queue fixture',1,1000,'INR' from generate_series(1,29) n;
       insert into vetit_return_intake.requests(request_id,order_id,order_item_id,customer_profile_id,quantity,reason,requested_at)
         select ('d5100000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'${queueOrder}',('d3100000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'${alice}',1,'other','2026-12-27T10:00:00Z' from generate_series(1,29) n;
       insert into vetit_return_intake.reviews(request_id,reviewer_profile_id,disposition,reviewed_at)
         select ('d5100000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'${owner}',case when n=27 then 'support_review' else 'refer_for_return_validation' end,'2026-12-27T10:01:00Z' from generate_series(27,29) n;
       insert into vetit_return_intake.decisions(request_id,decision_actor_id,reason,policy_reference,decided_at)
         values('d5100000-0000-4000-8000-000000000029','${owner}','policy_eligible','TEST-POLICY','2026-12-27T10:02:00Z');
       commit;`);seededQueue=true;
      const initialStage=await stageQueue(owner,'awaiting_review');assert.equal(initialStage.rows.length,25);assert.equal(initialStage.more,true);
      const lastStage=initialStage.rows.at(-1),secondStage=await stageQueue(owner,'awaiting_review',administrator,lastStage.requestedAt,lastStage.requestId);
      assert.deepEqual(secondStage.rows.map(r=>r.requestId),['d5100000-0000-4000-8000-000000000026']);assert.equal(secondStage.more,false);
      assert.equal(new Set([...initialStage.rows,...secondStage.rows].map(r=>r.requestId)).size,26);
      for(const [stage,n] of [['support_review',27],['awaiting_decision',28],['awaiting_instructions',29]]){
        const page=await stageQueue(owner,stage);assert.deepEqual(page.rows.map(r=>r.requestId),['d5100000-0000-4000-8000-'+String(n).padStart(12,'0')]);
      }
      assert.doesNotMatch(JSON.stringify(initialStage),/customer_profile_id|reviewer_profile_id|PRIVATE_RETURN_ADDRESS/);
      const fullWorkload=await workload(owner);
      assert.equal(fullWorkload.total,32);
      assert.deepEqual(Object.fromEntries(fullWorkload.stages.map(r=>[r.stage,r.count])),{awaiting_review:26,support_review:1,awaiting_decision:1,awaiting_instructions:1,awaiting_inspection:1,inspected:1,declined:1});
      assert.equal(fullWorkload.stages.find(r=>r.stage==='awaiting_review').oldestRequestedAt,'2026-12-27T10:00:00.000000Z');
      assert.equal((await workload(alice)).stages.reduce((n,r)=>n+r.ownCount,0),31);
      assert.equal(fullWorkload.stages.find(r=>r.stage==='awaiting_review').count,initialStage.rows.length+secondStage.rows.length);
      const firstHistory=await history(alice);assert.equal(firstHistory.more,true);assert.equal(firstHistory.rows.length,20);
      const cursor=firstHistory.rows.at(-1),nextHistory=await history(alice,{},cursor.requestedAt,cursor.requestId);
      assert.equal(nextHistory.more,false);assert.equal(nextHistory.rows.length,11);
      const combined=[...firstHistory.rows,...nextHistory.rows];
      assert.equal(new Set(combined.map(r=>r.requestId)).size,31);
      assert.equal(combined.filter(r=>r.orderId===queueOrder).length,29);
      assert.ok(combined.every((r,i)=>i===0||combined[i-1].requestedAt+'|'+combined[i-1].requestId>r.requestedAt+'|'+r.requestId));
      assert.deepEqual((await history(owner,administrator)).rows,[]);


      assert.equal(await sql(`select count(*) from public.payments where order_id='${queueOrder}'`),'0');
    } finally {
      if(seededQueue)await sql(`begin;
        delete from vetit_return_intake.decisions where request_id in (select request_id from vetit_return_intake.requests where order_id='${queueOrder}');
        delete from vetit_return_intake.reviews where request_id in (select request_id from vetit_return_intake.requests where order_id='${queueOrder}');
        delete from vetit_return_intake.requests where order_id='${queueOrder}';
        delete from public.order_items where order_id='${queueOrder}';
        delete from public.orders where id='${queueOrder}';
        commit;`);
    }
    assert.deepEqual(await workload(owner),beforeWorkload);
    assert.deepEqual(await history(alice),aliceHistory);

    // Independent, immutable verification of the exact inspection, not finance approval.
    await sql(await readFile(new URL('../supabase/test-project/customer-return-evidence.proposal.sql',import.meta.url),'utf8'));
    const verifier={app_metadata:{vetit_admin:true,vetit_return_evidence:true}};
    const evidenceRead=(actor,r=staffProgress,claims=verifier)=>rpc(actor,'vetit_return_evidence',`'${r.orderId}','${r.orderItemId}','${r.requestId}'`,claims);
    const attest=(actor,r=staffProgress,patch={},claims=verifier)=>{
      const a={order:r.orderId,item:r.orderItemId,request:r.requestId,actor,reason:r.reason,quantity:r.quantity,at:r.inspection.recordedAt,
        reference:r.inspectionReference,inspectionPolicy:r.inspectionPolicyReference,disposition:r.inspectionDisposition,decisionPolicy:r.decisionPolicyReference,
        outcome:'claim_corroborated',confirmed:true,...patch};
      const quote=v=>v===null?'null':typeof v==='number'||typeof v==='boolean'?String(v):"'"+v.replaceAll("'","''")+"'";
      return rpc(actor,'vetit_record_return_evidence',[a.order,a.item,a.request,a.actor,a.reason,a.quantity,a.at,a.reference,a.inspectionPolicy,a.disposition,a.decisionPolicy,a.outcome,a.confirmed].map(quote).join(','),claims);
    };
    const pendingEvidence=await evidenceRead(charlie);
    assert.deepEqual(pendingEvidence,{state:'pending',requestId:first.requestId,orderId:order,orderItemId:item,reportedReason:'damaged',quantityReceived:2,
     inspectionReference:staffProgress.inspectionReference,inspectionPolicyReference:staffProgress.inspectionPolicyReference,
     inspectionDisposition:staffProgress.inspectionDisposition,inspectedAt:staffProgress.inspection.recordedAt,decisionPolicyReference:staffProgress.decisionPolicyReference,mayReview:true});
    assert.deepEqual(await evidenceRead(owner),{...pendingEvidence,mayReview:false});
    assert.deepEqual(await evidenceRead(charlie,{...staffProgress,orderItemId:bad}),{state:'not_found'});
    assert.doesNotMatch(JSON.stringify(pendingEvidence),/reviewerId|customerProfileId|decision_actor_id|staff_actor_id/);
    assert.deepEqual(await evidenceRead(alice),{state:'not_found'});
    assert.deepEqual(await evidenceRead(charlie,staffProgress,administrator),{state:'restricted'});
    assert.deepEqual(await evidenceRead(charlie,staffProgress,{app_metadata:{vetit_admin:true,vetit_return_evidence:'true'}}),{state:'restricted'});
    assert.deepEqual(await evidenceRead(charlie,staffProgress,{user_metadata:verifier.app_metadata}),{state:'restricted'});
    assert.deepEqual(await evidenceRead(charlie,staffProgress,{...verifier,is_anonymous:true}),{state:'restricted'});
    assert.deepEqual(await evidenceRead(charlie,thirdArranged),{state:'not_available'});
    assert.deepEqual(await attest(owner),{state:'restricted'});
    assert.deepEqual(await attest(alice),{state:'not_found'});
    assert.deepEqual(await attest(charlie,staffProgress,{actor:bob}),{state:'restricted'});
    assert.deepEqual(await attest(charlie,staffProgress,{item:bad}),{state:'not_found'});
    assert.deepEqual(await attest(charlie,staffProgress,{confirmed:false}),{state:'invalid_request'});
    for(const patch of [{reason:'other'},{quantity:1},{at:'2026-01-01T00:00:00Z'},{reference:'WRONG-REF'},{inspectionPolicy:'WRONG-INSPECTION-POLICY'},
      {decisionPolicy:'WRONG-DECISION-POLICY'},{disposition:'specialist_review'}]){
      assert.deepEqual(await attest(charlie,staffProgress,patch),{state:'conflict'});
    }
    assert.equal(await sql('select count(*) from vetit_return_intake.evidence_reviews'),'0');
    assert.equal(await sql("select count(*) from pg_roles where rolname='vetit_return_evidence_runtime' and not rolcanlogin and not rolbypassrls and not rolsuper"),'1');
    await assert.rejects(()=>sql(`set role vetit_return_evidence_runtime;set request.jwt.claim.sub='${owner}';set request.jwt.claims='${JSON.stringify(verifier)}';
      insert into vetit_return_intake.evidence_reviews(request_id,reviewer_id,reported_reason,quantity_received,inspection_reference,inspection_policy_reference,inspection_disposition,inspected_at,decision_policy_reference,outcome)
      values('${staffProgress.requestId}','${owner}','damaged',2,'${staffProgress.inspectionReference}','${staffProgress.inspectionPolicyReference}','${staffProgress.inspectionDisposition}','${staffProgress.inspection.recordedAt}','${staffProgress.decisionPolicyReference}','claim_corroborated')`),/row-level security/);
    const evidenceRace=await Promise.all([attest(charlie),attest(charlie)]);
    const evidence=evidenceRace[0];
    assert.equal(evidence.state,'recorded');assert.equal(evidence.outcome,'claim_corroborated');assert.equal(evidence.reportedReason,'damaged');
    assert.match(evidence.evidenceId,/^[a-f0-9-]{36}$/);assert.equal(evidence.requestId,first.requestId);
    assert.equal(evidence.inspectionReference,staffProgress.inspectionReference);assert.equal(evidence.quantityReceived,2);
    assert.deepEqual(evidenceRace[1],evidence);assert.deepEqual(await evidenceRead(charlie),evidence);
    assert.deepEqual(await attest(charlie,staffProgress,{outcome:'manual_review'}),{state:'conflict'});
    assert.deepEqual(await attest(bob),{state:'conflict'});
    assert.doesNotMatch(JSON.stringify(evidence),/reviewerId|customerProfileId|refundReady|refundAmount|staff_actor_id/);
    assert.deepEqual(await history(alice),aliceHistory);assert.deepEqual(await workload(owner),beforeWorkload);
    // Specialist/uncertain returns must stay with manual review; even an independent
    // reviewer cannot declare the claim corroborated. Distinct decision and inspection actors.
    await sql(`update public.fulfilments set delivered_at=now()-interval '1 day' where id='${delivered}'`);
    assert.equal((await progress(bob,thirdArranged,'inspect',{detail:'specialist_review',reference:'RETURN-INSPECTION-3'})).state,'recorded');
    const specialist=(await queue(owner,administrator)).rows.find(r=>r.requestId===third.requestId);
    assert.equal((await evidenceRead(owner,specialist)).mayReview,false);
    assert.equal((await evidenceRead(bob,specialist)).mayReview,false);
    assert.equal((await evidenceRead(charlie,specialist)).mayReview,true);
    assert.deepEqual(await attest(owner,specialist),{state:'restricted'});
    assert.deepEqual(await attest(bob,specialist),{state:'restricted'});
    assert.deepEqual(await attest(charlie,specialist),{state:'manual_review_required'});
    const reviewOnly=await attest(charlie,specialist,{outcome:'manual_review'});
    assert.equal(reviewOnly.state,'recorded');assert.equal(reviewOnly.outcome,'manual_review');
    assert.equal(reviewOnly.reportedReason,'other');assert.notEqual(reviewOnly.evidenceId,evidence.evidenceId);
    assert.equal(await sql('select count(*) from vetit_return_intake.evidence_reviews'),'2');
    // A separate real source workflow records the new condition-specific
    // attestation, not a reused generic inspection or an injected receipt.
    const routineOrder='d2000000-0000-4000-8000-000000000099',routineItem='d3000000-0000-4000-8000-000000000099',routineParcel='d4000000-0000-4000-8000-000000000099';
    await sql(`begin;
      insert into public.orders(id,customer_profile_id,market_code,order_status,currency_code,subtotal_minor,total_minor,delivery_address_snapshot)
      values ('${routineOrder}','${alice}','IN','fulfilled','INR',1000,1000,'{}');
      insert into public.order_items(id,order_id,listing_id,business_id,product_variant_id,title_snapshot,quantity,unit_price_minor,currency_code)
      values ('${routineItem}','${routineOrder}','${returnProduct}','${business}','${returnVariant}','Routine condition test',1,1000,'INR');
      insert into public.fulfilments(id,order_id,business_id,status,shipped_at,delivered_at)
      values ('${routineParcel}','${routineOrder}','${business}','delivered',now()-interval '2 days',now()-interval '1 day');
      insert into public.fulfilment_items(fulfilment_id,order_item_id,quantity_shipped) values ('${routineParcel}','${routineItem}',1);
      commit;`);
    const routine=await send(alice,routineOrder,routineItem,1,'changed_mind');assert.equal(routine.state,'requested');
    assert.equal((await rpc(owner,'vetit_review_item_return',`'${routineOrder}','${routineItem}','${routine.requestId}','refer_for_return_validation'`,administrator)).state,'reviewed');
    const routineReady=(await read(alice,routineOrder)).rows[0].request;
    assert.equal((await decide(owner,routineReady)).state,'decided');
    const routineApproved=(await read(alice,routineOrder)).rows[0].request;
    assert.equal((await progress(owner,routineApproved,'arrange',{reference:'ROUTINE-INSTRUCTIONS-99'})).state,'recorded');
    const routineArranged=(await read(alice,routineOrder)).rows[0].request;
    const condition={detail:'routine_condition_confirmed',reference:'ROUTINE-INSPECTION-99',policy:'CM-CONDITION-TEST-V1'};
    assert.equal((await progress(bob,routineArranged,'inspect',condition)).state,'invalid_request'); // unclassified
    await sql(`update public.categories set slug='pet-health' where id='${returnCategory}'`);
    assert.equal((await progress(bob,routineArranged,'inspect',condition)).state,'invalid_request'); // sensitive
    await sql(`update public.categories set slug='pet-toys' where id='${returnCategory}'`);
    assert.equal((await progress(bob,routineArranged,'inspect',{...condition,policy:'WRONG-PROTOCOL'})).state,'invalid_request');
    const routineInspected=await progress(bob,routineArranged,'inspect',condition);assert.equal(routineInspected.state,'recorded');
    assert.deepEqual(await progress(bob,routineArranged,'inspect',condition),routineInspected);
    assert.equal((await progress(bob,routineArranged,'inspect',{...condition,detail:'stock_review_candidate'})).state,'conflict');
    assert.deepEqual(await attest(owner,routineInspected),{state:'restricted'});
    assert.deepEqual(await attest(bob,routineInspected),{state:'restricted'});
    assert.deepEqual(await attest(charlie,routineInspected,{disposition:'stock_review_candidate'}),{state:'conflict'});
    const routineEvidence=await attest(charlie,routineInspected);
    assert.equal(routineEvidence.outcome,'claim_corroborated');assert.equal(routineEvidence.reportedReason,'changed_mind');
    assert.equal(routineEvidence.inspectionDisposition,'routine_condition_confirmed');
    assert.deepEqual(await evidenceRead(charlie,routineInspected),routineEvidence);
    assert.equal(await sql(`select count(*) from public.payments where order_id='${routineOrder}'`),'0');
    assert.equal(await sql(`select count(*) from public.inventory_movements where related_order_item_id='${routineItem}'`),'0');
    // The specialist and routine inspections above intentionally changed the older queue/history snapshot.
    const beforeHandoffHistory=await history(alice),beforeHandoffWorkload=await workload(owner);
    await verifyReturnEvidenceHandoff({sql,rpc,evidence,reviewOnly,routineEvidence,owner,alice,bob,charlie,manager});
    await sql(`update public.categories set slug='disposable-return-products' where id='${returnCategory}'`);
    assert.deepEqual(await history(alice),beforeHandoffHistory);assert.deepEqual(await workload(owner),beforeHandoffWorkload);
    assert.doesNotMatch(JSON.stringify(await history(alice)),/evidenceId|claim_corroborated|manual_review|RETURN-INSPECTION-3/);
    for(const role of ['anon','service_role']){
      await assert.rejects(()=>sql(`set role ${role};select public.vetit_return_evidence(null,null,null)`),/permission denied/);
      await assert.rejects(()=>sql(`set role ${role};select public.vetit_record_return_evidence(null,null,null,null,null,null,null,null,null,null,null,null,false)`),/permission denied/);
    }
    for(const role of ['authenticated','vetit_return_intake_runtime'])await assert.rejects(()=>sql(`set role ${role};select * from vetit_return_intake.evidence_reviews`),/permission denied/);
    await assert.rejects(()=>sql("set role vetit_return_evidence_runtime;update vetit_return_intake.evidence_reviews set outcome='manual_review'"),/permission denied/);
    await assert.rejects(()=>sql("set role vetit_return_evidence_runtime;delete from vetit_return_intake.evidence_reviews"),/permission denied/);
    await assert.rejects(()=>sql("set role vetit_return_evidence_runtime;select * from public.payments"),/permission denied/);
    assert.equal(await sql(`select count(*) from public.payments where order_id in ('${order}','${foreign}')`),'0');
    assert.equal(await sql(`select count(*) from public.inventory_movements where related_order_item_id in ('${item}','${foreignItem}','${bad}')`),'0');
    // Run the full paid checkout in a separate fresh loopback cluster. Mirror
    // only the synthetic paid order's exact IDs/line/delivery in this existing
    // disposable marketplace, then exercise the real staff RPC workflow.
    if(process.env.VETIT_FULL_PAID_RETURN_TESTS==='1'){
      const {verifyFullAuthorizedPaidReturn}=await import('./authorized-paid-return.postgres-cases.mjs');
      await sql(`update public.categories set slug='pet-toys' where id='${returnCategory}'`);
      try{
       await verifyFullAuthorizedPaidReturn({sourceScope:{buyerId:alice,sellerId:business,listingId:returnProduct,variantId:returnVariant},createSourceEvidence:async paid=>{
        const {orderId,orderItemId,fulfilmentId,quantity,unitPriceMinor,shippedAtMs,deliveredAtMs,subtotalMinor,deliveryMinor,taxMinor,totalMinor}=paid;
        assert.equal(paid.buyerId,alice);assert.equal(paid.sellerId,business);assert.equal(paid.listingId,returnProduct);assert.equal(paid.variantId,returnVariant);
        assert.equal(quantity,2);assert.equal(unitPriceMinor,50000);
        assert.equal(subtotalMinor,quantity*unitPriceMinor);assert.equal(totalMinor,subtotalMinor+deliveryMinor+taxMinor);
        assert.ok([subtotalMinor,deliveryMinor,taxMinor,totalMinor].every(v=>Number.isSafeInteger(v)&&v>=0));
        await sql(`begin;
          insert into public.orders(id,customer_profile_id,market_code,order_status,currency_code,subtotal_minor,delivery_minor,tax_minor,total_minor,delivery_address_snapshot)
          values ('${orderId}','${alice}','IN','fulfilled','INR',${subtotalMinor},${deliveryMinor},${taxMinor},${totalMinor},'{}');
          insert into public.order_items(id,order_id,listing_id,business_id,product_variant_id,title_snapshot,quantity,unit_price_minor,currency_code)
          values ('${orderItemId}','${orderId}','${returnProduct}','${business}','${returnVariant}','Paired paid return',${quantity},${unitPriceMinor},'INR');
          insert into public.fulfilments(id,order_id,business_id,status,shipped_at,delivered_at)
          values ('${fulfilmentId}','${orderId}','${business}','delivered','${new Date(shippedAtMs).toISOString()}','${new Date(deliveredAtMs).toISOString()}');
          insert into public.fulfilment_items(fulfilment_id,order_item_id,quantity_shipped) values ('${fulfilmentId}','${orderItemId}',${quantity});commit;`);
        const submitted=await send(alice,orderId,orderItemId,1,'changed_mind');assert.equal(submitted.state,'requested');
        assert.equal((await rpc(owner,'vetit_review_item_return',`'${orderId}','${orderItemId}','${submitted.requestId}','refer_for_return_validation'`,administrator)).state,'reviewed');
        const ready=(await read(alice,orderId)).rows[0].request;assert.equal((await decide(owner,ready)).state,'decided');
        const approved=(await read(alice,orderId)).rows[0].request;
        assert.equal((await progress(owner,approved,'arrange',{reference:'PAID-CM-INSTRUCTIONS'})).state,'recorded');
        const arranged=(await read(alice,orderId)).rows[0].request;
        const inspected=await progress(bob,arranged,'inspect',{detail:'routine_condition_confirmed',reference:'PAID-CM-INSPECTION',policy:'CM-CONDITION-TEST-V1'});
        assert.equal(inspected.state,'recorded');
        assert.deepEqual(await attest(bob,inspected),{state:'restricted'});
        const evidence=await attest(charlie,inspected);assert.equal(evidence.outcome,'claim_corroborated');
        const release={app_metadata:{vetit_admin:true,vetit_return_evidence_release:true}};
        const quote=v=>typeof v==='boolean'?String(v):"'"+String(v).replaceAll("'","''")+"'";
        const args=(...v)=>v.map(quote).join(',');
        const keys=[orderId,orderItemId,evidence.requestId];
        const workspace=await rpc(manager,'vetit_return_evidence_handoff',args(...keys),release);
        assert.equal(workspace.state,'available');assert.equal(workspace.mayAuthorize,true);
        assert.equal(workspace.corroboration.evidenceId,evidence.evidenceId);
        const auth=await rpc(manager,'vetit_authorize_return_evidence_handoff',args(...keys,evidence.evidenceId,manager,JSON.stringify(workspace.corroboration),'PAID-CM-AUTHORIZATION',true),release);
        assert.equal(auth.state,'authorized');
        const instance=await sql('select instance_id from vetit_return_intake.evidence_source_instance');
        const exportRead=async()=>JSON.parse(await sql("set role vetit_evidence_export_reader; select coalesce(vetit_return_intake.read_authorized_evidence("+args(instance,...keys,evidence.evidenceId,auth.authorizationId)+"),'null'::jsonb)"));
        const sourceEnvelope=await exportRead();assert.deepEqual(sourceEnvelope.corroboration,workspace.corroboration);
        const actual=(await read(alice,orderId)).rows[0].request;
        assert.equal(actual.requestId,evidence.requestId);
        const claim={orderId,orderItemId,requestId:actual.requestId,reason:actual.reason,quantity:actual.quantity,requestedAtMs:Date.parse(actual.requestedAt),deliveredAtMs};
        const withdraw=async()=>{
         assert.equal((await rpc(manager,'vetit_withdraw_return_evidence_handoff',args(...keys,auth.authorizationId,manager,'PAID-CM-WITHDRAWN',true),release)).state,'withdrawn');
         assert.equal(await exportRead(),null);
         assert.equal(await sql(`select count(*) from public.payments where order_id='${orderId}'`),'0');
         assert.equal(await sql(`select count(*) from public.inventory_movements where related_order_item_id='${orderItemId}'`),'0');
        };
        return {sourceEnvelope,claim,withdraw};
       }});
      }finally{await sql(`update public.categories set slug='disposable-return-products' where id='${returnCategory}'`);}
    }
    await sql(`update public.fulfilments set delivered_at=null where id='${delivered}'`);
  });
  if(fullMarketplace) await t.test('exact variant return policy candidates: independent review, stale catalogue, safe scope and immutable history',async()=>{
    await sql(await readFile(new URL('../supabase/test-project/product-return-policies.proposal.sql',import.meta.url),'utf8'));
    const admin={app_metadata:{vetit_admin:true}},fake={user_metadata:{vetit_admin:true}};
    const quoted=v=>v===null?'null':typeof v==='boolean'||typeof v==='number'?String(v):"'"+v.replaceAll("'","''")+"'";
    const rpc=async(actor,fn,args,claims=admin)=>JSON.parse(await sql(`set role authenticated;set request.jwt.claim.sub='${actor}';set request.jwt.claims='${JSON.stringify(claims)}';select public.${fn}(${args.map(quoted).join(',')});`));
    const workspace=(actor=owner,variant=returnVariant,claims=admin)=>rpc(actor,'vetit_return_policy_workspace',[variant],claims);
    const draftId='d1000000-0000-4000-8000-000000000061',secondId='d1000000-0000-4000-8000-000000000062',thirdId='d1000000-0000-4000-8000-000000000063';
    const save=(scope,opts={})=>rpc(opts.actor??owner,'vetit_save_return_policy_draft',[opts.variant??returnVariant,opts.expected??null,opts.id??draftId,scope.scopeToken,opts.classification??'ordinary_nonregulated',opts.lane??'window',opts.days===undefined?14:opts.days,opts.auto??true,opts.cap===undefined?1200:opts.cap,'TEST-TERMS-1',opts.expectedActor??opts.actor??owner],opts.claims??admin);
    const review=(scope,actor=charlie,id=draftId,decision='approved_candidate')=>rpc(actor,'vetit_review_return_policy',[returnVariant,id,scope.scopeToken,decision,'TEST-QUALIFIED-REVIEW',actor]);
    assert.equal((await workspace(alice,returnVariant,{})).state,'restricted');
    assert.equal((await workspace(alice,returnVariant,fake)).state,'restricted');
    assert.equal((await workspace(owner,returnVariant,{...admin,is_anonymous:true})).state,'restricted');
    const unknown=await workspace();assert.equal(unknown.scope.categorySlug,'disposable-return-products');
    assert.equal(unknown.scope.sku,'RETURN-TEST');assert.equal(unknown.scope.businessId,business);
    assert.equal((await save(unknown)).state,'invalid_request');
    assert.equal((await save(unknown,{actor:alice,claims:fake})).state,'restricted');
    assert.equal((await save(unknown,{expectedActor:charlie})).state,'restricted');
    await sql(`update public.categories set slug='pet-health' where id='${returnCategory}'`);
    const sensitive=await workspace();
    assert.equal((await save(sensitive)).state,'invalid_request');
    assert.equal((await save(sensitive,{classification:'sensitive_health',lane:'window',auto:false,cap:null})).state,'invalid_request');
    assert.equal((await save(sensitive,{classification:'sensitive_health',lane:'support_review',days:null,auto:false,cap:null})).state,'saved');
    assert.equal((await review(sensitive,owner)).state,'restricted');
    assert.equal((await review(sensitive)).state,'reviewed');
    assert.equal((await workspace()).candidateCurrent,true);
    assert.equal((await workspace()).latest.automation_enabled,false);
    assert.equal((await review(sensitive,charlie,draftId,'rejected_candidate')).state,'conflict');
    await sql(`update public.categories set slug='pet-toys' where id='${returnCategory}'`);
    const ordinary=await workspace();assert.equal(ordinary.candidateCurrent,false);assert.equal(ordinary.draftCurrent,false);
    assert.equal((await save(sensitive,{expected:draftId,id:secondId})).state,'conflict');
    const race=await Promise.all([save(ordinary,{expected:draftId,id:secondId}),save(ordinary,{expected:draftId,id:thirdId})]);
    assert.deepEqual(race.map(r=>r.state).sort(),['conflict','saved']);
    const latest=await workspace(),winner=latest.latest.revision_id;
    assert.equal(latest.latest.automation_enabled,true);assert.deepEqual(latest.latest.reason_codes,['changed_mind']);
    assert.equal((await save(await workspace(owner,stockForeignVariant),{variant:returnVariant,expected:winner,id:thirdId})).state,'conflict');
    assert.equal((await review(latest,charlie,winner)).state,'reviewed');
    assert.equal((await review(latest,charlie,winner)).state,'reviewed');
    assert.equal((await workspace()).candidateCurrent,true);
    // Trusted fixture mutation in the disposable database uses the existing seller guard's authorised owner/save context.
    await sql(`set request.jwt.claim.sub='${owner}';set vetit.seller_action='save';update public.product_variants set seller_sku='RETURN-TEST-CHANGED' where id='${returnVariant}'`);
    assert.equal((await workspace()).candidateCurrent,false);
    assert.equal((await review(latest,charlie,winner)).state,'conflict');
    assert.equal(await sql('select count(*) from vetit_return_policy.drafts'),'2');
    assert.equal(await sql('select count(*) from vetit_return_policy.reviews'),'2');
    await assert.rejects(()=>sql("set role authenticated;select * from vetit_return_policy.drafts"),/permission denied/);
    await assert.rejects(()=>sql("set role vetit_return_policy_runtime;update vetit_return_policy.drafts set automation_enabled=false"),/permission denied/);
    await assert.rejects(()=>sql("set role anon;select public.vetit_return_policy_workspace(null)"),/permission denied/);
    await sql(`set request.jwt.claim.sub='${owner}';set vetit.seller_action='save';update public.product_variants set seller_sku='RETURN-TEST' where id='${returnVariant}';update public.categories set slug='disposable-return-products' where id='${returnCategory}'`);
  });
  if(fullMarketplace) await t.test('exact disclosure release: separated actor, current public projection, supersession and withdrawal',async()=>{
    await sql(await readFile(new URL('../supabase/test-project/product-return-policy-releases.proposal.sql',import.meta.url),'utf8'));
    const staff={app_metadata:{vetit_admin:true}},releaser={app_metadata:{vetit_admin:true,vetit_policy_release:true}};
    const quoted=v=>v===null?'null':typeof v==='boolean'||typeof v==='number'?String(v):"'"+v.replaceAll("'","''")+"'";
    const rpc=async(actor,fn,args,claims=staff)=>JSON.parse(await sql(`set role authenticated;set request.jwt.claim.sub='${actor}';set request.jwt.claims='${JSON.stringify(claims)}';select public.${fn}(${args.map(quoted).join(',')});`));
    const draft='d1000000-0000-4000-8000-000000000094',first='d1000000-0000-4000-8000-000000000095',second='d1000000-0000-4000-8000-000000000096',third='d1000000-0000-4000-8000-000000000097';
    const read=async(actor=owner,claims=staff)=>rpc(actor,'vetit_return_release_workspace',[policyVariant],claims);
    const command=(actor,command,claims=staff)=>rpc(actor,'vetit_return_release_command',[JSON.stringify({...command,expectedActor:actor,variantId:policyVariant,confirmed:true})],claims);
    const list=(actor=alice,lines=[{listing_id:policyListing,variant_id:policyVariant}],claims={})=>rpc(actor,'vetit_return_policy_previews',[JSON.stringify(lines)],claims);
    const scope=await rpc(owner,'vetit_return_policy_workspace',[policyVariant]);
    const preview=()=>list();
    assert.equal((await preview()).rows[0].state,'review_required');
    assert.equal((await rpc(owner,'vetit_save_return_policy_draft',[policyVariant,null,draft,scope.scopeToken,'ordinary_nonregulated','window',14,true,1200,'SYNTHETIC-DOC',owner])).state,'saved');
    assert.equal((await rpc(charlie,'vetit_review_return_policy',[policyVariant,draft,scope.scopeToken,'approved_candidate','SYNTHETIC-QUALIFIED',charlie])).state,'reviewed');
    assert.equal((await read()).candidateCurrent,true);
    const text='Synthetic Test only: change-of-mind window 14 days. Product problems can be reported to support.';
    const stage=(id,expected=null,disclosureText=text)=>command(owner,{action:'stage',releaseId:id,revisionId:draft,scopeToken:scope.scopeToken,expectedReleaseId:expected,locale:'en-IN',disclosureText,reference:'SYNTHETIC-RELEASE'});
    const decision=(id,hash,actor=charlie,claims=releaser,action='release')=>command(actor,{action,releaseId:id,revisionId:draft,scopeToken:scope.scopeToken,disclosureDigest:hash,reference:'SYNTHETIC-EXACT-REVIEW'},claims);
    assert.equal((await stage(first)).state,'staged');
    assert.equal((await preview()).rows[0].state,'review_required');
    const staged=await read();assert.equal(staged.latest.disclosure_text,text);assert.equal(staged.releaseCurrent,false);
    const hash=staged.latest.disclosure_digest;
    assert.equal((await decision(first,hash,owner,releaser)).state,'restricted');
    assert.equal((await decision(first,hash,charlie,staff)).state,'restricted');
    assert.equal((await decision(first,hash,charlie,{app_metadata:{vetit_admin:true},user_metadata:{vetit_policy_release:true}})).state,'restricted');
    assert.equal((await decision(first,'f'.repeat(64))).state,'conflict');
    assert.equal((await decision(first,hash)).state,'released');
    assert.equal((await decision(first,hash)).state,'released');
    assert.equal((await read()).releaseCurrent,true);
    const shown=(await preview()).rows[0];assert.deepEqual(Object.keys(shown).sort(),['disclosureDigest','disclosureText','listingId','locale','policyRevision','releaseId','state','variantId']);
    assert.equal(shown.disclosureText,text);assert.equal(shown.disclosureDigest,hash);assert.equal(shown.releaseId,first);
    assert.equal((await list(alice,[{listing_id:returnProduct,variant_id:policyVariant}])).rows[0].state,'review_required');
    assert.equal((await list(alice,[{listing_id:policyListing,variant_id:policyVariant}],{is_anonymous:true})).state,'restricted');
    assert.equal((await read(alice,{})).state,'restricted');
    await assert.rejects(()=>sql("set role authenticated;select * from vetit_return_policy.release_drafts"),/permission denied/);
    await assert.rejects(()=>sql("set role vetit_return_policy_preview_runtime;select author_id from vetit_return_policy.release_drafts"),/permission denied/);
    await assert.rejects(()=>sql("set role anon;select public.vetit_return_policy_previews('[]'::jsonb)"),/permission denied/);
    await assert.rejects(()=>sql("set role vetit_return_policy_runtime;update vetit_return_policy.release_drafts set disclosure_text='changed'"),/permission denied/);
    // Supersession never falls back to old wording, including after rejection.
    assert.equal((await stage(second,first,text+' Updated presentation.')).state,'staged');
    assert.equal((await preview()).rows[0].state,'review_required');
    assert.equal((await decision(first,hash)).state,'conflict');
    const two=await read();assert.equal((await decision(second,two.latest.disclosure_digest,charlie,releaser,'reject')).state,'rejected');
    assert.equal((await preview()).rows[0].state,'review_required');
    assert.equal((await stage(third,second,text+' Replacement wording.')).state,'staged');
    const three=await read();assert.equal((await decision(third,three.latest.disclosure_digest)).state,'released');
    assert.equal((await preview()).rows[0].releaseId,third);
    await sql(`update public.categories set slug='disposable-policy-reclassified' where id='${policyCategory}'`);
    assert.equal((await preview()).rows[0].state,'review_required');
    assert.equal((await read()).releaseCurrent,false);
    // Withdrawal remains possible even for a stale catalogue entry.
    const withdrawal={action:'withdraw',releaseId:third,disclosureDigest:three.latest.disclosure_digest,reference:'SYNTHETIC-WITHDRAWAL'};
    assert.equal((await command(charlie,withdrawal,staff)).state,'restricted');
    assert.equal((await command(charlie,withdrawal,releaser)).state,'withdrawn');
    assert.equal((await preview()).rows[0].state,'review_required');
    assert.equal(await sql('select count(*) from vetit_return_policy.release_drafts'),'3');
    assert.equal(await sql('select count(*) from vetit_return_policy.release_decisions'),'3');
    assert.equal(await sql('select count(*) from vetit_return_policy.release_withdrawals'),'1');
  });
  if(fullMarketplace) await t.test('shared favourites: own rows, public revalidation, legacy preservation and idempotent writes',async()=>{
    await sql(await readFile(new URL('../supabase/test-project/customer-favourites.proposal.sql',import.meta.url),'utf8'));
    const rpc=async(actor,fn,value,claims={})=>JSON.parse(await sql(`set role authenticated;set request.jwt.claim.sub='${actor}';set request.jwt.claims='${JSON.stringify(claims)}';select public.${fn}('${JSON.stringify(value)}'::jsonb);`));
    const list=(actor,claims={})=>rpc(actor,'vetit_my_favourites',{view:'list',kind:'all'},claims);
    const target=(actor,kind,targetId)=>rpc(actor,'vetit_my_favourites',{view:'target',kind,targetId});
    const write=(actor,kind,targetId,saved)=>rpc(actor,'vetit_set_favourite',{kind,targetId,saved});
    assert.equal((await list(alice)).rows.length,0);
    assert.equal((await list(alice,{is_anonymous:true})).state,'restricted');
    const legacy=(await list(bob)).rows[0];assert.equal(legacy.targetId,returnProduct);assert.equal(legacy.title,null);assert.equal(legacy.available,false);
    assert.equal((await target(alice,'product',returnProduct)).state,'not_found');
    assert.equal((await write(alice,'product',returnProduct,true)).state,'not_available');
    assert.equal((await target(alice,'product',favouriteProduct)).entry.saved,false);
    const [first,retry]=await Promise.all([write(alice,'product',favouriteProduct,true),write(alice,'product',favouriteProduct,true)]);
    assert.equal(first.state,'saved');assert.deepEqual(first,retry);
    assert.equal((await write(alice,'provider',favouriteProvider,true)).state,'saved');
    const saved=await list(alice);assert.equal(saved.rows.length,2);assert.equal(saved.rows.find(r=>r.kind==='product').title,'Disposable saved product');assert.equal(saved.rows.find(r=>r.kind==='provider').title,'Disposable saved provider');
    assert.equal((await list(owner,{app_metadata:{vetit_admin:true}})).rows.length,0);
    assert.equal((await write(bob,'product',favouriteProduct,false)).state,'removed');
    assert.equal((await list(alice)).rows.length,2);
    await assert.rejects(()=>sql("set role authenticated;select * from public.favourites"),/permission denied/);
    await assert.rejects(()=>sql("set role authenticated;select * from vetit_saved.providers"),/permission denied/);
    await assert.rejects(()=>sql("set role anon;select public.vetit_my_favourites('{}')"),/permission denied/);
    await assert.rejects(()=>sql("set role vetit_saved_runtime;update public.listings set title='Not permitted'"),/permission denied/);
    await sql("update public.markets set market_status='maintenance' where country_code='IN'");
    try{
      const hidden=await list(alice);assert.equal(hidden.rows.length,2);assert.ok(hidden.rows.every(r=>!r.available&&r.title===null&&r.slug===null));
      assert.equal((await write(alice,'provider',favouriteProvider,true)).state,'not_available');
      assert.equal((await write(alice,'provider',favouriteProvider,false)).state,'removed');
      assert.equal((await target(alice,'provider',favouriteProvider)).state,'not_found');
    }finally{await sql("update public.markets set market_status='active' where country_code='IN'");}
    assert.equal((await write(alice,'product',favouriteProduct,false)).state,'removed');
    assert.equal((await list(alice)).rows.length,0);
    assert.equal((await list(bob)).rows.length,1);
  });
  if(fullMarketplace) await t.test('verified customer reviews: delivery and completed appointment evidence, isolation, moderation, public privacy and withdrawal',async()=>{
    await sql(await readFile(new URL('../supabase/test-project/verified-customer-reviews.proposal.sql',import.meta.url),'utf8'));
    const order='d6000000-0000-4000-8000-000000000001',partial='d6000000-0000-4000-8000-000000000002';
    const item='d6100000-0000-4000-8000-000000000001',partialItem='d6100000-0000-4000-8000-000000000002';
    const parcel='d6200000-0000-4000-8000-000000000001',partialParcel='d6200000-0000-4000-8000-000000000002';
    const booking='d6300000-0000-4000-8000-000000000001',future='d6300000-0000-4000-8000-000000000002';
    await sql(`begin;
      insert into public.orders(id,customer_profile_id,market_code,order_status,currency_code,subtotal_minor,total_minor) values
      ('${order}','${alice}','IN','fulfilled','INR',4000,4000),('${partial}','${alice}','IN','processing','INR',4000,4000);
      insert into public.order_items(id,order_id,listing_id,business_id,title_snapshot,quantity,unit_price_minor,currency_code) values
      ('${item}','${order}','${favouriteProduct}','${business}','Private item snapshot',2,2000,'INR'),
      ('${partialItem}','${partial}','${favouriteProduct}','${business}','Partial item',2,2000,'INR');
      insert into public.fulfilments(id,order_id,business_id,status,shipped_at,delivered_at) values
      ('${parcel}','${order}','${business}','delivered',now()-interval '2 days',now()-interval '1 day'),
      ('${partialParcel}','${partial}','${business}','delivered',now()-interval '2 days',now()-interval '1 day');
      insert into public.fulfilment_items(fulfilment_id,order_item_id,quantity_shipped) values ('${parcel}','${item}',2),('${partialParcel}','${partialItem}',1);
      insert into public.payments(order_id,customer_profile_id,provider,provider_payment_reference,status,amount_minor,currency_code) values
      ('${order}','${alice}','disposable','review-test-capture-1','captured',4000,'INR'),('${partial}','${alice}','disposable','review-test-capture-2','captured',4000,'INR');
      insert into public.bookings(id,customer_profile_id,provider_business_id,service_listing_id,requested_start,requested_end,status,price_minor,currency_code) values
      ('${booking}','${alice}','${favouriteProvider}','${reviewService}',now()-interval '3 days',now()-interval '3 days'+interval '30 minutes','completed',0,'INR'),
      ('${future}','${alice}','${favouriteProvider}','${reviewService}',now()+interval '3 days',now()+interval '3 days 30 minutes','confirmed',0,'INR');
      commit;`);
    const rpc=async(actor,fn,value,claims={})=>JSON.parse(await sql(`set role ${actor?'authenticated':'anon'};set request.jwt.claim.sub='${actor??''}';set request.jwt.claims='${JSON.stringify(claims)}';select public.${fn}('${JSON.stringify(value)}'::jsonb);`));
    const read=(actor,v,claims={})=>rpc(actor,'vetit_verified_review_read',v,claims);
    const write=(actor,v,claims={})=>rpc(actor,'vetit_verified_review_command',v,claims);
    const feed=(kind='product',targetId=favouriteProduct)=>rpc(null,'vetit_verified_review_public',{kind,targetId});
    const proof=(kind,evidenceId)=>({view:'evidence',kind,evidenceId});
    const submit=(kind,evidenceId,rating=2,comment='A genuine customer experience')=>({action:'submit',kind,evidenceId,rating,comment,guidelinesAccepted:true});
    const staff={app_metadata:{vetit_admin:true}};
    assert.equal((await feed()).count,0);
    assert.equal((await read(alice,proof('product',item))).eligible.targetId,favouriteProduct);
    assert.equal((await read(bob,proof('product',item))).state,'not_found');
    assert.equal((await read(alice,proof('product',partialItem))).state,'not_found');
    assert.equal((await read(alice,proof('provider',future))).state,'not_found');
    assert.equal((await read(alice,proof('provider',booking))).eligible.targetId,favouriteProvider);
    assert.equal((await read(charlie,{view:'mine'})).state,'restricted');
    assert.equal((await write(alice,submit('product',item,5,'Send to test@example.com'))).state,'invalid_request');
    assert.equal((await write(bob,submit('product',item))).state,'not_found');
    assert.equal((await write(alice,submit('product',partialItem))).state,'not_found');
    const [first,retry]=await Promise.all([write(alice,submit('product',item)),write(alice,submit('product',item))]);
    assert.equal(first.state,'recorded');assert.deepEqual(first,retry);assert.equal(first.entry.status,'pending');
    assert.equal((await write(alice,submit('product',item,5))).state,'conflict');
    assert.equal((await feed()).count,0);
    assert.equal((await read(bob,{view:'mine'})).rows.length,0);
    assert.equal((await read(bob,{view:'admin'},{user_metadata:{vetit_admin:true}})).state,'restricted');
    const approve={action:'moderate',reviewId:first.entry.id,revision:1,decision:'published',reason:null};
    assert.equal((await write(alice,approve,staff)).state,'not_found');
    assert.equal((await write(owner,approve,staff)).state,'restricted'); // associated seller
    assert.equal((await write(bob,approve)).state,'restricted');
    assert.equal((await write(bob,approve,staff)).entry.status,'published');
    const published=await feed();assert.equal(published.count,1);assert.equal(published.average,2);
    assert.deepEqual(Object.keys(published.rows[0]).sort(),['comment','id','publishedAt','rating']);
    assert.doesNotMatch(JSON.stringify(published),new RegExp(alice+'|'+item+'|'+order));
    const bookingReview=await write(alice,submit('provider',booking,4,null));
    assert.equal(bookingReview.entry.targetId,favouriteProvider);assert.equal((await feed('provider',favouriteProvider)).count,0);
    assert.equal((await write(bob,{...approve,reviewId:bookingReview.entry.id},staff)).entry.status,'published');
    assert.equal((await feed('provider',favouriteProvider)).average,4);
    await sql("update public.markets set market_status='maintenance' where country_code='IN'");
    try{assert.equal((await feed()).state,'not_found');assert.equal((await feed('provider',favouriteProvider)).state,'not_found');}
    finally{await sql("update public.markets set market_status='active' where country_code='IN'");}
    const hide={action:'moderate',reviewId:first.entry.id,revision:2,decision:'hidden',reason:'privacy'};
    assert.equal((await write(bob,hide,staff)).entry.status,'hidden');assert.equal((await feed()).count,0);
    const withdraw={action:'withdraw',reviewId:bookingReview.entry.id,revision:2};
    assert.equal((await write(bob,withdraw)).state,'not_found');
    assert.equal((await write(alice,withdraw)).entry.status,'withdrawn');assert.equal((await feed('provider',favouriteProvider)).count,0);
    assert.equal((await write(alice,withdraw)).entry.status,'withdrawn');
    assert.equal((await read(alice,{view:'mine'})).rows.length,2);
    assert.equal(await sql("select count(*) from vetit_reviews.events"),'6');
    await assert.rejects(()=>sql("set role vetit_reviews_runtime;update vetit_reviews.events set status='hidden'"),/permission denied/);
    await assert.rejects(()=>sql("set role anon;select * from public.reviews"),/permission denied/);
    await assert.rejects(()=>sql("set role authenticated;select * from vetit_reviews.entries"),/permission denied/);
    await assert.rejects(()=>sql("set role anon;select public.vetit_verified_review_read('{}')"),/permission denied/);
    await assert.rejects(()=>sql("set role vetit_reviews_runtime;update public.payments set status='refunded'"),/permission denied/);
  });
  if(fullMarketplace) await t.test('private animal profiles: dynamic taxonomy, owner isolation, exact revision, erasure and concurrent cap',async()=>{
    await sql(await readFile(new URL('../supabase/test-project/customer-animal-profiles.proposal.sql',import.meta.url),'utf8'));
    const dog='d7000000-0000-4000-8000-000000000001',cattle='d7000000-0000-4000-8000-000000000002';
    const request='d7100000-0000-4000-8000-000000000001',groupRequest='d7100000-0000-4000-8000-000000000002';
    await sql(`insert into public.animal_species(id,slug,display_name,is_active) values ('${dog}','disposable-profile-dog','Disposable dog',true),('${cattle}','disposable-profile-cattle','Disposable cattle',true)`);
    const read=async(actor,claims={})=>JSON.parse(await sql(`set role authenticated;set request.jwt.claim.sub='${actor}';set request.jwt.claims='${JSON.stringify(claims)}';select public.vetit_my_animal_profiles();`));
    const write=async(actor,c,claims={})=>JSON.parse(await sql(`set role authenticated;set request.jwt.claim.sub='${actor}';set request.jwt.claims='${JSON.stringify(claims)}';select public.vetit_animal_profile_command('${JSON.stringify(c)}'::jsonb);`));
    const fields={name:'Bella',speciesId:dog,profileKind:'individual',animalCount:1,sex:'female',breed:'Mixed breed',birthMonth:'2021-05'};
    const group={name:'Dairy herd',speciesId:cattle,profileKind:'group',animalCount:32,sex:'mixed',breed:null,birthMonth:null};
    const create={action:'create',requestId:request,fields};
    assert.equal((await read(alice)).profiles.length,0);
    assert.ok((await read(alice)).species.some(s=>s.id===dog));
    assert.equal((await read(alice,{is_anonymous:true})).state,'restricted');
    assert.equal((await write(alice,{...create,fields:{...fields,profileKind:'group',animalCount:2}})).state,'invalid_request');
    assert.equal((await write(alice,{...create,fields:{...fields,birthMonth:'2999-01'}})).state,'invalid_request');
    assert.equal((await write(alice,{...create,fields:{...fields,name:'Email user@example.com'}})).state,'invalid_request');
    assert.equal((await write(alice,{...create,ownerId:bob})).state,'invalid_request');
    const [first,retry]=await Promise.all([write(alice,create),write(alice,create)]);
    assert.equal(first.state,'saved');assert.deepEqual(first,retry);assert.equal(first.profile.name,'Bella');
    assert.equal((await write(alice,{...create,fields:{...fields,name:'Different'}})).state,'conflict');
    const bobGroup=await write(bob,{action:'create',requestId:groupRequest,fields:group});assert.equal(bobGroup.profile.animalCount,32);
    assert.equal((await read(bob)).profiles[0].id,bobGroup.profileId);
    assert.equal((await read(owner,{app_metadata:{vetit_admin:true}})).profiles.length,0);
    const update={action:'update',profileId:first.profileId,revision:1,fields:{...fields,name:'Bella updated'}};
    assert.equal((await write(bob,update)).state,'not_found');
    assert.equal((await write(owner,update,{app_metadata:{vetit_admin:true}})).state,'not_found');
    const updated=await write(alice,update);assert.equal(updated.revision,2);assert.deepEqual(await write(alice,update),updated);
    assert.equal((await write(alice,{...update,fields:{...fields,name:'Stale'}})).state,'conflict');
    await sql(`update public.animal_species set is_active=false where id='${dog}'`);
    try{
      const list=await read(alice);assert.equal(list.profiles[0].speciesLabel,null);assert.ok(!list.species.some(s=>s.id===dog));
      assert.equal((await write(alice,{...update,revision:2})).state,'not_available');
    }finally{await sql(`update public.animal_species set is_active=true where id='${dog}'`);}
    const remove={action:'delete',profileId:first.profileId,revision:2,confirmed:true};
    assert.equal((await write(bob,remove)).state,'not_found');
    assert.equal((await write(alice,{...remove,confirmed:false})).state,'invalid_request');
    assert.equal((await write(alice,{...remove,revision:1})).state,'conflict');
    const removed=await write(alice,remove);assert.equal(removed.state,'deleted');assert.deepEqual(await write(alice,remove),removed);
    assert.equal((await read(alice)).profiles.length,0);
    assert.equal((await write(alice,create)).state,'not_found');
    assert.equal(await sql(`select (name is null and species_id is null and profile_kind is null and animal_count is null and sex is null and breed is null and birth_month is null and deleted_at is not null)::text from vetit_animals.profiles where id='${first.profileId}'`),'true');
    await sql(`insert into vetit_animals.profiles(owner_id,create_key,name,species_id,profile_kind,animal_count,sex)
      select '${charlie}',gen_random_uuid(),'Disposable cap '||g,'${cattle}','individual',1,'unknown' from generate_series(1,49) g`);
    const next=(id)=>({action:'create',requestId:id,fields:group});
    const cap=await Promise.all([write(charlie,next('d7100000-0000-4000-8000-000000000003')),write(charlie,next('d7100000-0000-4000-8000-000000000004'))]);
    assert.deepEqual(cap.map(x=>x.state).sort(),['quota','saved']);
    assert.equal((await read(charlie)).profiles.length,50);
    await assert.rejects(()=>sql("set role authenticated; select * from vetit_animals.profiles"),/permission denied/);
    await assert.rejects(()=>sql("set role anon;select public.vetit_my_animal_profiles()"),/permission denied/);
    await assert.rejects(()=>sql("set role vetit_animals_runtime;update public.animal_species set display_name='Not permitted'"),/permission denied/);
    await assert.rejects(()=>sql("set role vetit_animals_runtime;update public.bookings set status='completed'"),/permission denied/);
  });
  if(fullMarketplace) await t.test('care reminders: private profile scope, recurring dates, exact retry and linked cleanup',async()=>{
    await sql(await readFile(new URL('../supabase/test-project/customer-animal-reminders.proposal.sql',import.meta.url),'utf8'));
    const rpc=async(actor,fn,value,claims={})=>JSON.parse(await sql(`set role authenticated;set request.jwt.claim.sub='${actor}';set request.jwt.claims='${JSON.stringify(claims)}';select public.${fn}(${value===undefined?'':"'"+JSON.stringify(value)+"'::jsonb"});`));
    const read=(actor,claims={})=>rpc(actor,'vetit_my_animal_reminders',undefined,claims);
    const write=(actor,c,claims={})=>rpc(actor,'vetit_animal_reminder_command',c,claims);
    const animal=(actor,c)=>rpc(actor,'vetit_animal_profile_command',c);
    const dog='d7000000-0000-4000-8000-000000000001',cattle='d7000000-0000-4000-8000-000000000002';
    const a=await animal(alice,{action:'create',requestId:'d7300000-0000-4000-8000-000000000001',fields:{name:'Reminder dog',speciesId:dog,profileKind:'individual',animalCount:1,sex:'unknown',breed:null,birthMonth:null}});
    const b=await animal(bob,{action:'create',requestId:'d7300000-0000-4000-8000-000000000002',fields:{name:'Reminder herd',speciesId:cattle,profileKind:'group',animalCount:20,sex:'mixed',breed:null,birthMonth:null}});
    assert.equal(a.state,'saved');assert.equal(b.state,'saved');
    const base=await read(alice);assert.equal(base.profiles.length,1);assert.equal(base.reminders.length,0);
    assert.equal((await read(alice,{is_anonymous:true})).state,'restricted');
    const today=base.today;const plus=(n)=>{const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
    const f={profileId:a.profileId,category:'food_stock',label:'Check supplies',dueOn:plus(7),repeat:'weekly'};
    const create={action:'create',requestId:'d7400000-0000-4000-8000-000000000001',fields:f};
    assert.equal((await write(bob,create)).state,'not_found');
    assert.equal((await write(alice,{...create,fields:{...f,profileId:b.profileId}})).state,'not_found');
    assert.equal((await write(alice,{...create,fields:{...f,dueOn:plus(-1)}})).state,'invalid_request');
    assert.equal((await write(alice,{...create,fields:{...f,dueOn:'2026-02-30'}})).state,'invalid_request');
    assert.equal((await write(alice,{...create,fields:{...f,label:'Email user@example.com'}})).state,'invalid_request');
    assert.equal((await write(alice,{...create,actorId:bob})).state,'invalid_request');
    const [first,retry]=await Promise.all([write(alice,create),write(alice,create)]);
    assert.equal(first.state,'saved');assert.deepEqual(first,retry);
    assert.equal((await read(bob)).reminders.length,0);assert.equal((await read(owner,{app_metadata:{vetit_admin:true}})).reminders.length,0);
    const modified={action:'update',reminderId:first.reminderId,revision:1,fields:{...f,label:'Check feed supplies'}};
    assert.equal((await write(bob,modified)).state,'not_found');
    const edited=await write(alice,modified);assert.equal(edited.revision,2);assert.deepEqual(await write(alice,modified),edited);
    assert.equal((await write(alice,{...modified,fields:{...f,label:'Stale'}})).state,'conflict');
    const done={action:'complete',reminderId:first.reminderId,revision:2,confirmed:true};
    assert.equal((await write(alice,{...done,confirmed:false})).state,'invalid_request');
    const rescheduled=await write(alice,done);assert.equal(rescheduled.state,'rescheduled');assert.equal(rescheduled.reminder.dueOn,plus(14));assert.deepEqual(await write(alice,done),rescheduled);
    assert.equal(await sql("select vetit_animals.reminder_next(date '2025-01-31','monthly',31,date '2025-01-31')::text"),'2025-02-28');
    assert.equal(await sql("select vetit_animals.reminder_next(date '2025-02-28','monthly',31,date '2025-02-28')::text"),'2025-03-31');
    assert.equal(await sql("select vetit_animals.reminder_next(date '2028-01-31','monthly',31,date '2028-01-31')::text"),'2028-02-29');
    assert.equal(await sql("select vetit_animals.reminder_next(date '2025-01-01','weekly',1,date '2025-01-20')::text"),'2025-01-22');
    assert.equal(await sql("select vetit_animals.reminder_next(date '2025-01-01','daily',1,date '2025-01-20')::text"),'2025-01-21');
    const onceCreate={action:'create',requestId:'d7400000-0000-4000-8000-000000000002',fields:{...f,category:'vet_visit',label:null,dueOn:today,repeat:'none'}};
    const once=await write(alice,onceCreate);assert.equal(once.state,'saved');
    const onceDone=await write(alice,{action:'complete',reminderId:once.reminderId,revision:1,confirmed:true});
    assert.equal(onceDone.state,'completed');assert.equal(onceDone.reminder.status,'completed');
    const remove={action:'remove',reminderId:once.reminderId,revision:2,confirmed:true};
    const removed=await write(alice,remove);assert.equal(removed.state,'removed');assert.deepEqual(await write(alice,remove),removed);
    assert.equal((await write(alice,onceCreate)).state,'not_found');
    assert.equal(await sql(`select (label is null and due_on is null and category is null and repeat_rule is null and last_completed_at is null)::text from vetit_animals.reminders where id='${once.reminderId}'`),'true');
    const raceCreate={...create,requestId:'d7400000-0000-4000-8000-000000000003'};
    const race=await Promise.all([write(alice,raceCreate),animal(alice,{action:'delete',profileId:a.profileId,revision:1,confirmed:true})]);
    assert.ok(['saved','not_found'].includes(race[0].state));assert.equal(race[1].state,'deleted');
    assert.equal((await read(alice)).reminders.length,0);
    assert.equal(await sql(`select count(*) from vetit_animals.reminders where profile_id='${a.profileId}'`),'0');
    assert.equal((await write(alice,create)).state,'not_found');
    await assert.rejects(()=>sql("set role authenticated;select * from vetit_animals.reminders"),/permission denied/);
    await assert.rejects(()=>sql("set role anon;select public.vetit_my_animal_reminders()"),/permission denied/);
    await assert.rejects(()=>sql("set role vetit_animals_runtime;update public.bookings set status='completed'"),/permission denied/);
  });
  if(fullMarketplace) await t.test('seller stock health: bounded attention and all pages, role scope, reviewed threshold audit and race',async()=>{
    await sql(await readFile(new URL('../supabase/test-project/seller-stock-health.proposal.sql',import.meta.url),'utf8'));
    const stockId=n=>'d7900000-0000-4000-8000-'+String(n).padStart(12,'0');
    await sql(`insert into public.business_memberships(business_id,profile_id,member_role) values ('${stockForeignBusiness}','${charlie}','owner'),('${business}','${bob}','fulfillment_manager');
      insert into public.inventory_levels(id,business_id,product_variant_id,stock_location,quantity_on_hand,quantity_reserved,low_stock_threshold,updated_at)
       select ('d7900000-0000-4000-8000-'||lpad(g::text,12,'0'))::uuid,'${business}','${returnVariant}','loc-'||g,
       10,case when g=1 then 10 when g=2 then 7 else 0 end,case when g in (1,3) then null when g=2 then 3 else 10 end,'2026-12-01T00:00:00Z' from generate_series(1,30) g;
      insert into public.inventory_levels(id,business_id,product_variant_id,stock_location,quantity_on_hand,quantity_reserved,low_stock_threshold)
       values ('${stockId(31)}','${stockForeignBusiness}','${stockForeignVariant}',null,0,0,null),
              ('${stockId(32)}','${business}','${stockForeignVariant}','mismatched-business',0,0,null),
              ('${stockId(33)}','${stockForeignBusiness}','${stockInactiveVariant}',null,0,0,null);`);
    const rpc=async(actor,call,claims={})=>JSON.parse(await sql(`set role authenticated; set request.jwt.claim.sub='${actor}';set request.jwt.claims='${JSON.stringify(claims)}';select public.${call};`));
    const read=(actor,view='attention',after=null,claims={})=>rpc(actor,`vetit_seller_stock_health('${view}',${after?"'"+after+"'":'null'})`,claims);
    const save=(actor,row,threshold)=>rpc(actor,`vetit_set_stock_threshold('${row.id}',${row.threshold??'null'},'${row.updatedAt}',${threshold??'null'})`);
    const first=await read(owner),second=await read(owner,'attention',first.nextAfter);
    assert.equal(first.rows.length,25);assert.equal(first.nextAfter,first.rows[24].id);
    assert.equal(second.rows.length,4);assert.equal(second.nextAfter,null);
    const ids=[...first.rows,...second.rows].map(r=>r.id);assert.equal(new Set(ids).size,29);assert.ok(!ids.includes(stockId(3))&&!ids.includes(stockId(31))&&!ids.includes(stockId(32)));
    const all=await read(owner,'all'),tail=await read(owner,'all',all.nextAfter);assert.equal(all.rows.length+tail.rows.length,30);
    const search=(actor,sku,view='all',after=null,claims={})=>rpc(actor,`vetit_seller_stock_health_search('${view}',${after?"'"+after+"'":'null'},$sku$${sku}$sku$)`,claims);
    const exact=await search(owner,'RETURN-TEST'),exactTail=await search(owner,'RETURN-TEST','all',exact.nextAfter);
    assert.equal(exact.skuFilter,'RETURN-TEST');assert.equal(exact.rows.length,25);assert.equal(exactTail.rows.length,5);
    assert.deepEqual([...exact.rows,...exactTail.rows].map(r=>r.id),[...all.rows,...tail.rows].map(r=>r.id));assert.ok(exact.rows.every(r=>r.sku==='RETURN-TEST'));
    assert.equal((await search(owner,'RETURN-TEST','attention')).rows.length,25);
    for(const sku of ['return-test','RETURN-%','RETURN-TEST_','FOREIGN-STOCK-TEST'])assert.deepEqual((await search(owner,sku)).rows,[]);
    assert.deepEqual((await search(charlie,'FOREIGN-STOCK-TEST')).rows.map(r=>r.id),[stockId(31)]);
    assert.deepEqual((await search(charlie,'RETURN-TEST')).rows,[]);assert.deepEqual((await search(charlie,'INACTIVE-STOCK-TEST')).rows,[]);
    assert.equal((await search(alice,'RETURN-TEST')).state,'restricted');
    await assert.rejects(()=>search(owner,' RETURN-TEST'),/Invalid SKU filter/);await assert.rejects(()=>search(owner,'x'.repeat(129)),/Invalid SKU filter/);
    await assert.rejects(()=>sql("set role anon;select public.vetit_seller_stock_health_search('all',null,'RETURN-TEST')"),/permission denied/);

    assert.equal(all.rows[0].status,'out');assert.equal(all.rows[1].unreserved,3);assert.equal(all.rows[1].status,'low');assert.equal(all.rows[2].status,'unconfigured');
    assert.deepEqual((await read(charlie)).rows.map(r=>r.id),[stockId(31)]);assert.equal((await read(alice)).state,'restricted');assert.equal((await read(manager)).state,'restricted');
    assert.equal((await read(bob)).rows.length,25);await assert.rejects(()=>read(owner,'all',null,{is_anonymous:true}),/Authentication required/);
    const row=all.rows.find(r=>r.id===stockId(3));await assert.rejects(()=>save(charlie,row,10),/access denied/i);await assert.rejects(()=>save(manager,row,10),/access denied/i);await assert.rejects(()=>save(owner,row,10000001),/Invalid threshold/);
    const saved=await save(bob,row,10);assert.equal(saved.threshold,10);assert.equal(saved.actorId,bob);
    await assert.rejects(()=>save(owner,row,5),/Stock changed/);
    const changed=(await read(owner,'all')).rows.find(r=>r.id===row.id);assert.equal(changed.status,'low');assert.equal(changed.onHand,10);assert.equal(changed.reserved,0);
    const race=await Promise.allSettled([save(owner,changed,5),save(bob,changed,null)]);assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(await sql(`select count(*) from vetit_stock_health.threshold_events where stock_id='${row.id}';`),'2');
    assert.equal(await sql(`select quantity_on_hand||':'||quantity_reserved from public.inventory_levels where id='${row.id}';`),'10:0');
    assert.equal(await sql(`select count(*) from public.inventory_movements where inventory_level_id='${row.id}';`),'0');
    assert.deepEqual((await read(charlie,'all')).rows.map(r=>r.id),[stockId(31)]);
    await assert.rejects(()=>sql("set role authenticated;select * from vetit_stock_health.threshold_events"),/permission denied/);
    await assert.rejects(()=>sql("set role anon;select public.vetit_seller_stock_health('all',null)"),/permission denied/);
    await sql(`delete from public.business_memberships where (business_id='${business}' and profile_id='${bob}') or (business_id='${stockForeignBusiness}' and profile_id='${charlie}')`);
  });
  if(fullMarketplace) await t.test('seller bulk stock: all-or-none changes, role scope, reservations, ledger and reversed concurrent batches',async()=>{
    for(const name of ['seller-inventory-review.proposal.sql','seller-bulk-stock.proposal.sql'])await sql(await readFile(new URL('../supabase/test-project/'+name,import.meta.url),'utf8'));
    const stockId=n=>'d7900000-0000-4000-8000-'+String(n).padStart(12,'0');
    const rpc=async(actor,call,claims={})=>JSON.parse(await sql(`set role authenticated;set request.jwt.claim.sub='${actor}';set request.jwt.claims='${JSON.stringify(claims)}';select public.${call};`));
    const rows=async()=> (await rpc(owner,"vetit_seller_stock_health('all',null)")).rows;
    const review=(r,quantity,actor=owner)=>({stockId:r.id,businessId:r.businessId,productVariantId:r.variantId,stockLocation:r.location,expectedActorId:actor,expectedOnHand:r.onHand,expectedReserved:r.reserved,expectedUpdatedAt:r.updatedAt,quantityOnHand:quantity,confirmed:true});
    const batch=(actor,commands,claims={})=>rpc(actor,`vetit_adjust_stock_batch($batch$${JSON.stringify(commands)}$batch$::jsonb)`,claims);
    const ledger=()=>sql(`select count(*) from public.inventory_movements where inventory_level_id in ('${stockId(1)}','${stockId(2)}','${stockId(4)}') and reason='seller_stock_adjustment'`);
    const initial=await rows(),r1=initial.find(r=>r.id===stockId(1)),r2=initial.find(r=>r.id===stockId(2)),r4=initial.find(r=>r.id===stockId(4));
    const initialCount=Number(await ledger()),cmd1=review(r1,15),cmd2=review(r2,9),cmd4=review(r4,11);
    const outcome=await batch(owner,[cmd2,cmd1]);
    assert.equal(outcome.state,'updated');assert.equal(outcome.actorId,owner);assert.equal(outcome.receipts.length,2);
    assert.deepEqual(outcome.receipts.map(r=>[r.stockId,r.quantityOnHand,r.quantityReserved]),[[r1.id,15,10],[r2.id,9,7]]);
    assert.equal(Number(await ledger()),initialCount+2);
    const current=await rows(),new2=current.find(r=>r.id===r2.id);
    // Row 2 changes first in sorted order; stale row 4 causes full rollback.
    await batch(owner,[cmd4]);
    const before=Number(await ledger());
    await assert.rejects(()=>batch(owner,[review(new2,12),cmd4]),/Stock changed/);
    assert.equal((await rows()).find(r=>r.id===r2.id).onHand,9);assert.equal(Number(await ledger()),before);
    await assert.rejects(()=>batch(owner,[review(new2,6)]),/invalid|reserved/i);
    await assert.rejects(()=>batch(owner,[review(new2,12),review(new2,13)]),/Duplicate/);
    await assert.rejects(()=>batch(owner,[review(new2,12,alice)]),/access denied/i);
    await assert.rejects(()=>batch(alice,[review(new2,12,alice)]),/access denied/i);
    await assert.rejects(()=>batch(owner,[{...review(new2,12),businessId:stockForeignBusiness}]),/unavailable|denied/i);
    await assert.rejects(()=>batch(owner,[review(new2,12)],{is_anonymous:true}),/Authentication required/);
    await assert.rejects(()=>sql("set role anon;select public.vetit_adjust_stock_batch('[]'::jsonb)"),/permission denied/);
    const fresh4=(await rows()).find(r=>r.id===r4.id);
    const race=await Promise.allSettled([batch(owner,[review(new2,12),review(fresh4,14)]),batch(owner,[review(fresh4,16),review(new2,13)])]);
    assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(Number(await ledger()),before+2);
    const after=await rows(),pair=[after.find(r=>r.id===r2.id).onHand,after.find(r=>r.id===r4.id).onHand];
    assert.ok(JSON.stringify(pair)==='[12,14]'||JSON.stringify(pair)==='[13,16]');
    assert.equal(after.find(r=>r.id===r2.id).reserved,7);
  });
  if(process.env.VETIT_APPOINTMENT_OPERATIONS_TESTS==='1') await testAppointmentOperations(t,sql,command);
});
