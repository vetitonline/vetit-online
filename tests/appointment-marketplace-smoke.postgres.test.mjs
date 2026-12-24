import test from 'node:test';
import assert from 'node:assert/strict';
import { createNativeServiceBooking } from '../mobile/src/service-booking.js';
import { submitReviewedCustomerReschedule } from '../src/lib/services/customer-slot-browser.js';
import { createCustomerAppointments } from '../mobile/src/customer-appointments.js';
import { createNativeAppointmentNotifications } from '../mobile/src/appointment-notifications.js';
import { projectAppointmentNotifications } from '../src/lib/services/appointment-notifications.js';
import { executePostgresSql } from './appointment-postgres-runner.mjs';
const enabled=process.env.VETIT_APPOINTMENT_DB_TESTS==='1';
const selectedCase=process.env.VETIT_MARKETPLACE_SMOKE_CASE;
const caseOptions=key=>({skip:!!selectedCase&&selectedCase!==key});
const owner='10000000-0000-4000-8000-000000000001',alice='10000000-0000-4000-8000-000000000002',bob='10000000-0000-4000-8000-000000000003';
const business='20000000-0000-4000-8000-000000000001',service='40000000-0000-4000-8000-000000000001';
let connection;
const sql=source=>executePostgresSql(source,{connection,executable:process.env.VETIT_TEST_PSQL||'psql'});
const actorSql=(actor,source)=>sql(`set role authenticated; set request.jwt.claim.sub='${actor}'; ${source}`);
const command=(actor,input)=>actorSql(actor,`select public.appointment_lifecycle_command('${JSON.stringify(input).replaceAll("'","''")}'::jsonb);`).then(JSON.parse);
test('supplementary marketplace appointment boundaries in the isolated composed schema',{skip:!enabled},async t=>{
  const url=new URL(process.env.VETIT_APPOINTMENT_TEST_DATABASE_URL||'');
  assert.ok(['postgres:','postgresql:'].includes(url.protocol)&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&/^\/vetit_disposable_marketplace_[a-z0-9_]+$/.test(url.pathname)&&!url.password&&!url.search&&!url.hash,'Dedicated local composed-schema test database required.');
  connection=url.toString();
  await t.test('customer dashboard is owned, provider dashboard is authorised and notifications cannot be read by another customer',caseOptions('privacy'),async()=>{
    const own=JSON.parse(await actorSql(alice,'select public.appointment_lifecycle_dashboard(null);'));
    assert.ok(own.bookings.length>0);assert.ok(own.notifications.length>0);
    const foreign=JSON.parse(await actorSql(bob,'select public.appointment_lifecycle_dashboard(null);'));
    const ownIds=new Set(own.bookings.map(b=>b.id));assert.ok(foreign.bookings.every(b=>!ownIds.has(b.id)));
    await assert.rejects(()=>actorSql(alice,`select public.appointment_lifecycle_dashboard('${business}');`),/owner|admin|permission|manage/i);
    const notice=own.notifications[0];await assert.rejects(()=>command(bob,{action:'readNotification',notificationId:notice.id}),/not found/i);
    await command(alice,{action:'readNotification',notificationId:notice.id});
    assert.equal(await sql(`select (read_at is not null)::text from vetit_appointments.notifications where id='${notice.id}';`),'true');
  });
  await t.test('stale booking quote rolls back allocation and does not create a booking',caseOptions('quote'),async()=>{
    const startsAt=new Date(Date.now()+70*86400000).toISOString(),endsAt=new Date(Date.parse(startsAt)+1800000).toISOString();
    const {slotId}=await command(owner,{action:'scheduleSlot',serviceListingId:service,startsAt,endsAt,resourceKey:'quote_smoke'});
    await assert.rejects(()=>command(alice,{action:'book',slotId,expectedPriceMinor:1,expectedCurrencyCode:'INR'}),/price changed/i);
    assert.equal(await sql(`select status from public.appointment_slots where id='${slotId}';`),'available');
    assert.equal(await sql(`select count(*) from public.bookings where appointment_slot_id='${slotId}';`),'0');
  });
  await t.test('seller draft RPC remains usable and commerce rejects unpublished products atomically',caseOptions('seller'),async()=>{
    const category='30000000-0000-4000-8000-000000000003';
    const species='70000000-0000-4000-8000-000000000003';
    await sql(`insert into public.categories(id,name,slug,kind) values ('${category}','Smoke products','smoke-products','product') on conflict(id) do nothing;
      insert into public.animal_species(id,display_name,slug) values ('${species}','Smoke dogs','smoke-dogs');
      insert into public.category_species(category_id,species_id) values ('${category}','${species}');`);
    const listing=await actorSql(owner,`select public.save_seller_product(null,'${business}','Smoke product','smoke-product','Local fixture only','${category}',array['${species}']::uuid[],12000,'[]'::jsonb);`);
    assert.match(listing,/^[0-9a-f-]{36}$/);
    assert.equal(await sql(`select moderation_status from public.listings where id='${listing}';`),'draft');
    await assert.rejects(()=>actorSql(alice,`select public.set_my_cart_item('${listing}',null,1,'IN');`),/unavailable|available|published/i);
    assert.equal(await sql(`select count(*) from public.cart_items where listing_id='${listing}';`),'0');
  });
  await t.test('native booking, rescheduling, cancellation and notification readback use actual database records',caseOptions('native'),async()=>{
    const customer='10000000-0000-4000-8000-000000000021';
    await sql(`insert into auth.users(id) values ('${customer}');`);
    const schedule=async(days,key)=>{
      const startsAt=new Date(Date.now()+days*86400000).toISOString();
      const endsAt=new Date(Date.parse(startsAt)+1800000).toISOString();
      return (await command(owner,{action:'scheduleSlot',serviceListingId:service,startsAt,endsAt,resourceKey:key})).slotId;
    };
    const original=await schedule(11,'native_contract_a'),replacement=await schedule(12,'native_contract_b');let websiteReplacement=null;
    const origin='https://test.example.invalid';
    const session={snapshot:()=>({userId:customer}),getSession:async()=>({userId:customer,accessToken:'synthetic-token'}),subscribe:()=>()=>{}};
    const dashboard=()=>actorSql(customer,'select public.appointment_lifecycle_dashboard(null);').then(JSON.parse);
    const read=async opts=>{assert.equal(opts.expectedUserId,customer);return dashboard();};
    const send=async(input,opts)=>{assert.equal(opts.expectedUserId,customer);return command(customer,input);};
    const readPolicy=async serviceId=>{
      assert.equal(serviceId,service);
      return JSON.parse(await sql(`set role anon; select public.appointment_lifecycle_policy('${service}');`));
    };
    const readSlots=async opts=>{
      assert.equal(opts.serviceListingId,service);
      // The updated public transport reads the selected slot by exact ID
      // before dispatch. Keep the real database read under anonymous RLS.
      if(opts.slotId)assert.ok([original,replacement,websiteReplacement].includes(opts.slotId));
      const scope=opts.slotId?`id='${opts.slotId}'`:`id in ('${original}','${replacement}')`;
      const slots=JSON.parse(await sql(`set role anon; select coalesce(jsonb_agg(jsonb_build_object('id',id,'startsAt',starts_at,'endsAt',ends_at) order by starts_at),'[]') from public.appointment_slots where service_listing_id='${service}' and status='available' and ${scope};`));
      return {state:slots.length?'available':'empty',serviceListingId:service,slots,truncated:false,...(opts.slotId?{slotId:opts.slotId}:{})};
    };
    // Surface fixture/permission errors directly before the controller maps
    // transport failures to a user-facing phase.
    assert.equal((await readPolicy(service)).priceMinor,25000);
    assert.deepEqual((await readSlots({serviceListingId:service})).slots.map(s=>s.id),[original,replacement]);
    assert.deepEqual((await readSlots({serviceListingId:service,slotId:replacement})).slots.map(s=>s.id),[replacement]);
    assert.equal(await sql('set role anon; select count(business_id) from public.business_memberships;'),'0');
    const options={session,apiBaseUrl:origin,testApiOrigin:origin,read,send,readSlots};
    let state;
    const booking=createNativeServiceBooking({...options,serviceListingId:service,readPolicy,render:next=>{state=next;}});
    let bookingId;
    try {
      await booking.load();assert.equal(state.phase,'ready');
      assert.equal(booking.prepareBook(original),true);
      await booking.confirm();assert.equal(state.phase,'success');
      bookingId=state.result.id;
    } finally {booking.dispose();}
    const appointments=createCustomerAppointments({...options,render:next=>{state=next;}});
    try {
      await appointments.load();assert.equal(state.phase,'ready');
      assert.equal(state.data.bookings.find(b=>b.id===bookingId).slotId,original);
      await appointments.loadSlots(bookingId);assert.equal(state.phase,'slots');
      assert.equal(appointments.prepareReplacement(replacement),true);
      await appointments.confirm();assert.equal(state.verified,true);
      const moved=state.data.bookings.find(b=>b.id===bookingId);
      assert.equal(moved.slotId,replacement);assert.equal(moved.priceMinor,25000);assert.equal(moved.revision,2);
      // The browser uses the same saved booking/revision but a separately
      // verified account-bound transaction and exact anonymous availability.
      websiteReplacement=await schedule(13,'web_contract_c');
      const exact=await readSlots({serviceListingId:service,slotId:websiteReplacement});assert.equal(exact.slots.length,1);
      const webBooking=(await dashboard()).bookings.find(b=>b.id===bookingId);
      const web=await submitReviewedCustomerReschedule({actorId:customer,booking:webBooking,slot:exact.slots[0],signal:new AbortController().signal,read:async opts=>({...await read(opts),actorId:customer}),send});
      assert.match(web.message,/rescheduled and verified/);
      await appointments.load();
      const webMoved=state.data.bookings.find(b=>b.id===bookingId);
      assert.equal(webMoved.slotId,websiteReplacement);assert.equal(webMoved.priceMinor,25000);assert.equal(webMoved.revision,3);assert.deepEqual(webMoved.policy,moved.policy);

      assert.equal(appointments.prepare('cancel',bookingId),true);
      await appointments.confirm();assert.equal(state.verified,true);
      assert.equal(state.data.bookings.find(b=>b.id===bookingId).status,'cancelled');
    } finally {appointments.dispose();}
    const inbox=createNativeAppointmentNotifications({...options,read:async opts=>projectAppointmentNotifications(await read(opts),customer),render:next=>{state=next;}});
    try {
      await inbox.load();assert.equal(state.phase,'ready');
      const notice=state.notifications.find(n=>n.event_type==='cancelled'&&n.read_at===null);
      assert.ok(notice);await inbox.markRead(notice.id);assert.equal(state.phase,'ready');
      assert.ok(state.notifications.find(n=>n.id===notice.id).read_at);
      assert.equal(await sql(`select (read_at is not null)::text from vetit_appointments.notifications where id='${notice.id}';`),'true');
    } finally {inbox.dispose();}
  });
  await t.test('public policy works while legal business names and customer data stay private',caseOptions('public'),async()=>{
    const policy=JSON.parse(await sql(`set role anon; select public.appointment_lifecycle_policy('${service}');`));
    assert.equal(policy.currencyCode,'INR');assert.equal(policy.policy.offerExpiryMinutes,15);
    await assert.rejects(()=>sql('set role anon; select legal_name from public.businesses;'),/permission denied/i);
    await assert.rejects(()=>sql('set role anon; select * from vetit_appointments.notifications;'),/permission denied/i);
    assert.equal(await sql('select count(*) from vetit_appointments.notification_outbox where status <> \'disabled\';'),'0');
  });
});
