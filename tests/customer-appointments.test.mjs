import test from 'node:test';
import assert from 'node:assert/strict';
import {createCustomerAppointments,projectCustomerAppointments,customerAppointmentActions} from '../mobile/src/customer-appointments.js';
import {INITIAL_APPOINTMENT_POLICY} from '../src/lib/services/appointment-lifecycle.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),other=id(2),booking=id(3),entry=id(4),offer=id(5),slot=id(6),service=id(7),acceptedBooking=id(8);
const starts='2030-01-03T10:00:00Z',ends='2030-01-03T10:30:00Z',expiry='2030-01-02T10:00:00Z',now=()=>Date.parse('2030-01-01T10:00:00Z');
const policy={...INITIAL_APPOINTMENT_POLICY,marketCode:'IN'};
const row={id:booking,customer_profile_id:owner,service_listing_id:service,appointment_slot_id:id(9),status:'requested',lifecycle_revision:1,lifecycle_policy_snapshot:policy,requested_start:starts,requested_end:ends,price_minor:25000,currency_code:'INR',private:'never'};
const w={id:entry,customer_profile_id:owner,service_listing_id:service,status:'offered',starts_at:starts,ends_at:ends};
const o={id:offer,customer_profile_id:owner,entry_id:entry,slot_id:slot,booking_id:null,status:'offered',policy_snapshot:policy,starts_at:starts,ends_at:ends,expires_at:expiry,price_minor:25000,currency_code:'INR'};
const data=()=>({bookings:[{...row}],waitlist:[{...w}],offers:[{...o}],truncated:false,notifications:[{private:'never'}]});
function session(){let identity=owner;const listeners=new Set();return{snapshot:()=>({userId:identity}),getSession:async()=>({userId:identity,accessToken:'synthetic-token'}),subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},change:id=>{identity=id;for(const fn of listeners)fn(id?{userId:id}:null);}};}
const origin='https://test.example.invalid',tick=()=>new Promise(r=>setImmediate(r));
function setup(options={}){
 const s=options.session??session(),states=[];
 const controller=createCustomerAppointments({session:s,apiBaseUrl:origin,testApiOrigin:origin,now,render:v=>states.push(v),read:async()=>data(),send:async()=>{throw Error('Unexpected write');},...options});
 return {controller,s,states};
}
test('customer projection rejects all wrong-owner rows, duplicate identifiers and malformed timing; strips private details',()=>{
 const result=projectCustomerAppointments(data(),owner);
 assert.equal(result.bookings[0].priceMinor,25000);assert.equal(result.offers[0].id,offer);assert.doesNotMatch(JSON.stringify(result),/private|customer_profile_id|never/);
 for(const key of ['bookings','waitlist','offers']){
  const bad=data();bad[key][0].customer_profile_id=other;assert.throws(()=>projectCustomerAppointments(bad,owner));
  const dup=data();dup[key].push(dup[key][0]);assert.throws(()=>projectCustomerAppointments(dup,owner));
 }
 const bad=data();bad.offers[0].ends_at='2030-01-03T09:00:00Z';assert.throws(()=>projectCustomerAppointments(bad,owner));
});
test('cancellation respects saved policy and notice, historical records are not actionable, expired offers cannot be accepted',()=>{
 const view=projectCustomerAppointments(data(),owner);
 assert.deepEqual(customerAppointmentActions('bookings',view.bookings[0],now()),['cancel','reschedule']);
 assert.deepEqual(customerAppointmentActions('bookings',{...view.bookings[0],policy:null},now()),[]);
 assert.deepEqual(customerAppointmentActions('bookings',view.bookings[0],Date.parse(starts)-1000),[]);
 assert.deepEqual(customerAppointmentActions('offers',view.offers[0],Date.parse(expiry)),[]);
 assert.deepEqual(customerAppointmentActions('waitlist',view.waitlist[0],now()),['leaveWaitlist']);
});
test('cancellation requires explicit review, same customer/revision, fresh cancelled readback and no duplicate dispatch',async()=>{
 let value=data(),writes=0,finish;
 const f=setup({read:async opts=>{assert.equal(opts.expectedUserId,owner);return value;},send:async(cmd,opts)=>{
  writes++;assert.equal(opts.expectedUserId,owner);assert.deepEqual(cmd,{action:'cancel',bookingId:booking,expectedRevision:1,providerCancellation:false});
  await new Promise(r=>{finish=r;});value={...value,bookings:[{...row,status:'cancelled',appointment_slot_id:null,lifecycle_revision:2}]};return {bookingId:booking,status:'cancelled'};
 }});
 await f.controller.load();assert.equal(f.controller.prepare('cancel',other),false);assert.equal(f.controller.prepare('cancel',booking),true);assert.equal(writes,0);
 f.controller.cancel();await f.controller.confirm();assert.equal(writes,0);
 f.controller.prepare('cancel',booking);const pending=f.controller.confirm();await tick();assert.equal(f.controller.confirm(),pending);assert.equal(writes,1);finish();await pending;
 assert.equal(f.states.at(-1).verified,true);assert.equal(f.states.at(-1).data.bookings[0].status,'cancelled');assert.equal(f.controller.prepare('cancel',booking),false);f.controller.dispose();
});
test('stale revision or eligibility before dispatch blocks cancellation and expired offer',async()=>{
 let value=data(),writes=0,clock=now();
 const f=setup({now:()=>clock,read:async()=>value,send:async()=>{writes++;}});
 await f.controller.load();f.controller.prepare('cancel',booking);value={...value,bookings:[{...row,lifecycle_revision:2}]};await f.controller.confirm();assert.equal(f.states.at(-1).phase,'changed');
 await f.controller.load();f.controller.prepare('acceptOffer',offer);clock=Date.parse(expiry);await f.controller.confirm();assert.equal(f.states.at(-1).phase,'changed');assert.equal(writes,0);f.controller.dispose();
});
test('waitlist leave and decline only report success after exact state readback',async()=>{
 for(const [act,key,target,final] of [['leaveWaitlist','waitlist',entry,'left'],['declineOffer','offers',offer,'declined']]){
  let value=data(),writes=0;
  const f=setup({read:async()=>value,send:async command=>{writes++;assert.equal(command.action,act);value={...value,[key]:value[key].map(r=>({...r,status:final})),...(act==='declineOffer'?{waitlist:[{...w,status:'left'}]}:{offers:[{...o,status:'declined'}]})};return{status:final};}});
  await f.controller.load();f.controller.prepare(act,target);await f.controller.confirm();assert.equal(f.states.at(-1).verified,true);assert.equal(writes,1);f.controller.dispose();
 }
});
test('offer acceptance requires exact linked booking with agreed slot, time and price, not receipt alone',async()=>{
 for(const bad of [false,true]){
  let value=data(),writes=0;
  const f=setup({read:async()=>value,send:async cmd=>{assert.deepEqual(cmd,{action:'acceptOffer',offerId:offer});writes++;
   value={...value,waitlist:[{...w,status:'accepted'}],offers:[{...o,status:'accepted',booking_id:acceptedBooking}],bookings:[...value.bookings,{...row,id:acceptedBooking,appointment_slot_id:slot,price_minor:bad?999:25000}]};
   return{bookingId:acceptedBooking};
  }});
  await f.controller.load();f.controller.prepare('acceptOffer',offer);await f.controller.confirm();assert.equal(f.states.at(-1).phase,bad?'uncertain':'ready');assert.equal(f.states.at(-1).verified,!bad);
  if(bad)assert.equal(f.controller.prepare('cancel',booking),false);assert.equal(writes,1);f.controller.dispose();
 }
});
test('lost cancellation receipt reconciles without repeat; unchanged readback stays uncertain',async()=>{
 let value=data(),writes=0;const f=setup({read:async()=>value,send:async()=>{writes++;throw Error('Lost acknowledgement');}});
 await f.controller.load();f.controller.prepare('cancel',booking);await f.controller.confirm();assert.equal(f.states.at(-1).phase,'uncertain');
 await f.controller.load();assert.equal(f.states.at(-1).phase,'uncertain');assert.equal(f.controller.prepare('cancel',booking),false);
 value={...value,bookings:[{...row,status:'cancelled',appointment_slot_id:null,lifecycle_revision:2}]};await f.controller.load();assert.equal(f.states.at(-1).verified,true);assert.equal(writes,1);f.controller.dispose();
});
test('account switch or background clears a pending response and prevents old-account records restoring',async()=>{
 for(const mode of ['switch','background']){
  let finish;const f=setup({read:()=>new Promise(r=>{finish=r;})});const pending=f.controller.load();await tick();
  if(mode==='switch')f.s.change(other);else f.controller.clear();finish(data());await pending;
  assert.equal(f.states.at(-1).phase,'signin');assert.equal(f.states.at(-1).data,null);f.controller.dispose();
 }
});
test('deadline during pre-dispatch auth/read prevents late writes',async()=>{
 let calls=0,finish,writes=0;const f=setup({timeoutMs:20,read:async()=>{if(++calls===2)return new Promise(r=>{finish=r;});return data();},send:async()=>{writes++;}});
 await f.controller.load();f.controller.prepare('cancel',booking);await f.controller.confirm();assert.equal(f.states.at(-1).phase,'error');finish(data());await tick();assert.equal(writes,0);f.controller.dispose();
});

const replacement=id(10),newStart='2030-01-04T10:00:00Z',newEnd='2030-01-04T10:30:00Z';
const availability=(query={})=>{const slots=[{id:replacement,startsAt:newStart,endsAt:newEnd},{id:row.appointment_slot_id,startsAt:starts,endsAt:ends}].filter(s=>!query.slotId||s.id===query.slotId);return{state:slots.length?'available':'empty',serviceListingId:service,slots,truncated:false,...(query.slotId?{slotId:query.slotId}:{})};};
const moved=()=>({...row,appointment_slot_id:replacement,requested_start:newStart,requested_end:newEnd,lifecycle_revision:2});
test('rescheduling shows only returned replacement slots, requires review, retains terms and verifies exact changed booking',async()=>{
 let value=data(),writes=0,slotReads=0,finish;
 const f=setup({read:async()=>value,readSlots:async opts=>{slotReads++;assert.equal(opts.serviceListingId,service);assert.equal(opts.accessToken,undefined);return availability(opts);},send:async(cmd,opts)=>{
  writes++;assert.equal(opts.expectedUserId,owner);assert.deepEqual(cmd,{action:'reschedule',bookingId:booking,slotId:replacement,expectedRevision:1});
  await new Promise(r=>{finish=r;});value={...value,bookings:[moved()]};return{bookingId:booking};
 }});
 await f.controller.load();assert.equal(f.controller.prepare('reschedule',booking),false);await f.controller.loadSlots(booking);
 assert.equal(f.states.at(-1).phase,'slots');assert.deepEqual(f.states.at(-1).alternatives.slots.map(x=>x.id),[replacement]);
 assert.equal(f.controller.prepareReplacement(other),false);assert.equal(f.controller.prepareReplacement(replacement),true);assert.equal(writes,0);
 f.controller.cancel();assert.equal(writes,0);await f.controller.loadSlots(booking);f.controller.prepareReplacement(replacement);
 const pending=f.controller.confirm();await tick();assert.equal(f.controller.confirm(),pending);assert.equal(writes,1);finish();await pending;
 const final=f.states.at(-1);assert.equal(final.verified,true);assert.equal(final.data.bookings[0].slotId,replacement);assert.equal(final.data.bookings[0].priceMinor,row.price_minor);assert.equal(slotReads,3);f.controller.dispose();
});
test('reschedule respects saved policy independently of cancellation and requires notice plus current slot',()=>{
 const b=projectCustomerAppointments(data(),owner).bookings[0];
 assert.deepEqual(customerAppointmentActions('bookings',{...b,policy:{...b.policy,allowCustomerCancellation:false}},now()),['reschedule']);
 assert.deepEqual(customerAppointmentActions('bookings',{...b,policy:{...b.policy,allowReschedule:false}},now()),['cancel']);
 assert.deepEqual(customerAppointmentActions('bookings',{...b,slotId:null},now()),['cancel']);
 assert.deepEqual(customerAppointmentActions('bookings',b,Date.parse(starts)-1000),[]);
});
test('stale replacement, wrong service, revision change and notice expiry refuse dispatch',async()=>{
 for(const mode of ['taken','changed-time','wrong-service','revision','notice']){
  let value=data(),reads=0,writes=0,clock=now();const f=setup({now:()=>clock,read:async()=>value,readSlots:async opts=>{
   const result=availability(opts);if(++reads===1)return result;
   if(mode==='taken')return{...result,state:'empty',slots:[]};
   if(mode==='changed-time')result.slots[0].endsAt='2030-01-04T11:00:00Z';
   if(mode==='wrong-service')result.serviceListingId=other;
   return result;
  },send:async()=>{writes++;}});
  await f.controller.load();await f.controller.loadSlots(booking);f.controller.prepareReplacement(replacement);
  if(mode==='revision')value={...value,bookings:[{...row,lifecycle_revision:2}]};
  if(mode==='notice')clock=Date.parse(starts)-1000;
  await f.controller.confirm();assert.ok(['changed','error'].includes(f.states.at(-1).phase),mode);assert.equal(writes,0,mode);f.controller.dispose();
 }
});
test('wrong slot, revision, price, saved terms or interval cannot confirm a reschedule; lost receipt reconciles without replay',async()=>{
 for(const mode of ['slot','revision','price','terms','interval','lost']){
  let value=data(),writes=0;
  const f=setup({read:async()=>value,readSlots:async opts=>availability(opts),send:async()=>{
   writes++;const next=moved();
   if(mode==='slot')next.appointment_slot_id=id(11);
   if(mode==='revision')next.lifecycle_revision=1;
   if(mode==='price')next.price_minor=999;
   if(mode==='terms')next.lifecycle_policy_snapshot={...policy,allowReschedule:false};
   if(mode==='interval')next.requested_end='2030-01-04T11:00:00Z';
   value={...value,bookings:[next]};if(mode==='lost')throw Error('Lost receipt');
   return{bookingId:booking};
  }});
  await f.controller.load();await f.controller.loadSlots(booking);f.controller.prepareReplacement(replacement);await f.controller.confirm();
  assert.equal(f.states.at(-1).phase,'uncertain',mode);assert.equal(f.controller.prepare('cancel',booking),false);
  await f.controller.load();assert.equal(f.states.at(-1).verified,mode==='lost',mode);assert.equal(writes,1);f.controller.dispose();
 }
});
test('late public slot read does not restore a cleared or changed customer account',async()=>{
 for(const mode of ['switch','background']){
  let finish;const f=setup({readSlots:()=>new Promise(r=>{finish=r;})});
  await f.controller.load();const pending=f.controller.loadSlots(booking);await tick();
  if(mode==='switch')f.s.change(other);else f.controller.clear();finish(availability());await pending;
  assert.equal(f.states.at(-1).phase,'signin');assert.equal(f.states.at(-1).alternatives,null);assert.equal(f.states.at(-1).data,null);f.controller.dispose();
 }
});

test('replacement calendar traverses all dated pages, excludes original slot, and confirms exact later-page selection',async()=>{
 const day='2030-01-03';
 const rows=[{id:row.appointment_slot_id,startsAt:starts,endsAt:ends},...Array.from({length:120},(_,i)=>({id:id(100+i),startsAt:starts,endsAt:ends}))],selected=rows[120];
 let value=data(),writes=0;const reads=[];
 const readSlots=async opts=>{
  reads.push(opts);let slots,meta={};
  if(opts.slotId){slots=rows.filter(s=>s.id===opts.slotId);meta={slotId:opts.slotId};}
  else if(opts.localDate){const i=opts.afterId?rows.findIndex(s=>s.id===opts.afterId)+1:0;slots=rows.slice(i,i+50);const more=rows.length>i+50;meta={localDate:day,nextCursor:more?{afterStart:slots.at(-1).startsAt,afterId:slots.at(-1).id}:null,truncated:more};}
  else slots=rows.slice(0,100);
  return{state:slots.length?'available':'empty',serviceListingId:service,slots,truncated:false,...meta};
 };
 const f=setup({read:async()=>value,readSlots,send:async(cmd,opts)=>{writes++;assert.equal(opts.expectedUserId,owner);assert.equal(cmd.slotId,selected.id);value={...value,bookings:[{...row,appointment_slot_id:selected.id,requested_start:selected.startsAt,requested_end:selected.endsAt,lifecycle_revision:2}]};throw Error('Lost receipt');}});
 await f.controller.load();await f.controller.loadSlots(booking);await f.controller.loadSlotDay(day);
 assert.equal(f.states.at(-1).alternatives.pageNumber,1);assert.equal(f.states.at(-1).alternatives.slots.length,49);assert.equal(f.controller.prepareReplacement(row.appointment_slot_id),false);
 await f.controller.nextSlotPage();assert.equal(f.states.at(-1).alternatives.pageNumber,2);
 await f.controller.previousSlotPage();assert.equal(f.states.at(-1).alternatives.pageNumber,1);
 await f.controller.nextSlotPage();await f.controller.nextSlotPage();assert.equal(f.states.at(-1).alternatives.pageNumber,3);
 assert.equal(f.states.at(-1).alternatives.slots.at(-1).id,selected.id);assert.equal(f.states.at(-1).alternatives.nextCursor,null);
 assert.equal(f.controller.prepareReplacement(selected.id),true);await f.controller.confirm();
 assert.equal(reads.at(-1).slotId,selected.id);assert.equal(f.states.at(-1).phase,'uncertain');await f.controller.confirm();assert.equal(writes,1);
 await f.controller.load();assert.equal(f.states.at(-1).verified,true);assert.equal(f.states.at(-1).data.bookings[0].slotId,selected.id);f.controller.dispose();
});

test('calendar page and exact replacement responses fail closed on foreign cursor or wrong slot',async()=>{
 for(const mode of ['cursor','foreign-exact','microseconds']){
  let writes=0;const replacementSlot={id:replacement,startsAt:newStart,endsAt:newEnd};
  const f=setup({readSlots:async opts=>{
   if(opts.localDate){const slots=Array.from({length:50},(_,i)=>({id:id(200+i),startsAt:newStart,endsAt:newEnd}));return{state:'available',serviceListingId:service,slots,truncated:true,localDate:opts.localDate,nextCursor:{afterStart:newStart,afterId:other}};}
   if(opts.slotId)return{state:'available',serviceListingId:service,slots:[mode==='foreign-exact'?{...replacementSlot,id:other}:{...replacementSlot,startsAt:'2030-01-04T10:00:00.000123Z'}],truncated:false,slotId:opts.slotId};
   return availability();
  },send:async()=>{writes++;}});
  await f.controller.load();await f.controller.loadSlots(booking);
  if(mode==='cursor'){await f.controller.loadSlotDay('2030-01-04');assert.equal(f.states.at(-1).phase,'error');}
  else{assert.equal(f.controller.prepareReplacement(replacement),true);await f.controller.confirm();assert.ok(['error','changed'].includes(f.states.at(-1).phase));}
  assert.equal(writes,0);f.controller.dispose();
 }
});
