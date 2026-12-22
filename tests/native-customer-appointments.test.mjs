import test from 'node:test';
import assert from 'node:assert/strict';
import {createCustomerAppointments,customerAppointmentActions} from '../mobile/src/customer-appointments.js';
import {INITIAL_APPOINTMENT_POLICY} from '../src/lib/services/appointment-lifecycle.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),booking=id(2),slot=id(3),service=id(4),entry=id(5),offer=id(6),origin='https://test.example.invalid';
const starts='2099-01-03T10:00:00Z',ends='2099-01-03T10:30:00Z',expiry='2099-01-02T10:00:00Z';
const row={id:booking,customer_profile_id:actor,service_listing_id:service,appointment_slot_id:slot,status:'requested',lifecycle_revision:1,lifecycle_policy_snapshot:INITIAL_APPOINTMENT_POLICY,requested_start:starts,requested_end:ends,price_minor:10000,currency_code:'INR'};
const wait={id:entry,customer_profile_id:actor,service_listing_id:service,status:'waiting',starts_at:starts,ends_at:ends};
const offered={id:offer,entry_id:entry,slot_id:slot,booking_id:null,customer_profile_id:actor,status:'offered',policy_snapshot:INITIAL_APPOINTMENT_POLICY,starts_at:starts,ends_at:ends,expires_at:expiry,price_minor:10000,currency_code:'INR'};
for(const platform of ['ios','android'])test(`Customer appointment cancellation is reviewed then verified in app on ${platform}`,async()=>{
 let value={bookings:[row],waitlist:[wait],offers:[offered],truncated:false},writes=0;
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'synthetic'}),subscribe:()=>()=>{}};
 const modules={'./customer-appointments.js':{customerAppointmentActions,createCustomerAppointments:options=>createCustomerAppointments({...options,read:async()=>value,send:async cmd=>{writes++;assert.equal(cmd.expectedRevision,1);value={...value,bookings:[{...row,status:'cancelled',lifecycle_revision:2}]};return{bookingId:booking,status:'cancelled'};}})}};
 const ui=mountNativeComponent('NativeCustomerAppointments.tsx','NativeCustomerAppointments',{session,apiBaseUrl:origin,testApiOrigin:origin,language:'ta'},modules,{Platform:{OS:platform}});
 const settle=async()=>{for(let i=0;i<3;i++)await drainNativeTasks();ui.render();};
 await settle();assert.match(ui.text(),/Waiting-list offers/);assert.ok(ui.button('Accept offer'));assert.ok(ui.button('Leave waiting list'));
 ui.button('Cancel appointment').props.onPress();ui.render();assert.match(ui.text(),/Review this change/);assert.match(ui.text(),/Refunds require review/);assert.equal(writes,0);
 ui.button('Keep unchanged').props.onPress();ui.render();assert.equal(writes,0);
 ui.button('Cancel appointment').props.onPress();ui.render();ui.button('Confirm appointment change').props.onPress();await settle();
 assert.equal(writes,1);assert.match(ui.text(),/Change verified in refreshed records/);assert.match(ui.text(),/Cancelled/);assert.equal(ui.button('Cancel appointment'),undefined);assert.deepEqual(ui.openedLinks,[]);
 ui.appState('background');assert.doesNotMatch(ui.text(),/Waiting-list offers/);assert.match(ui.text(),/Sign in/);ui.unmount();
});

for(const platform of ['ios','android'])test(`Native replacement appointment selection and confirmation stays in app on ${platform}`,async()=>{
 const replacement=id(7),nextStart='2099-01-04T10:00:00Z',nextEnd='2099-01-04T10:30:00Z';
 let value={bookings:[row],waitlist:[],offers:[],truncated:false},writes=0;
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'synthetic'}),subscribe:()=>()=>{}};
 const modules={'./customer-appointments.js':{customerAppointmentActions,createCustomerAppointments:options=>createCustomerAppointments({...options,read:async()=>value,readSlots:async()=>({state:'available',serviceListingId:service,slots:[{id:replacement,startsAt:nextStart,endsAt:nextEnd}],truncated:false}),send:async cmd=>{
  writes++;assert.deepEqual(cmd,{action:'reschedule',bookingId:booking,slotId:replacement,expectedRevision:1});
  value={...value,bookings:[{...row,appointment_slot_id:replacement,requested_start:nextStart,requested_end:nextEnd,lifecycle_revision:2}]};return{bookingId:booking};
 }})}};
 const ui=mountNativeComponent('NativeCustomerAppointments.tsx','NativeCustomerAppointments',{session,apiBaseUrl:origin,testApiOrigin:origin,language:'en'},modules,{Platform:{OS:platform}});
 const settle=async()=>{for(let i=0;i<4;i++)await drainNativeTasks();ui.render();};
 const time=v=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(v));
 await settle();ui.button('Reschedule appointment').props.onPress();await settle();
 assert.match(ui.text(),/Choose a replacement time/);assert.match(ui.text(),/not reserved/);assert.equal(writes,0);
 ui.button(`Replacement appointment: ${time(nextStart)} – ${time(nextEnd)} · IST`).props.onPress();ui.render();
 assert.match(ui.text(),/Your agreed service price and saved terms stay unchanged/);assert.equal(writes,0);
 ui.button('Confirm appointment change').props.onPress();await settle();
 assert.equal(writes,1);assert.match(ui.text(),/Change verified in refreshed records/);assert.ok(ui.text().includes(time(nextStart)));assert.deepEqual(ui.openedLinks,[]);ui.unmount();
});
