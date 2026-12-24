import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {projectCustomerAppointments,prepareCustomerExitReview,verifyCustomerExitOutcome} from '../src/lib/services/customer-appointment-records.js';
import {submitReviewedCustomerExit,describeCustomerExit} from '../src/lib/services/customer-exit-browser.js';
import {bindCustomerOfferDecision} from '../src/lib/services/customer-offer-browser.js';
import {INITIAL_APPOINTMENT_POLICY,previewAppointmentCancellation,previewAppointmentReschedule} from '../src/lib/services/appointment-lifecycle.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),service=id(2),entry=id(3),offer=id(4),slot=id(5),booking=id(6),other=id(7);
const starts='2030-01-03T10:00:00.123456Z',ends='2030-01-03T10:30:00.123456Z',now=()=>Date.parse('2030-01-01T10:00:00Z');
const b={id:booking,customer_profile_id:actor,service_listing_id:service,appointment_slot_id:slot,status:'requested',lifecycle_revision:1,lifecycle_policy_snapshot:{...INITIAL_APPOINTMENT_POLICY,marketCode:'IN'},requested_start:starts,requested_end:ends,price_minor:25000,currency_code:'INR'};
const w={id:entry,customer_profile_id:actor,service_listing_id:service,status:'offered',starts_at:'2030-01-03T00:00:00Z',ends_at:'2030-01-04T00:00:00Z'};
const o={id:offer,customer_profile_id:actor,entry_id:entry,slot_id:other,booking_id:null,status:'offered',policy_snapshot:INITIAL_APPOINTMENT_POLICY,starts_at:starts,ends_at:ends,expires_at:'2030-01-02T10:00:00Z',price_minor:25000,currency_code:'INR'};
const raw=()=>({actorId:actor,bookings:[{...b}],waitlist:[{...w}],offers:[{...o}],truncated:false});
const review=action=>prepareCustomerExitReview(projectCustomerAppointments(raw(),actor),action,action==='cancel'?booking:entry,now());
const tick=()=>new Promise(r=>setImmediate(r));

test('saved-policy previews accept actual database microseconds without losing eligibility checks',()=>{
 assert.equal(previewAppointmentCancellation({policy:INITIAL_APPOINTMENT_POLICY,startsAt:starts,now:now()}).allowed,true);
 assert.equal(previewAppointmentReschedule({policy:INITIAL_APPOINTMENT_POLICY,startsAt:starts,now:now()}),true);
 assert.equal(previewAppointmentCancellation({policy:INITIAL_APPOINTMENT_POLICY,startsAt:starts,now:Date.parse(starts)}).allowed,false);
 assert.throws(()=>previewAppointmentCancellation({policy:INITIAL_APPOINTMENT_POLICY,startsAt:'2030-02-30T10:00:00.123456Z',now:now()}));
});

test('customer cancellation is revision-, account-, and policy-bound; exact cancelled booking has released its slot',async()=>{
 for(const mode of ['success','lost','changed-revision','changed-price','changed-policy','changed-start','deadline','foreign','wrong-account','retained-slot','wrong-revision','wrong-service','wrong-price','wrong-policy','wrong-time','wrong-receipt','wrong-status','missing','truncated']){
  let value=raw(),writes=0,clock=now();
  if(mode==='changed-revision')value.bookings[0].lifecycle_revision=2;
  if(mode==='changed-price')value.bookings[0].price_minor=1;
  if(mode==='changed-policy')value.bookings[0].lifecycle_policy_snapshot={...INITIAL_APPOINTMENT_POLICY,allowCustomerCancellation:false};
  if(mode==='changed-start')value.bookings[0].requested_start=starts.replace('123456','123457');
  if(mode==='deadline')clock=Date.parse(starts)-1000;
  if(mode==='foreign')value.bookings[0].customer_profile_id=other;
  if(mode==='wrong-account')value.actorId=other;
  const task=submitReviewedCustomerExit({actorId:actor,review:review('cancel'),signal:new AbortController().signal,now:()=>clock,read:async opts=>{assert.equal(opts.expectedUserId,actor);return value;},send:async(cmd,opts)=>{
   writes++;assert.equal(opts.expectedUserId,actor);assert.deepEqual(cmd,{action:'cancel',bookingId:booking,expectedRevision:1,providerCancellation:false});value=raw();
   value.bookings=mode==='missing'?[]:[{...b,status:mode==='wrong-status'?'confirmed':'cancelled',appointment_slot_id:mode==='retained-slot'?slot:null,lifecycle_revision:mode==='wrong-revision'?3:2,service_listing_id:mode==='wrong-service'?other:service,price_minor:mode==='wrong-price'?1:25000,requested_start:mode==='wrong-time'?starts.replace('123456','123457'):starts,lifecycle_policy_snapshot:mode==='wrong-policy'?{...INITIAL_APPOINTMENT_POLICY,allowReschedule:false}:b.lifecycle_policy_snapshot}];
   if(mode==='truncated')value.truncated=true;if(mode==='lost')throw Error('Lost response');
   return{bookingId:mode==='wrong-receipt'?other:booking,status:'cancelled'};
  }});
  if(['success','lost'].includes(mode))assert.match((await task).message,/cancellation verified.*refund.*separate review/);else await assert.rejects(task,undefined,mode);
  assert.equal(writes,['changed-revision','changed-price','changed-policy','changed-start','deadline','foreign','wrong-account'].includes(mode)?0:1,mode);
 }
});

test('waiting-list departure reviews exact entry and held offer, and proves the offer was closed',async()=>{
 for(const mode of ['success','lost','expired-offer','changed-entry','changed-offer','missing-offer','foreign','open-offer','accepted-offer','wrong-entry','wrong-window','wrong-receipt','missing']){
  let value=raw(),writes=0;
  if(mode==='changed-entry')value.waitlist[0].status='waiting',value.offers=[];
  if(mode==='changed-offer')value.offers[0].price_minor=1;
  if(mode==='missing-offer')value.offers=[];
  if(mode==='foreign')value.waitlist[0].customer_profile_id=other;
  const task=submitReviewedCustomerExit({actorId:actor,review:review('leaveWaitlist'),signal:new AbortController().signal,now,read:async()=>value,send:async(cmd,opts)=>{
   writes++;assert.equal(opts.expectedUserId,actor);assert.deepEqual(cmd,{action:'leaveWaitlist',entryId:entry});value=raw();
   value.waitlist=mode==='missing'?[]:[{...w,status:mode==='wrong-entry'?'offered':'left',ends_at:mode==='wrong-window'?'2030-01-05T00:00:00Z':w.ends_at}];
   value.offers=[{...o,status:mode==='open-offer'?'offered':mode==='accepted-offer'?'accepted':mode==='expired-offer'?'expired':'declined',booking_id:mode==='accepted-offer'?booking:null}];
   if(mode==='lost')throw Error('Lost response');return{status:mode==='wrong-receipt'?'declined':'left'};
  }});
  if(['success','lost','expired-offer'].includes(mode))assert.match((await task).message,/departure verified/);else await assert.rejects(task,undefined,mode);
  assert.equal(writes,['changed-entry','changed-offer','missing-offer','foreign'].includes(mode)?0:1,mode);
 }
});

test('waiting entry without a held offer can leave, but a previously unreviewed offer blocks a new dispatch',async()=>{
 let value=raw();value.waitlist[0].status='waiting';value.offers=[];
 const reviewed=prepareCustomerExitReview(projectCustomerAppointments(value,actor),'leaveWaitlist',entry,now());
 let writes=0;
 await assert.rejects(submitReviewedCustomerExit({actorId:actor,review:reviewed,signal:new AbortController().signal,now,read:async()=>raw(),send:async()=>{writes++;}}));
 assert.equal(writes,0);
 const result=await submitReviewedCustomerExit({actorId:actor,review:reviewed,signal:new AbortController().signal,now,read:async()=>value,send:async()=>{writes++;value={...value,waitlist:[{...w,status:'left'}]};return{status:'left'};}});
 assert.match(result.message,/departure verified/);assert.equal(writes,1);
});

test('shared browser decision panel reviews cancellation and departure without immediate writes',async()=>{
 const node=()=>({textContent:'',hidden:false,disabled:false,handlers:{},addEventListener(k,fn){this.handlers[k]=fn;},focus(){}});
 const nodes=new Map(),q=selector=>{if(!nodes.has(selector))nodes.set(selector,node());return nodes.get(selector);};
 const panel={...node(),querySelector:q},states=[];let writes=0,finish;
 const ui=bindCustomerOfferDecision(panel,{onReview:v=>states.push(v)});
 for(const action of ['cancel','leaveWaitlist']){
  ui.clear();const reviewed=review(action);
  const open=()=>ui.open({review:reviewed,action,onConfirm:async(r,a)=>{assert.equal(r,reviewed);assert.equal(a,action);writes++;return new Promise(resolve=>{finish=resolve;});}});
  const before=writes;assert.equal(open(),true);assert.equal(q('[data-offer-heading]').textContent,describeCustomerExit(reviewed).heading);assert.match(q('[data-offer-consequence]').textContent,action==='cancel'?/does not collect charges or issue refunds/:/does not cancel an existing booking/);assert.equal(writes,before);
  q('[data-offer-cancel]').handlers.click();assert.equal(writes,before);open();const pending=q('[data-offer-confirm]').handlers.click();await tick();await q('[data-offer-confirm]').handlers.click();assert.equal(writes,before+1);finish('Decision verified.');await pending;assert.equal(ui.isBlocked(),true);assert.equal(open(),false);assert.equal(states.at(-1),false);
 }
});

test('actual appointment page uses reviewed customer exits, not direct mutations, while preserving provider cancellation',()=>{
 const page=readFileSync(new URL('../src/pages/appointments.astro',import.meta.url),'utf8');
 assert.match(page,/submitReviewedCustomerExit\(\{actorId,review:confirmed,signal\}/);
 assert.match(page,/exitButton\(c,'Review cancellation','cancel'/);
 assert.match(page,/exitButton\(c,'Review leaving waiting list','leaveWaitlist'/);
 assert.doesNotMatch(page,/button\(c,'Cancel appointment',\{ action:'cancel'/);
 assert.doesNotMatch(page,/button\(c,'Leave waiting list',\{ action:'leaveWaitlist'/);
 assert.match(page,/cancel:'Review provider cancellation'/);
 assert.match(page,/submitReviewedProviderBooking\(\{review:confirmed,signal\}/);
});
