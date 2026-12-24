import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {INITIAL_APPOINTMENT_POLICY} from '../src/lib/services/appointment-lifecycle.js';
import {projectProviderBookings,prepareProviderBookingReview,verifyProviderBookingOutcome} from '../src/lib/services/provider-booking-records.js';
import {submitReviewedProviderBooking} from '../src/lib/services/provider-booking-browser.js';
import {bindCustomerOfferDecision} from '../src/lib/services/customer-offer-browser.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),business=id(2),booking=id(3),service=id(4),slot=id(5),other=id(6);
const starts='2030-01-03T10:00:00.123456Z',ends='2030-01-03T10:30:00.123456Z';
const now=()=>Date.parse('2030-01-04T12:00:00Z');
const raw=(status='requested')=>({actorId:actor,providerBusinesses:[{id:business}],bookings:[{id:booking,provider_business_id:business,service_listing_id:service,appointment_slot_id:slot,status,lifecycle_revision:1,lifecycle_policy_snapshot:{...INITIAL_APPOINTMENT_POLICY},requested_start:starts,requested_end:ends,price_minor:25000,currency_code:'INR'}],events:[]});
const view=data=>projectProviderBookings(data,actor,business);
const review=(action='confirm')=>prepareProviderBookingReview(view(raw(action==='complete'?'confirmed':'requested')),action,booking,now());
const after=action=>{
 const data=raw(action==='confirm'?'confirmed':action==='complete'?'completed':'cancelled');
 data.bookings[0].lifecycle_revision=2;
 if(action==='cancel'){data.bookings[0].appointment_slot_id=null;data.events=[{booking_id:booking,business_id:business,actor_profile_id:actor,event_type:'cancelled',details:{providerCancellation:true,slotId:slot,startsAt:starts,endsAt:ends}}];}
 return data;
};
test('provider review requires verified actor, business membership, unique in-scope booking and eligible transition',()=>{
 for(const mode of ['wrong-account','missing-actor','no-membership','foreign','duplicate','missing-slot','future-completion','revision-overflow']){
  const data=raw('confirmed');
  if(mode==='wrong-account')data.actorId=other;
  if(mode==='missing-actor')delete data.actorId;
  if(mode==='no-membership')data.providerBusinesses=[];
  if(mode==='foreign')data.bookings[0].provider_business_id=other;
  if(mode==='duplicate')data.bookings.push({...data.bookings[0]});
  if(mode==='missing-slot')delete data.bookings[0].appointment_slot_id;
  if(mode==='revision-overflow')data.bookings[0].lifecycle_revision=2147483647;
  assert.throws(()=>prepareProviderBookingReview(view(data),'complete',booking,mode==='future-completion'?Date.parse(starts):now()),undefined,mode);
 }
});
for(const action of ['confirm','complete','cancel']){
 test('reviewed provider '+action+' dispatches once and requires exact readback with actor and revision',async()=>{
  for(const mode of ['success','lost','wrong-receipt','changed-price','changed-revision','changed-time','wrong-service','wrong-slot','wrong-revision','wrong-price','wrong-time','wrong-policy','foreign','wrong-account','missing','wrong-status','revoked',...(action==='cancel'?['customer-cancelled','different-provider','missing-event']:[])]){
   let data=raw(action==='complete'?'confirmed':'requested'),writes=0,reads=0;
   if(mode==='changed-price')data.bookings[0].price_minor=100;
   if(mode==='changed-revision')data.bookings[0].lifecycle_revision=2;
   if(mode==='changed-time')data.bookings[0].requested_start=starts.replace('123456','123457');
   const pending=submitReviewedProviderBooking({review:review(action),now,signal:new AbortController().signal,read:async opts=>{reads++;assert.equal(opts.expectedUserId,actor);assert.equal(opts.businessId,business);return data;},send:async(cmd,opts)=>{
    writes++;assert.equal(opts.expectedUserId,actor);assert.deepEqual(cmd,{action,bookingId:booking,expectedRevision:1,...(action==='cancel'?{providerCancellation:true}:{})});
    data=after(action);const b=data.bookings[0];
    if(mode==='wrong-service')b.service_listing_id=other;if(mode==='wrong-slot')b.appointment_slot_id=other;
    if(mode==='wrong-revision')b.lifecycle_revision=3;if(mode==='wrong-price')b.price_minor=100;if(mode==='wrong-time')b.requested_start=starts.replace('123456','123457');
    if(mode==='wrong-policy')b.lifecycle_policy_snapshot={...INITIAL_APPOINTMENT_POLICY,noticeMinutes:1};
    if(mode==='foreign')b.provider_business_id=other;if(mode==='wrong-account')data.actorId=other;if(mode==='missing')data.bookings=[];if(mode==='wrong-status')b.status='requested';if(mode==='revoked')data.providerBusinesses=[];
    if(mode==='customer-cancelled')data.events[0].details.providerCancellation=false;if(mode==='different-provider')data.events[0].actor_profile_id=other;if(mode==='missing-event')data.events=[];
    if(mode==='lost')throw Error('lost response');
    return{bookingId:mode==='wrong-receipt'?other:booking,status:b.status};
   }});
   if(['success','lost'].includes(mode))assert.match((await pending).message,/verified in refreshed records/);else await assert.rejects(pending,undefined,mode);
   const changed=mode.startsWith('changed-');assert.equal(writes,changed?0:1,mode);assert.equal(reads,changed?1:2,mode);
  }
 });
}
test('provider cancellation differentiates customer cancellation and preserves exact microseconds in event history',()=>{
 const data=after('cancel');assert.equal(verifyProviderBookingOutcome(view(data),review('cancel')),true);
 data.events[0].details.startsAt=starts.replace('123456','123457');assert.equal(verifyProviderBookingOutcome(view(data),review('cancel')),false);
});
test('provider browser review explains cancellation, allows back and blocks duplicate submission',async()=>{
 const node=()=>({textContent:'',hidden:false,disabled:false,handlers:{},addEventListener(k,fn){this.handlers[k]=fn;},focus(){}});
 const nodes=new Map(),q=selector=>{if(!nodes.has(selector))nodes.set(selector,node());return nodes.get(selector);};
 const panel={...node(),querySelector:q};let writes=0,finish;
 const ui=bindCustomerOfferDecision(panel);
 const open=()=>ui.open({review:review('cancel'),action:'cancel',onConfirm:async()=>{writes++;return new Promise(r=>{finish=r;});}});
 assert.equal(open(),true);assert.match(q('[data-offer-details]').textContent,/Cancel as provider.*IST/);assert.match(q('[data-offer-consequence]').textContent,/refund review/);
 q('[data-offer-cancel]').handlers.click();assert.equal(writes,0);assert.equal(open(),true);
 const pending=q('[data-offer-confirm]').handlers.click();await q('[data-offer-confirm]').handlers.click();assert.equal(writes,1);finish('Provider cancellation verified.');await pending;assert.equal(ui.canOpen(),false);
});
test('website routes provider booking decisions through shared review instead of direct generic mutation',()=>{
 const page=readFileSync(new URL('../src/pages/appointments.astro',import.meta.url),'utf8');
 assert.match(page,/providerButton\(c,\{confirm:'Review confirmation'/);
 assert.match(page,/submitReviewedProviderBooking\(\{review:confirmed,signal\}/);
 assert.match(page,/if\(!\['setPolicy','readNotification'\]\.includes\(command.action\)\)return/);
});
