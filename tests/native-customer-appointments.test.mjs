import test from 'node:test';
import assert from 'node:assert/strict';
import {createCustomerAppointments,customerAppointmentActions} from '../mobile/src/customer-appointments.js';
import * as appointmentSlots from '../src/lib/services/appointment-slots.js';
import {INITIAL_APPOINTMENT_POLICY} from '../src/lib/services/appointment-lifecycle.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),booking=id(2),slot=id(3),service=id(4),entry=id(5),offer=id(6),origin='https://test.example.invalid';
const starts='2099-01-03T10:00:00Z',ends='2099-01-03T10:30:00Z',expiry='2099-01-02T10:00:00Z';
const row={id:booking,customer_profile_id:actor,service_listing_id:service,appointment_slot_id:slot,status:'requested',lifecycle_revision:1,lifecycle_policy_snapshot:INITIAL_APPOINTMENT_POLICY,requested_start:starts,requested_end:ends,price_minor:10000,currency_code:'INR'};
const wait={id:entry,customer_profile_id:actor,service_listing_id:service,status:'offered',starts_at:starts,ends_at:ends};
const offered={id:offer,entry_id:entry,slot_id:id(8),booking_id:null,customer_profile_id:actor,status:'offered',policy_snapshot:INITIAL_APPOINTMENT_POLICY,starts_at:starts,ends_at:ends,expires_at:expiry,price_minor:10000,currency_code:'INR'};
for(const platform of ['ios','android'])test(`Customer appointment cancellation is reviewed then verified in app on ${platform}`,async()=>{
 let value={bookings:[row],waitlist:[wait],offers:[offered],truncated:false},writes=0;
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'synthetic'}),subscribe:()=>()=>{}};
 const modules={'../../src/lib/services/appointment-slots.js':appointmentSlots,'./customer-appointments.js':{customerAppointmentActions,createCustomerAppointments:options=>createCustomerAppointments({...options,read:async()=>value,send:async cmd=>{writes++;assert.equal(cmd.expectedRevision,1);value={...value,bookings:[{...row,status:'cancelled',appointment_slot_id:null,lifecycle_revision:2}]};return{bookingId:booking,status:'cancelled'};}})}};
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
 const modules={'../../src/lib/services/appointment-slots.js':appointmentSlots,'./customer-appointments.js':{customerAppointmentActions,createCustomerAppointments:options=>createCustomerAppointments({...options,read:async()=>value,readSlots:async opts=>({state:'available',serviceListingId:service,slots:[{id:replacement,startsAt:nextStart,endsAt:nextEnd}],truncated:false,...(opts.slotId?{slotId:opts.slotId}:{})}),send:async cmd=>{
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

for(const platform of ['ios','android'])test(`Native calendar moves an appointment to a later page on ${platform}`,async()=>{
 const day=appointmentSlots.indiaSlotDate(Date.now()+86400000),start=day+'T03:30:00.000Z',end=day+'T04:00:00.000Z';
 const rows=Array.from({length:51},(_,i)=>({id:id(100+i),startsAt:start,endsAt:end})),target=rows[50],reads=[],writes=[];
 let value={bookings:[row],waitlist:[],offers:[],truncated:false};
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'synthetic'}),subscribe:()=>()=>{}};
 const readSlots=async opts=>{
  reads.push(opts);const slots=opts.slotId?rows.filter(s=>s.id===opts.slotId):opts.localDate?(opts.afterId?rows.slice(50):rows.slice(0,50)):rows;
  const more=Boolean(opts.localDate&&!opts.afterId);
  return{state:slots.length?'available':'empty',serviceListingId:service,slots,truncated:more,...(opts.slotId?{slotId:opts.slotId}:opts.localDate?{localDate:opts.localDate,nextCursor:more?{afterStart:rows[49].startsAt,afterId:rows[49].id}:null}:{})};
 };
 const modules={'../../src/lib/services/appointment-slots.js':appointmentSlots,'./customer-appointments.js':{customerAppointmentActions,createCustomerAppointments:options=>createCustomerAppointments({...options,read:async()=>value,readSlots,send:async cmd=>{
  writes.push(cmd);value={...value,bookings:[{...row,appointment_slot_id:target.id,requested_start:start,requested_end:end,lifecycle_revision:2}]};return{bookingId:booking};
 }})}};
 const ui=mountNativeComponent('NativeCustomerAppointments.tsx','NativeCustomerAppointments',{session,apiBaseUrl:origin,testApiOrigin:origin,language:'en'},modules,{Platform:{OS:platform}});
 const settle=async()=>{for(let i=0;i<4;i++)await drainNativeTasks();ui.render();};
 await settle();ui.button('Reschedule appointment').props.onPress();await settle();ui.input('Replacement date (YYYY-MM-DD)',day);ui.button('Show replacement date availability').props.onPress();await settle();assert.match(ui.text(),/Page 1/);
 ui.button('Next replacement page').props.onPress();await settle();assert.match(ui.text(),/Page 2/);assert.equal(reads.at(-1).afterId,rows[49].id);
 const time=v=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(v));
 ui.button('Replacement appointment: '+time(start)+' – '+time(end)+' · IST').props.onPress();ui.render();assert.match(ui.text(),/agreed service price and saved terms stay unchanged/);assert.equal(writes.length,0);
 ui.button('Confirm appointment change').props.onPress();await settle();assert.equal(reads.at(-1).slotId,target.id);assert.equal(writes[0].slotId,target.id);assert.match(ui.text(),/Change verified in refreshed records/);ui.unmount();
});

for(const platform of ['ios','android'])test(`Native customer reviews and verifies a linked waiting-list offer on ${platform}`,async()=>{
 const selected={...offered,slot_id:id(8)},newBooking=id(9);
 let value={bookings:[],waitlist:[{...wait}],offers:[selected],truncated:false},writes=0;
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'synthetic'}),subscribe:()=>()=>{}};
 const modules={'../../src/lib/services/appointment-slots.js':appointmentSlots,'./customer-appointments.js':{customerAppointmentActions,createCustomerAppointments:options=>createCustomerAppointments({...options,read:async()=>value,send:async(cmd,opts)=>{
  writes++;assert.equal(opts.expectedUserId,actor);assert.deepEqual(cmd,{action:'acceptOffer',offerId:offer});
  value={...value,waitlist:[{...wait,status:'accepted'}],offers:[{...selected,status:'accepted',booking_id:newBooking}],bookings:[{...row,id:newBooking,appointment_slot_id:selected.slot_id}]};return{bookingId:newBooking};
 }})}};
 const ui=mountNativeComponent('NativeCustomerAppointments.tsx','NativeCustomerAppointments',{session,apiBaseUrl:origin,testApiOrigin:origin,language:'en'},modules,{Platform:{OS:platform}});
 const settle=async()=>{for(let i=0;i<4;i++)await drainNativeTasks();ui.render();};
 await settle();ui.button('Accept offer').props.onPress();ui.render();
 assert.match(ui.text(),/Accepting creates an appointment request/);assert.match(ui.text(),/Offer expires/);assert.equal(writes,0);
 ui.button('Confirm appointment change').props.onPress();await settle();assert.equal(writes,1);assert.match(ui.text(),/Change verified in refreshed records/);assert.match(ui.text(),new RegExp(newBooking));assert.equal(ui.button('Accept offer'),undefined);assert.deepEqual(ui.openedLinks,[]);ui.unmount();
});

for(const platform of ['ios','android'])test(`Native departure reviews and closes the held offer on ${platform}`,async()=>{
 let value={bookings:[row],waitlist:[{...wait}],offers:[{...offered}],truncated:false},writes=0;
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'synthetic'}),subscribe:()=>()=>{}};
 const modules={'../../src/lib/services/appointment-slots.js':appointmentSlots,'./customer-appointments.js':{customerAppointmentActions,createCustomerAppointments:options=>createCustomerAppointments({...options,read:async()=>value,send:async(cmd,opts)=>{
  writes++;assert.equal(opts.expectedUserId,actor);assert.deepEqual(cmd,{action:'leaveWaitlist',entryId:entry});
  value={...value,waitlist:[{...wait,status:'left'}],offers:[{...offered,status:'declined'}]};return{status:'left'};
 }})}};
 const ui=mountNativeComponent('NativeCustomerAppointments.tsx','NativeCustomerAppointments',{session,apiBaseUrl:origin,testApiOrigin:origin,language:'en'},modules,{Platform:{OS:platform}});
 const settle=async()=>{for(let i=0;i<4;i++)await drainNativeTasks();ui.render();};
 await settle();ui.button('Leave waiting list').props.onPress();ui.render();assert.match(ui.text(),/releases any held offer/);assert.equal(writes,0);ui.button('Confirm appointment change').props.onPress();await settle();
 assert.equal(writes,1);assert.match(ui.text(),/Change verified in refreshed records/);assert.equal(ui.button('Accept offer'),undefined);assert.equal(ui.button('Leave waiting list'),undefined);assert.ok(ui.button('Cancel appointment'));assert.deepEqual(ui.openedLinks,[]);ui.unmount();
});

for(const platform of ['ios','android'])test(`Provider-reported refund evidence is read-only and review replaces stale evidence on ${platform}`,async()=>{
 const cancelled={...row,status:'cancelled',appointment_slot_id:null,lifecycle_revision:2};
 const finance={bookingId:booking,revision:2,currency:'INR',paymentState:'refunded',amountMinor:10000,refund:{action:'refund',status:'completed',requestedMinor:10000,retainedMinor:0},reviewRequired:false,providerRefund:{status:'processed',amountMinor:10000}};
 let value={bookings:[cancelled],waitlist:[],offers:[],finance:[finance],truncated:false},writes=0;
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'synthetic'}),subscribe:()=>()=>{}};
 const modules={'../../src/lib/services/appointment-slots.js':appointmentSlots,'./customer-appointments.js':{customerAppointmentActions,createCustomerAppointments:options=>createCustomerAppointments({...options,read:async()=>value,send:async()=>{writes++;}})}};
 const ui=mountNativeComponent('NativeCustomerAppointments.tsx','NativeCustomerAppointments',{session,apiBaseUrl:origin,testApiOrigin:origin,language:'en'},modules,{Platform:{OS:platform}});
 const settle=async()=>{for(let i=0;i<3;i++)await drainNativeTasks();ui.render();};
 await settle();
 assert.match(ui.text(),/Provider-reported refund processed/);assert.match(ui.text(),/does not confirm a bank payment or refund/);
 assert.equal(ui.button('Cancel appointment'),undefined);assert.equal(writes,0);
 value={...value,finance:[{...finance,paymentState:'review_required',amountMinor:null,refund:{action:'review',status:'review_required',requestedMinor:null,retainedMinor:null},reviewRequired:true,providerRefund:undefined}]};
 ui.appState('active');await settle();
 assert.match(ui.text(),/Payment records require reconciliation/);assert.doesNotMatch(ui.text(),/Provider-reported refund processed/);assert.equal(writes,0);ui.unmount();
});
