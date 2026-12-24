import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeServiceBooking,indiaWaitlistWindow} from '../mobile/src/service-booking.js';
import {INITIAL_APPOINTMENT_POLICY} from '../src/lib/services/appointment-lifecycle.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),other=id(2),service=id(3),slot=id(4),booking=id(5),entry=id(6),origin='https://test.example.invalid';
const starts='2030-01-03T10:00:00Z',ends='2030-01-03T10:30:00Z',now=()=>Date.parse('2030-01-01T10:00:00Z');
const quote=()=>({title:'Synthetic consultation',priceMinor:25000,currencyCode:'INR',policy:INITIAL_APPOINTMENT_POLICY});
const slots=()=>({state:'available',serviceListingId:service,slots:[{id:slot,startsAt:starts,endsAt:ends}],truncated:false});
const data=()=>({bookings:[],waitlist:[],offers:[],truncated:false});
const bookingRow={id:booking,customer_profile_id:actor,service_listing_id:service,appointment_slot_id:slot,status:'requested',lifecycle_revision:1,lifecycle_policy_snapshot:INITIAL_APPOINTMENT_POLICY,requested_start:starts,requested_end:ends,price_minor:25000,currency_code:'INR'};
const window=indiaWaitlistWindow('2030-01-03','2030-01-04');
const waitRow={id:entry,customer_profile_id:actor,service_listing_id:service,status:'waiting',starts_at:window.startsAt,ends_at:window.endsAt};
function session(){let identity=actor;const listeners=new Set();return{snapshot:()=>identity?{userId:identity}:null,getSession:async()=>({userId:identity,accessToken:'synthetic-token'}),subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},change:value=>{identity=value;for(const fn of listeners)fn(value?{userId:value}:null);}};}
function setup(options={}){
 const s=options.session??session(),states=[];
 const controller=createNativeServiceBooking({session:s,apiBaseUrl:origin,testApiOrigin:origin,serviceListingId:service,now,render:v=>states.push(v),readPolicy:async()=>quote(),readSlots:async()=>slots(),read:async()=>data(),send:async()=>{throw Error('Unexpected write');},...options});
 return{controller,s,states};
}
const tick=()=>new Promise(r=>setImmediate(r));
test('India waiting-list dates preserve inclusive days across UTC and reject invalid or oversized windows',()=>{
 assert.deepEqual(window,{startsAt:'2030-01-02T18:30:00.000Z',endsAt:'2030-01-04T18:30:00.000Z'});
 for(const [a,b] of [['2030-02-30','2030-03-01'],['2030-01-04','2030-01-03'],['2030-01-01','2030-02-01'],['2030-1-3','2030-01-04']])assert.throws(()=>indiaWaitlistWindow(a,b));
});
test('book request requires selected slot, reviewed exact quote, actor and fresh linked booking; double tap sends once',async()=>{
 let value=data(),writes=0,finish;
 const f=setup({read:async opts=>{assert.equal(opts.expectedUserId,actor);return value;},send:async(cmd,opts)=>{
  writes++;assert.equal(opts.expectedUserId,actor);assert.deepEqual(cmd,{action:'book',slotId:slot,marketCode:'IN',expectedPriceMinor:25000,expectedCurrencyCode:'INR',expectedPolicy:INITIAL_APPOINTMENT_POLICY});
  await new Promise(r=>{finish=r;});value={...value,bookings:[bookingRow]};return{bookingId:booking};
 }});
 await f.controller.load();assert.equal(f.controller.prepareBook(other),false);assert.equal(f.controller.prepareBook(slot),true);assert.equal(writes,0);f.controller.cancel();await f.controller.confirm();assert.equal(writes,0);
 f.controller.prepareBook(slot);const pending=f.controller.confirm();await tick();assert.equal(f.controller.confirm(),pending);assert.equal(writes,1);finish();await pending;
 assert.deepEqual(f.states.at(-1).result,{kind:'book',id:booking});await f.controller.load();assert.equal(writes,1);f.controller.dispose();
});
test('waiting-list request sends exact future window, explicitly reviewed and verified against active owner entry',async()=>{
 let value=data(),writes=0;const f=setup({read:async()=>value,send:async cmd=>{writes++;assert.deepEqual(cmd,{action:'joinWaitlist',serviceListingId:service,marketCode:'IN',...window});value={...value,waitlist:[waitRow]};return{entryId:entry};}});
 await f.controller.load();assert.equal(f.controller.prepareWaitlist('2030-02-30T10:00:00Z','2030-03-01T10:00:00Z'),false);assert.equal(f.controller.prepareWaitlist('2029-12-31T10:00:00Z',window.endsAt),false);
 assert.equal(f.controller.prepareWaitlist(window.startsAt,window.endsAt),true);assert.equal(writes,0);await f.controller.confirm();assert.deepEqual(f.states.at(-1).result,{kind:'joinWaitlist',id:entry});assert.equal(writes,1);f.controller.dispose();
});
test('changed quote, policy, slot or expired slot cannot dispatch a booking',async()=>{
 for(const mode of ['price','terms','missing','time','expiry']){
  let reviews=0,reads=0,writes=0,clock=now();
  const f=setup({now:()=>clock,readPolicy:async()=>{const q=quote();if(++reviews>1){if(mode==='price')q.priceMinor=1;if(mode==='terms')q.policy={...q.policy,allowReschedule:false};}return q;},readSlots:async()=>{const s=slots();if(++reads>1){if(mode==='missing')return{...s,state:'empty',slots:[]};if(mode==='time')s.slots[0].endsAt='2030-01-03T11:00:00Z';}return s;},send:async()=>{writes++;}});
  await f.controller.load();f.controller.prepareBook(slot);if(mode==='expiry')clock=Date.parse(starts);await f.controller.confirm();assert.equal(f.states.at(-1).phase,'changed',mode);assert.equal(writes,0);f.controller.dispose();
 }
});
test('existing booking or waitlist is identified before write, incomplete or wrong-owner records fail closed',async()=>{
 for(const mode of ['book','waitlist','truncated','other']){
  let writes=0;const before=data();if(mode==='book')before.bookings=[bookingRow];if(mode==='waitlist')before.waitlist=[waitRow];if(mode==='truncated')before.truncated=true;if(mode==='other')before.bookings=[{...bookingRow,customer_profile_id:other}];
  const f=setup({read:async()=>before,send:async()=>{writes++;}});await f.controller.load();
  if(mode==='waitlist')f.controller.prepareWaitlist(window.startsAt,window.endsAt);else f.controller.prepareBook(slot);
  await f.controller.confirm();assert.equal(f.states.at(-1).phase,mode==='book'||mode==='waitlist'?'existing':mode==='truncated'?'changed':'error');assert.equal(writes,0);f.controller.dispose();
 }
});
test('lost receipt reconciles exact new record without repeat; wrong price or different slot stays unconfirmed',async()=>{
 for(const mode of ['lost','price','slot','missing']){
  let value=data(),writes=0;
  const f=setup({read:async()=>value,send:async()=>{writes++;if(mode!=='missing')value={...value,bookings:[{...bookingRow,price_minor:mode==='price'?1:25000,appointment_slot_id:mode==='slot'?other:slot}]};if(mode==='lost')throw Error('Lost response');return{bookingId:booking};}});
  await f.controller.load();f.controller.prepareBook(slot);await f.controller.confirm();assert.equal(f.states.at(-1).phase,'uncertain');
  await f.controller.load();assert.equal(f.states.at(-1).phase,mode==='lost'?'success':'uncertain');assert.equal(f.controller.prepareBook(slot),false);assert.equal(writes,1);f.controller.dispose();
 }
});
test('account switch and app background suppress late quote and prevent stale writes',async()=>{
 for(const mode of ['switch','background']){
  let finish,writes=0;const f=setup({readPolicy:()=>new Promise(r=>{finish=r;}),send:async()=>{writes++;}});
  const pending=f.controller.load();await tick();if(mode==='switch')f.s.change(other);else f.controller.clear();finish(quote());await pending;
  assert.equal(f.states.at(-1).phase,'signin');assert.equal(f.states.at(-1).view,null);assert.equal(f.controller.prepareBook(slot),false);assert.equal(writes,0);f.controller.dispose();
 }
});
test('deadline before dispatch prevents late request and signed-out user never invokes public quote',async()=>{
 let finish,writes=0;const f=setup({timeoutMs:20,read:()=>new Promise(r=>{finish=r;}),send:async()=>{writes++;}});await f.controller.load();f.controller.prepareBook(slot);await f.controller.confirm();assert.equal(f.states.at(-1).phase,'error');finish(data());await tick();assert.equal(writes,0);f.controller.dispose();
 const s=session();s.change(null);let reads=0;const g=setup({session:s,readPolicy:async()=>{reads++;return quote();}});await g.controller.load();assert.equal(g.states.at(-1).phase,'signin');assert.equal(reads,0);g.controller.dispose();
});

test('initial native booking compares PostgreSQL microseconds before dispatch and during readback',async()=>{
 const exactStart='2030-01-03T10:00:00.123456Z',exactEnd='2030-01-03T10:30:00.123456Z';
 for(const mode of ['changed-slot','wrong-readback','equivalent-offset']){
  let reads=0,writes=0,value=data();
  const f=setup({readSlots:async()=>({state:'available',serviceListingId:service,slots:[{id:slot,startsAt:++reads>1&&mode==='changed-slot'?exactStart.replace('123456','123457'):exactStart,endsAt:exactEnd}],truncated:false}),read:async()=>value,send:async()=>{
   writes++;value={...value,bookings:[{...bookingRow,requested_start:mode==='wrong-readback'?exactStart.replace('123456','123457'):'2030-01-03T15:30:00.123456+05:30',requested_end:'2030-01-03T16:00:00.123456+05:30'}]};return{bookingId:booking};
  }});
  await f.controller.load();assert.equal(f.controller.prepareBook(slot),true);await f.controller.confirm();
  assert.equal(f.states.at(-1).phase,mode==='changed-slot'?'changed':mode==='wrong-readback'?'uncertain':'success');assert.equal(writes,mode==='changed-slot'?0:1);
  if(mode==='wrong-readback'){await f.controller.load();assert.equal(f.states.at(-1).phase,'uncertain');assert.equal(writes,1);}f.controller.dispose();
 }
});
