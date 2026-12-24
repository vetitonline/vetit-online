import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bindCustomerWaitlist,submitReviewedCustomerWaitlist} from '../src/lib/services/customer-waitlist-browser.js';
import {indiaWaitlistWindow} from '../src/lib/services/appointment-slots.js';
import {INITIAL_APPOINTMENT_POLICY} from '../src/lib/services/appointment-lifecycle.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),service=id(2),entry=id(3),other=id(4);
const quote={title:'Veterinary consultation',priceMinor:25000,currencyCode:'INR',policy:INITIAL_APPOINTMENT_POLICY};
const firstDate='2030-01-03',lastDate='2030-01-04',now=()=>Date.parse('2030-01-01T20:00:00Z'),window=indiaWaitlistWindow(firstDate,lastDate);
const row={id:entry,customer_profile_id:actor,service_listing_id:service,market_code:'IN',status:'waiting',starts_at:window.startsAt,ends_at:window.endsAt};
const dashboard=waitlist=>({actorId:actor,waitlist,truncated:false});
const tick=()=>new Promise(r=>setImmediate(r));

test('shared date window uses inclusive IST dates independent of device timezone',()=>{
 assert.deepEqual(window,{startsAt:'2030-01-02T18:30:00.000Z',endsAt:'2030-01-04T18:30:00.000Z'});
 assert.deepEqual(indiaWaitlistWindow('2030-01-03','2030-01-03'),{startsAt:'2030-01-02T18:30:00.000Z',endsAt:'2030-01-03T18:30:00.000Z'});
 for(const dates of [['2030-02-30','2030-03-01'],['2030-01-04','2030-01-03'],['2030-01-01','2030-02-01']])assert.throws(()=>indiaWaitlistWindow(...dates));
});

test('website enrollment binds the reviewed actor, service and window and verifies a waiting or offered entry, never a booking',async()=>{
 for(const mode of ['waiting','offered','lost','existing','foreign-before','foreign-after','changed-quote','truncated','duplicate','past','wrong-window','wrong-service','wrong-market','wrong-receipt','missing','old-row','aborted']){
  let value=dashboard([]),writes=0,reads=0,clock=now();
  const signal=new AbortController();
  if(mode==='existing')value=dashboard([{...row,starts_at:'2030-01-05T18:30:00.000Z',ends_at:'2030-01-06T18:30:00.000Z'}]);
  if(mode==='foreign-before')value=dashboard([{...row,customer_profile_id:other}]);
  if(mode==='truncated')value.truncated=true;
  if(mode==='duplicate')value=dashboard([{...row,status:'left'},{...row,status:'left'}]);
  if(mode==='past')clock=Date.parse(window.startsAt);
  if(mode==='old-row')value=dashboard([{...row,status:'left'}]);
  const task=submitReviewedCustomerWaitlist({actorId:actor,serviceId:service,firstDate,lastDate,quote,now:()=>clock,signal:signal.signal,
   readPolicy:async s=>{assert.equal(s,service);return mode==='changed-quote'?{...quote,priceMinor:1}:quote;},
   read:async opts=>{reads++;assert.equal(opts.expectedUserId,actor);assert.equal(opts.signal,signal.signal);return value;},
   send:async(cmd,opts)=>{
    writes++;assert.equal(opts.expectedUserId,actor);assert.deepEqual(cmd,{action:'joinWaitlist',serviceListingId:service,marketCode:'IN',...window});
    if(mode==='aborted')signal.abort();
    if(mode!=='missing')value=dashboard([{...row,status:mode==='offered'?'offered':'waiting',customer_profile_id:mode==='foreign-after'?other:actor,service_listing_id:mode==='wrong-service'?other:service,market_code:mode==='wrong-market'?'GB':'IN',ends_at:mode==='wrong-window'?'2030-01-04T18:30:00.000001Z':row.ends_at}]);
    if(mode==='lost')throw Error('Lost response');
    return{entryId:mode==='wrong-receipt'?other:entry};
   }
  });
  if(['waiting','offered','lost','existing'].includes(mode)){
   const result=await task;assert.match(result.message,mode==='existing'?/already have an active/:/No appointment is booked yet/);assert.equal(result.dashboard.waitlist.length,1);
  }else await assert.rejects(task,undefined,mode);
  assert.equal(writes,['existing','foreign-before','changed-quote','truncated','duplicate','past'].includes(mode)?0:1,mode);
  if(mode==='aborted')assert.equal(reads,1);
 }
});

test('website does not dispatch after the confirmed India date becomes stale while waiting for the account read',async()=>{
 let clock=now(),writes=0;
 await assert.rejects(submitReviewedCustomerWaitlist({actorId:actor,serviceId:service,firstDate,lastDate,quote,signal:new AbortController().signal,now:()=>clock,readPolicy:async()=>quote,
  read:async()=>{clock=Date.parse(window.startsAt);return dashboard([]);},send:async()=>{writes++;}}),/dates changed/);
 assert.equal(writes,0);
});

function mount(options={}){
 const node=()=>({value:'',textContent:'',hidden:false,disabled:false,handlers:{},addEventListener(k,fn){this.handlers[k]=fn;},focus(){this.focused=true;}});
 const elements=new Map(),q=selector=>{if(!elements.has(selector))elements.set(selector,node());return elements.get(selector);};
 const form={...node(),querySelector:q},states=[];
 const ui=bindCustomerWaitlist(form,{now,onReview:open=>states.push(open),...options});
 const submit=()=>form.handlers.submit({preventDefault(){}});
 return{ui,q,states,submit};
}
test('website date form requires review, supports cancellation and prevents double submission',async()=>{
 let count=0,finish;const f=mount();
 f.ui.setScope({title:quote.title,onConfirm:async(dates,signal)=>{count++;assert.deepEqual(dates,{firstDate,lastDate});assert.equal(signal.aborted,false);return new Promise(r=>{finish=r;});}});
 assert.equal(f.q('[name=firstDate]').min,'2030-01-03');
 f.q('[name=firstDate]').value='2030-01-02';f.submit();assert.match(f.q('[data-waitlist-status]').textContent,/future dates/);assert.equal(count,0);
 f.q('[name=firstDate]').value=firstDate;f.q('[name=lastDate]').value=lastDate;f.submit();
 assert.equal(f.states.at(-1),true);assert.match(f.q('[data-waitlist-summary]').textContent,/2030-01-03 through 2030-01-04/);assert.equal(count,0);
 f.q('[data-waitlist-cancel]').handlers.click();assert.equal(f.states.at(-1),false);assert.equal(count,0);
 f.submit();const pending=f.q('[data-waitlist-confirm]').handlers.click();await tick();await f.q('[data-waitlist-confirm]').handlers.click();assert.equal(count,1);
 finish('Waiting-list entry verified. No appointment is booked yet.');await pending;assert.match(f.q('[data-waitlist-status]').textContent,/No appointment is booked yet/);
 f.submit();assert.equal(count,1);assert.equal(f.q('[data-waitlist-prepare]').disabled,true);assert.equal(f.states.at(-1),false);
 f.ui.clear();assert.equal(f.q('[data-waitlist-status]').textContent,'');
});

test('uncertain request remains locked and late account-scope results cannot appear',async()=>{
 for(const mode of ['lost','scope','deadline']){
  let finish,writes=0,active;
  const f=mount({timeoutMs:mode==='deadline'?10:1000});
  f.ui.setScope({title:quote.title,onConfirm:async(dates,signal)=>{active=signal;writes++;if(mode==='lost')throw Error('Lost response');return new Promise(r=>{finish=r;});}});
  f.q('[name=firstDate]').value=firstDate;f.q('[name=lastDate]').value=lastDate;f.submit();
  const pending=f.q('[data-waitlist-confirm]').handlers.click();await tick();
  if(mode==='scope'){f.ui.clear();assert.equal(active.aborted,true);finish('Sensitive previous account result');}
  await pending;
  assert.equal(writes,1);assert.doesNotMatch(f.q('[data-waitlist-status]').textContent,/Sensitive previous account/);
  if(mode!=='scope'){assert.match(f.q('[data-waitlist-status]').textContent,/not confirmed/);assert.equal(f.q('[data-waitlist-prepare]').disabled,true);}
  if(mode==='deadline'){assert.equal(active.aborted,true);finish('Late result');await tick();assert.doesNotMatch(f.q('[data-waitlist-status]').textContent,/Late result/);}
 }
});

test('actual appointment page uses reviewed waiting-list controls, scope cleanup and shared submission instead of direct mutation',()=>{
 const page=readFileSync(new URL('../src/pages/appointments.astro',import.meta.url),'utf8');
 assert.match(page,/name="firstDate" type="date"/);
 assert.match(page,/name="lastDate" type="date"/);
 assert.match(page,/data-waitlist-confirm/);
 assert.match(page,/waitlist=bindCustomerWaitlist\(waitlistForm/);
 assert.match(page,/submitReviewedCustomerWaitlist\(\{actorId,serviceId,\.\.\.dates/);
 assert.doesNotMatch(page,/mutate\(\{ action:'joinWaitlist'/);
 assert.match(page,/pagehide[^\n]*waitlist\.clear\(\)/);
});
