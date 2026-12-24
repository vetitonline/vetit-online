import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {projectCustomerAppointments,prepareOfferReview,verifyOfferOutcome} from '../src/lib/services/customer-appointment-records.js';
import {bindCustomerOfferDecision,submitReviewedOfferDecision} from '../src/lib/services/customer-offer-browser.js';
import {INITIAL_APPOINTMENT_POLICY} from '../src/lib/services/appointment-lifecycle.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),service=id(2),entry=id(3),offer=id(4),slot=id(5),booking=id(6),other=id(7);
const start='2030-01-03T10:00:00.123456Z',end='2030-01-03T10:30:00.123456Z',expiry='2030-01-02T10:00:00Z',now=()=>Date.parse('2030-01-01T10:00:00Z');
const w={id:entry,customer_profile_id:actor,service_listing_id:service,status:'offered',starts_at:'2030-01-03T00:00:00Z',ends_at:'2030-01-04T00:00:00Z'};
const o={id:offer,customer_profile_id:actor,entry_id:entry,slot_id:slot,booking_id:null,status:'offered',policy_snapshot:INITIAL_APPOINTMENT_POLICY,starts_at:start,ends_at:end,expires_at:expiry,price_minor:25000,currency_code:'INR'};
const b={id:booking,customer_profile_id:actor,service_listing_id:service,appointment_slot_id:slot,status:'requested',lifecycle_revision:1,lifecycle_policy_snapshot:{...INITIAL_APPOINTMENT_POLICY,marketCode:'IN'},requested_start:start,requested_end:end,price_minor:25000,currency_code:'INR'};
const raw=()=>({actorId:actor,bookings:[],waitlist:[{...w}],offers:[{...o}],truncated:false});
const review=()=>prepareOfferReview(projectCustomerAppointments(raw(),actor),offer,now());
const accepted=()=>({...raw(),waitlist:[{...w,status:'accepted'}],offers:[{...o,status:'accepted',booking_id:booking}],bookings:[{...b}]});
const declined=()=>({...raw(),waitlist:[{...w,status:'left'}],offers:[{...o,status:'declined'}]});
const tick=()=>new Promise(r=>setImmediate(r));

test('shared offer review requires an offered linked entry, current timed offer and complete owned records',()=>{
 assert.equal(review().entry.serviceId,service);
 for(const mode of ['expired','missing-entry','wrong-owner','not-offered','truncated','other-window','booked-slot']){
  const value=raw();
  if(mode==='expired')value.offers[0].expires_at='2029-12-31T10:00:00Z';
  if(mode==='missing-entry')value.waitlist=[];
  if(mode==='wrong-owner')value.waitlist[0].customer_profile_id=other;
  if(mode==='not-offered')value.waitlist[0].status='waiting';
  if(mode==='truncated')value.truncated=true;
  if(mode==='other-window')value.waitlist[0].ends_at='2030-01-03T09:00:00Z';
  if(mode==='booked-slot')value.bookings=[{...b}];
  assert.throws(()=>prepareOfferReview(projectCustomerAppointments(value,actor),offer,now()),undefined,mode);
 }
});

test('acceptance requires fresh exact offer, linked entry and independently verified booking; no replay',async()=>{
 for(const mode of ['success','lost','changed-price','changed-policy','changed-entry','expired','foreign','wrong-account','wrong-booking-price','wrong-booking-policy','wrong-service','wrong-slot','wrong-microsecond','wrong-status','wrong-entry-status','wrong-receipt','missing','equivalent-offset','truncated']){
  let value=raw(),writes=0,clock=now();
  if(mode==='changed-price')value.offers[0].price_minor=1;
  if(mode==='changed-policy')value.offers[0].policy_snapshot={...INITIAL_APPOINTMENT_POLICY,noticeMinutes:7};
  if(mode==='changed-entry')value.waitlist[0].service_listing_id=other;
  if(mode==='expired')clock=Date.parse(expiry);
  if(mode==='foreign')value.offers[0].customer_profile_id=other;
  if(mode==='wrong-account')value.actorId=other;
  const pending=submitReviewedOfferDecision({actorId:actor,review:review(),action:'acceptOffer',signal:new AbortController().signal,now:()=>clock,read:async opts=>{assert.equal(opts.expectedUserId,actor);return value;},send:async(cmd,opts)=>{
   writes++;assert.equal(opts.expectedUserId,actor);assert.deepEqual(cmd,{action:'acceptOffer',offerId:offer});
   if(mode!=='missing')value=accepted();
   if(mode==='wrong-booking-price')value.bookings[0].price_minor=1;
   if(mode==='wrong-booking-policy')value.bookings[0].lifecycle_policy_snapshot={...INITIAL_APPOINTMENT_POLICY,allowReschedule:false};
   if(mode==='wrong-service')value.bookings[0].service_listing_id=other;
   if(mode==='wrong-slot')value.bookings[0].appointment_slot_id=other;
   if(mode==='wrong-microsecond')value.bookings[0].requested_start=start.replace('123456','123457');
   if(mode==='wrong-status')value.bookings[0].status='cancelled';
   if(mode==='wrong-entry-status')value.waitlist[0].status='offered';
   if(mode==='equivalent-offset'){value.bookings[0].requested_start='2030-01-03T15:30:00.123456+05:30';value.bookings[0].requested_end='2030-01-03T16:00:00.123456+05:30';}
   if(mode==='truncated')value.truncated=true;
   if(mode==='lost')throw Error('Lost response');
   return{bookingId:mode==='wrong-receipt'?other:booking};
  }});
  if(['success','lost','equivalent-offset'].includes(mode)){const result=await pending;assert.match(result.message,/linked appointment verified/);assert.equal(result.dashboard.bookings[0].id,booking);}
  else await assert.rejects(pending,undefined,mode);
  assert.equal(writes,['changed-price','changed-policy','changed-entry','expired','foreign','wrong-account'].includes(mode)?0:1,mode);
 }
});

test('decline requires exact declined offer and closed waiting-list entry; lost reply can verify without replay',async()=>{
 for(const mode of ['success','lost','wrong-state','wrong-entry','wrong-receipt','foreign']){
  let value=raw(),writes=0;
  const result=submitReviewedOfferDecision({actorId:actor,review:review(),action:'declineOffer',signal:new AbortController().signal,now,read:async()=>value,send:async cmd=>{
   writes++;assert.deepEqual(cmd,{action:'declineOffer',offerId:offer});value=declined();
   if(mode==='wrong-state')value.offers[0].status='offered';
   if(mode==='wrong-entry')value.waitlist[0].status='offered';
   if(mode==='foreign')value.waitlist[0].customer_profile_id=other;
   if(mode==='lost')throw Error('lost');
   return{status:mode==='wrong-receipt'?'left':'declined'};
  }});
  if(['success','lost'].includes(mode))assert.match((await result).message,/No appointment was booked/);else await assert.rejects(result);
  assert.equal(writes,1);
 }
});

test('browser review is explicit, shows terms/expiry and blocks duplicate or stale scope results',async()=>{
 const node=()=>({textContent:'',hidden:false,disabled:false,handlers:{},addEventListener(k,fn){this.handlers[k]=fn;},focus(){}});
 const nodes=new Map(),q=selector=>{if(!nodes.has(selector))nodes.set(selector,node());return nodes.get(selector);};
 const panel={...node(),querySelector:q},states=[];let finish,writes=0,signal;
 const ui=bindCustomerOfferDecision(panel,{onReview:v=>states.push(v)});
 const open=()=>ui.open({review:review(),action:'acceptOffer',onConfirm:async(r,a,s)=>{assert.equal(r.offer.id,offer);assert.equal(a,'acceptOffer');writes++;signal=s;return new Promise(resolve=>{finish=resolve;});}});
 assert.equal(open(),true);assert.match(q('[data-offer-details]').textContent,/Offer expires.*IST.*notice 1440 minutes/);assert.match(q('[data-offer-consequence]').textContent,/creates an appointment request/);assert.equal(writes,0);
 q('[data-offer-cancel]').handlers.click();assert.equal(writes,0);assert.equal(states.at(-1),false);
 open();const pending=q('[data-offer-confirm]').handlers.click();await tick();await q('[data-offer-confirm]').handlers.click();assert.equal(writes,1);finish('Offer accepted and verified.');await pending;
 assert.match(q('[data-offer-status]').textContent,/Refresh to review another offer/);assert.equal(open(),false);
 ui.clear();assert.equal(open(),true);const second=q('[data-offer-confirm]').handlers.click();await tick();ui.clear();assert.equal(signal.aborted,true);finish('Previous account result');await second;assert.doesNotMatch(q('[data-offer-status]').textContent,/Previous account/);
});

test('appointment page uses review controls rather than generic accept/decline mutation',()=>{
 const page=readFileSync(new URL('../src/pages/appointments.astro',import.meta.url),'utf8');
 assert.match(page,/offerDecision=bindCustomerOfferDecision/);
 assert.match(page,/submitReviewedOfferDecision\(\{actorId,review:confirmed,action:decision,signal\}/);
 assert.match(page,/offerButton\(c,'Review acceptance','acceptOffer'/);
 assert.doesNotMatch(page,/button\(c,'Accept offer',\{ action:'acceptOffer'/);
 assert.match(page,/pagehide[^\n]*offerDecision\.clear\(\)/);
});
