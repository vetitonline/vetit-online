import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import * as slotQuery from '../src/lib/services/appointment-slots.js';
import {requestAppointmentSlots} from '../src/lib/services/appointment-client.js';
import {bindCustomerSlotBrowser,submitReviewedCustomerBooking,submitReviewedCustomerReschedule} from '../src/lib/services/customer-slot-browser.js';
import {INITIAL_APPOINTMENT_POLICY} from '../src/lib/services/appointment-lifecycle.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const service=id(1),actor=id(2),booking=id(3),origin='https://isolated.example.invalid',day=slotQuery.indiaSlotDate(Date.now()+86400000);
const rows=Array.from({length:121},(_,i)=>({id:id(100+i),service_listing_id:service,starts_at:day+'T03:30:00.000123Z',ends_at:day+'T04:00:00.000123Z'}));
const quote={title:'Synthetic consultation',priceMinor:25000,currencyCode:'INR',policy:INITIAL_APPOINTMENT_POLICY};
function routeHarness(){
 let data=rows.slice(),calls=[],queries=[];
 const out=ts.transpileModule(readFileSync(new URL('../src/pages/api/services/slots.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const modules={'@supabase/supabase-js':{createClient:()=>({from(name){assert.equal(name,'appointment_slots');const query={filters:[],cursor:null,sort:[]};queries.push(query);const q={};for(const method of ['select','eq','gt','gte','lt'])q[method]=(...args)=>{query.filters.push([method,...args]);return q;};q.order=(field)=>{query.sort.push(field);return q;};q.or=value=>{query.cursor=value;return q;};q.limit=async limit=>{
  query.limit=limit;let result=data;
  const exact=query.filters.find(f=>f[0]==='eq'&&f[1]==='id');if(exact)result=result.filter(s=>s.id===exact[2]);
  if(query.cursor){const cursorId=query.cursor.match(/id\.gt\.([0-9a-f-]+)/)[1];result=result.filter(s=>s.id>cursorId);}
  return{data:result.slice(0,limit),error:null};
 };return q;}})},'../../../lib/services/appointment-slots.js':slotQuery,'../../../lib/supabase/config':{getSupabasePublicConfig:()=>({url:origin,publishableKey:'synthetic'})}};
 const exports={};new Function('require','exports',out)(name=>modules[name],exports);
 const fetchImpl=async(url,init)=>{calls.push({url,init});return exports.GET({url:new URL(url)});};
 return{fetchImpl,queries,calls,remove:slotId=>{data=data.filter(s=>s.id!==slotId);}};
}
test('actual public route and client page equal-time resources without losing microseconds and read exact slots',async()=>{
 const h=routeHarness(),options={baseUrl:origin,serviceListingId:service,fetchImpl:h.fetchImpl};
 const first=await requestAppointmentSlots({...options,localDate:day});assert.equal(first.slots.length,50);assert.equal(first.nextCursor.afterStart,rows[49].starts_at);assert.deepEqual(h.queries[0].sort,['starts_at','id']);assert.equal(h.queries[0].limit,51);
 const second=await requestAppointmentSlots({...options,localDate:day,...first.nextCursor});const third=await requestAppointmentSlots({...options,localDate:day,...second.nextCursor});
 assert.equal(second.slots.length,50);assert.equal(third.slots.length,21);assert.equal(third.nextCursor,null);assert.equal(new Set([...first.slots,...second.slots,...third.slots].map(s=>s.id)).size,121);
 assert.match(h.queries[1].cursor,/000123Z/);const target=third.slots.at(-1);
 const exact=await requestAppointmentSlots({...options,slotId:target.id});assert.deepEqual(exact.slots,[target]);assert.equal(h.queries.at(-1).filters.find(x=>x[1]==='id')[2],target.id);
 h.remove(target.id);assert.deepEqual((await requestAppointmentSlots({...options,slotId:target.id})).slots,[]);
 for(const call of h.calls){assert.equal(call.init.credentials,'omit');assert.equal(call.init.cache,'no-store');}
});
test('calendar queries reject mixed scope, invalid dates, duplicate or injected cursor fields',()=>{
 const parse=params=>slotQuery.parseAppointmentSlotQuery(new URLSearchParams({serviceListingId:service,...params}));
 for(const bad of [{localDate:'2026-02-30'},{localDate:day,slotId:rows[0].id},{localDate:day,afterStart:rows[0].starts_at},{localDate:day,afterStart:rows[0].starts_at+',id.gt.x',afterId:rows[0].id},{localDate:day,from:rows[0].starts_at},{slotId:actor,other:'x'}])assert.throws(()=>parse(bad));
 assert.throws(()=>slotQuery.parseAppointmentSlotQuery(new URLSearchParams('serviceListingId='+service+'&localDate='+day+'&localDate='+day)));
});
test('client rejects foreign exact slot, false cursor and non-increasing same-time rows',async()=>{
 const payload={apiVersion:1,state:'available',serviceListingId:service,slots:rows.slice(0,50),truncated:true,localDate:day,nextCursor:{afterStart:rows[49].starts_at,afterId:rows[49].id}};
 for(const bad of [{...payload,nextCursor:{...payload.nextCursor,afterId:actor}},{...payload,slots:[rows[1],rows[0],...rows.slice(2,50)]},{...payload,localDate:'2026-12-01'}])await assert.rejects(requestAppointmentSlots({baseUrl:origin,serviceListingId:service,localDate:day,fetchImpl:async()=>Response.json(bad)}));
 await assert.rejects(requestAppointmentSlots({baseUrl:origin,serviceListingId:service,slotId:rows[0].id,fetchImpl:async()=>Response.json({apiVersion:1,state:'available',serviceListingId:service,slotId:rows[0].id,slots:[rows[1]],truncated:false})}));
});
const tick=()=>new Promise(r=>setImmediate(r));
test('actual website form paginates and requires explicit review of a later slot; vanished slot cannot dispatch',async()=>{
 const old=globalThis.document,make=()=>({children:[],handlers:{},value:'',textContent:'',disabled:false,hidden:false,append(...x){this.children.push(...x);},replaceChildren(...x){this.children=x;},addEventListener(k,f){this.handlers[k]=f;},focus(){}});
 globalThis.document={createElement:make};
 try{
  const h=routeHarness(),elements=new Map(),node=k=>{if(!elements.has(k))elements.set(k,make());return elements.get(k);},form={...make(),querySelector:node},written=[];
  const ui=bindCustomerSlotBrowser(form,{read:opts=>requestAppointmentSlots({...opts,baseUrl:origin,fetchImpl:h.fetchImpl})});
  ui.setScope({serviceId:service,reviewText:'Synthetic consultation · ₹250',onConfirm:async slot=>{written.push(slot.id);return 'Verified request';}});await tick();
  node('[name=localDate]').value=day;form.handlers.submit({preventDefault(){}});await tick();node('[data-slot-next]').handlers.click();await tick();node('[data-slot-next]').handlers.click();await tick();
  assert.match(node('[data-slot-page]').textContent,/Page 3/);const choose=()=>node('[data-slot-list]').children[0].handlers.click();choose();assert.equal(written.length,0);node('[data-slot-cancel]').handlers.click();choose();await node('[data-slot-confirm]').handlers.click();assert.equal(written[0],rows[100].id);assert.match(node('[data-slot-status]').textContent,/Verified request/);
  form.handlers.submit({preventDefault(){}});await tick();choose();h.remove(rows[0].id);await node('[data-slot-confirm]').handlers.click();assert.equal(written.length,1);assert.match(node('[data-slot-status]').textContent,/no longer available/);ui.clear();
 }finally{globalThis.document=old;}
});
test('website reviewed booking binds the actor and exact price to the write, reconciles lost acknowledgement, blocks stale or foreign records',async()=>{
 const slot={id:rows[120].id,startsAt:rows[120].starts_at,endsAt:rows[120].ends_at};
 for(const mode of ['success','lost','price','foreign','wrong-receipt','missing']){
  let writes=0,dashboard={actorId:mode==='foreign'?id(9):actor,bookings:[],truncated:false};
  const task=submitReviewedCustomerBooking({serviceId:service,actorId:actor,slot,quote,signal:new AbortController().signal,
   readPolicy:async()=>({...quote,priceMinor:mode==='price'?1:quote.priceMinor}),read:async o=>{assert.equal(o.expectedUserId,actor);return dashboard;},
   send:async(c,o)=>{assert.equal(o.expectedUserId,actor);assert.equal(c.slotId,slot.id);assert.equal(c.expectedPriceMinor,25000);writes++;
    if(mode!=='missing')dashboard={...dashboard,bookings:[{id:booking,customer_profile_id:actor,appointment_slot_id:slot.id,service_listing_id:service,status:'requested',requested_start:slot.startsAt,requested_end:slot.endsAt,price_minor:25000,currency_code:'INR',lifecycle_policy_snapshot:quote.policy}]};
    if(mode==='lost')throw Error('lost');return{bookingId:mode==='wrong-receipt'?id(999):booking};}});
  if(['success','lost'].includes(mode)){const result=await task;assert.match(result.message,mode==='lost'?/original response was not confirmed/:/request verified/);}
  else await assert.rejects(task);
  assert.equal(writes,['price','foreign'].includes(mode)?0:1);
 }
});

test('website replacement calendar skips current slot without losing cursor and locks after a verified change',async()=>{
 const old=globalThis.document,make=()=>({children:[],handlers:{},value:'',textContent:'',disabled:false,hidden:false,append(...x){this.children.push(...x);},replaceChildren(...x){this.children=x;},addEventListener(k,f){this.handlers[k]=f;},focus(){}});
 globalThis.document={createElement:make};
 try{
  const h=routeHarness(),elements=new Map(),node=k=>{if(!elements.has(k))elements.set(k,make());return elements.get(k);},form={...make(),querySelector:node},written=[];
  const ui=bindCustomerSlotBrowser(form,{read:opts=>requestAppointmentSlots({...opts,baseUrl:origin,fetchImpl:h.fetchImpl})});
  ui.setScope({serviceId:service,reviewText:'Original terms stay unchanged',excludeSlotId:rows[49].id,singleChange:true,onConfirm:async slot=>{written.push(slot.id);return 'Replacement verified';}});await tick();
  node('[name=localDate]').value=day;form.handlers.submit({preventDefault(){}});await tick();assert.equal(node('[data-slot-list]').children.length,49);
  node('[data-slot-next]').handlers.click();await tick();assert.match(h.queries.at(-1).cursor,new RegExp(rows[49].id));node('[data-slot-next]').handlers.click();await tick();
  assert.match(node('[data-slot-page]').textContent,/Page 3/);node('[data-slot-list]').children.at(-1).handlers.click();assert.equal(written.length,0);assert.match(node('[data-slot-summary]').textContent,/Original terms stay unchanged/);
  await node('[data-slot-confirm]').handlers.click();assert.equal(written[0],rows[120].id);assert.match(node('[data-slot-status]').textContent,/Replacement verified/);assert.equal(node('[data-slot-load]').disabled,true);
  form.handlers.submit({preventDefault(){}});await tick();assert.equal(written.length,1);ui.clear();
 }finally{globalThis.document=old;}
});

test('website rescheduling verifies original actor, revision, interval, price and terms; lost response does not replay',async()=>{
 const original={id:booking,customer_profile_id:actor,service_listing_id:service,appointment_slot_id:id(999),status:'requested',lifecycle_revision:1,lifecycle_policy_snapshot:quote.policy,requested_start:new Date(Date.now()+5*86400000).toISOString(),requested_end:new Date(Date.now()+5*86400000+1800000).toISOString(),price_minor:25000,currency_code:'INR'};
 const slot={id:rows[120].id,startsAt:rows[120].starts_at,endsAt:rows[120].ends_at};
 for(const mode of ['success','lost','foreign','revision','price-before','policy-before','interval-before','price-after','policy-after','interval-after','wrong-receipt','missing','cancelled']){
  let writes=0,dashboard={actorId:mode==='foreign'?id(8):actor,bookings:[{...original}],truncated:false};
  if(mode==='revision')dashboard.bookings[0].lifecycle_revision=2;
  if(mode==='price-before')dashboard.bookings[0].price_minor=1;
  if(mode==='policy-before')dashboard.bookings[0].lifecycle_policy_snapshot={...quote.policy,allowReschedule:false};
  if(mode==='interval-before')dashboard.bookings[0].requested_end=new Date(Date.now()+5*86400000+3600000).toISOString();
  const task=submitReviewedCustomerReschedule({actorId:actor,booking:original,slot,signal:new AbortController().signal,read:async opts=>{assert.equal(opts.expectedUserId,actor);return dashboard;},send:async(cmd,opts)=>{
   writes++;assert.equal(opts.expectedUserId,actor);assert.deepEqual(cmd,{action:'reschedule',bookingId:booking,slotId:slot.id,expectedRevision:1});
   if(mode!=='missing')dashboard={...dashboard,bookings:[{...original,appointment_slot_id:slot.id,requested_start:mode==='interval-after'?slot.startsAt.replace('000123','000124'):slot.startsAt,requested_end:slot.endsAt,lifecycle_revision:2,price_minor:mode==='price-after'?1:25000,lifecycle_policy_snapshot:mode==='policy-after'?{...quote.policy,allowReschedule:false}:quote.policy,status:mode==='cancelled'?'cancelled':'requested'}]};
   if(mode==='lost')throw Error('Lost acknowledgement');return{bookingId:mode==='wrong-receipt'?id(777):booking};
  }});
  if(['success','lost'].includes(mode)){const result=await task;assert.match(result.message,mode==='lost'?/original response was not confirmed/:/rescheduled and verified/);}else await assert.rejects(task);
  assert.equal(writes,['foreign','revision','price-before','policy-before','interval-before'].includes(mode)?0:1,mode);
 }
});

test('website booking readback requires exact database microseconds, allowing equivalent timezone offsets',async()=>{
 const slot={id:rows[0].id,startsAt:rows[0].starts_at,endsAt:rows[0].ends_at};
 for(const mode of ['wrong-start','wrong-end','equivalent-offset']){
  let writes=0,dashboard={actorId:actor,bookings:[],truncated:false};
  const operation=submitReviewedCustomerBooking({serviceId:service,actorId:actor,slot,quote,signal:new AbortController().signal,readPolicy:async()=>quote,read:async()=>dashboard,send:async()=>{
   writes++;dashboard={...dashboard,bookings:[{id:booking,customer_profile_id:actor,appointment_slot_id:slot.id,service_listing_id:service,status:'requested',requested_start:mode==='wrong-start'?slot.startsAt.replace('000123','000124'):day+'T09:00:00.000123+05:30',requested_end:mode==='wrong-end'?slot.endsAt.replace('000123','000124'):day+'T09:30:00.000123+05:30',price_minor:quote.priceMinor,currency_code:quote.currencyCode,lifecycle_policy_snapshot:quote.policy}]};return{bookingId:booking};
  }});
  if(mode==='equivalent-offset')assert.match((await operation).message,/request verified/);else await assert.rejects(operation,/not confirmed/);assert.equal(writes,1);
 }
});
