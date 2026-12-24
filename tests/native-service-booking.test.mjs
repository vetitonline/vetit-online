import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createNativeServiceBooking,indiaWaitlistWindow} from '../mobile/src/service-booking.js';
import * as appointmentSlots from '../src/lib/services/appointment-slots.js';
import {INITIAL_APPOINTMENT_POLICY} from '../src/lib/services/appointment-lifecycle.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),service=id(2),slot=id(3),booking=id(4),entry=id(5),origin='https://test.example.invalid';
const starts='2099-01-03T10:00:00Z',ends='2099-01-03T10:30:00Z',quote={title:'Synthetic consultation',priceMinor:25000,currencyCode:'INR',policy:INITIAL_APPOINTMENT_POLICY};
function mount(platform){
 let value={bookings:[],waitlist:[],offers:[],truncated:false},writes=0,managed=0,closed=0,signIns=0;
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'synthetic'}),subscribe:()=>()=>{}};
 const modules={'../../src/lib/services/appointment-slots.js':appointmentSlots,'./service-booking.js':{indiaWaitlistWindow,createNativeServiceBooking:options=>createNativeServiceBooking({...options,readPolicy:async()=>quote,readSlots:async()=>({state:'available',serviceListingId:service,slots:[{id:slot,startsAt:starts,endsAt:ends}],truncated:false}),read:async()=>value,send:async cmd=>{
  writes++;
  if(cmd.action==='book'){
   value={...value,bookings:[{id:booking,customer_profile_id:actor,service_listing_id:service,appointment_slot_id:slot,status:'requested',lifecycle_revision:1,lifecycle_policy_snapshot:INITIAL_APPOINTMENT_POLICY,requested_start:starts,requested_end:ends,price_minor:25000,currency_code:'INR'}]};return{bookingId:booking};
  }
  value={...value,waitlist:[{id:entry,customer_profile_id:actor,service_listing_id:service,status:'waiting',starts_at:cmd.startsAt,ends_at:cmd.endsAt}]};return{entryId:entry};
 }})}};
 const ui=mountNativeComponent('NativeServiceBooking.tsx','NativeServiceBooking',{session,apiBaseUrl:origin,testApiOrigin:origin,serviceListingId:service,language:'en',onSignIn:()=>{signIns++;},onManage:()=>{managed++;},onClose:()=>{closed++;}},modules,{Platform:{OS:platform}});
 const settle=async()=>{for(let i=0;i<5;i++)await drainNativeTasks();ui.render();};
 const time=v=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(v));
 return{ui,settle,time,writes:()=>writes,managed:()=>managed,closed:()=>closed,signIns:()=>signIns};
}
for(const platform of ['ios','android'])test(`Native service booking reviews price and terms and confirms a request on ${platform}`,async()=>{
 const f=mount(platform);await f.settle();assert.match(f.ui.text(),/Synthetic consultation/);assert.match(f.ui.text(),/No payment is collected/);
 f.ui.button(`${f.time(starts)} – ${f.time(ends)} · IST`).props.onPress();f.ui.render();
 assert.match(f.ui.text(),/Review request/);assert.equal(f.writes(),0);f.ui.button('Confirm request').props.onPress();await f.settle();
 assert.equal(f.writes(),1);assert.match(f.ui.text(),/Provider confirmation is still required/);f.ui.button('My appointments').props.onPress();assert.equal(f.managed(),1);assert.deepEqual(f.ui.openedLinks,[]);f.ui.unmount();
});
test('native waiting-list date form validates and confirms only enrollment, not booking',async()=>{
 const f=mount('android');await f.settle();f.ui.button('Join waiting list').props.onPress();f.ui.render();assert.match(f.ui.text(),/Choose a valid future date window/);
 f.ui.input('First date (YYYY-MM-DD)','2099-01-03');f.ui.input('Last date (YYYY-MM-DD)','2099-01-04');f.ui.button('Join waiting list').props.onPress();f.ui.render();assert.match(f.ui.text(),/review the actual offer/);assert.equal(f.writes(),0);
 f.ui.button('Confirm request').props.onPress();await f.settle();assert.equal(f.writes(),1);assert.match(f.ui.text(),/No appointment is booked yet/);f.ui.appState('background');assert.doesNotMatch(f.ui.text(),/Synthetic consultation/);assert.match(f.ui.text(),/Sign in/);f.ui.unmount();
});
test('Services tab uses shared native session and explicit in-app sign-in and appointment navigation',()=>{
 const app=readFileSync(new URL('../mobile/App.tsx',import.meta.url),'utf8');
 assert.match(app,/<NativeServiceBooking key=\{service.id\} session=\{nativeModeration.session\}/);
 assert.match(app,/onSignIn=\{\(\)=>\{setBookingService\(null\);setAccountScreen\('profile'\);setTab\('account'\);\}\}/);
 assert.match(app,/onManage=\{\(\)=>\{setBookingService\(null\);setAccountScreen\('appointments'\);setTab\('account'\);\}\}/);
});
for(const platform of ['ios','android'])test(`Native customer calendar reaches and books the later page on ${platform}`,async()=>{
 const day=appointmentSlots.indiaSlotDate(Date.now()+86400000),start=day+'T03:30:00.000Z',end=day+'T04:00:00.000Z';
 const rows=Array.from({length:51},(_,i)=>({id:id(200+i),startsAt:start,endsAt:end})),target=rows[50],reads=[],writes=[];
 let data={bookings:[],waitlist:[],offers:[],truncated:false};
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'synthetic'}),subscribe:()=>()=>{}};
 const readSlots=async options=>{
  reads.push(options);const list=options.slotId?rows.filter(r=>r.id===options.slotId):options.localDate?(options.afterId?rows.slice(50):rows.slice(0,50)):rows.slice(0,50);
  const more=Boolean(options.localDate&&!options.afterId);
  return{state:list.length?'available':'empty',serviceListingId:service,slots:list,truncated:more,...(options.localDate?{localDate:options.localDate,nextCursor:more?{afterStart:rows[49].startsAt,afterId:rows[49].id}:null}:{})};
 };
 const modules={'../../src/lib/services/appointment-slots.js':appointmentSlots,'./service-booking.js':{indiaWaitlistWindow,createNativeServiceBooking:options=>createNativeServiceBooking({...options,readPolicy:async()=>quote,readSlots,read:async()=>data,send:async cmd=>{
  writes.push(cmd);data={...data,bookings:[{id:booking,customer_profile_id:actor,service_listing_id:service,appointment_slot_id:target.id,status:'requested',lifecycle_revision:1,lifecycle_policy_snapshot:INITIAL_APPOINTMENT_POLICY,requested_start:start,requested_end:end,price_minor:25000,currency_code:'INR'}]};return{bookingId:booking};
 }})}};
 const ui=mountNativeComponent('NativeServiceBooking.tsx','NativeServiceBooking',{session,apiBaseUrl:origin,testApiOrigin:origin,serviceListingId:service,language:'en',onSignIn(){},onManage(){},onClose(){}},modules,{Platform:{OS:platform}});
 const settle=async()=>{for(let i=0;i<3;i++)await drainNativeTasks();ui.render();};
 await settle();ui.input('Appointment date (YYYY-MM-DD)',day);ui.render();ui.button('Show date availability').props.onPress();await settle();assert.match(ui.text(),/Page 1/);
 ui.button('Next appointment page').props.onPress();await settle();assert.match(ui.text(),/Page 2/);assert.equal(reads.at(-1).afterId,rows[49].id);
 const time=v=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(v));
 ui.button(time(start)+' – '+time(end)+' · IST').props.onPress();ui.render();assert.equal(writes.length,0);
 ui.button('Confirm request').props.onPress();await settle();assert.equal(reads.at(-1).slotId,target.id);assert.equal(writes[0].slotId,target.id);assert.match(ui.text(),/Provider confirmation is still required/);ui.unmount();
});
