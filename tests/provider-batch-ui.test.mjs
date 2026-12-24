import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as plannerModule from '../src/lib/services/provider-availability.js';
import * as lifecycle from '../src/lib/services/appointment-lifecycle.js';
import * as security from '../src/lib/api/request-security.js';
import * as jsonBody from '../src/lib/api/json-body.js';
import * as notices from '../src/lib/services/appointment-notifications.js';
import * as endpoints from '../src/lib/supabase/test-endpoints.js';
import {getProviderAvailability,probeProviderAvailabilityBatch,getProviderCalendar,sendAppointmentCommand} from '../src/lib/services/appointment-lifecycle-client.js';
import {bindProviderCalendar} from '../src/lib/services/provider-calendar-browser.js';
import {bindProviderAvailabilityForm} from '../src/lib/services/provider-availability-browser.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import {createProviderSchedule} from '../mobile/src/provider-schedule.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),business=id(2),service=id(3),foreign=id(4),token='synthetic.header.signature',origin='https://isolated-test.example.invalid';
const now=Date.parse('2026-12-24T00:00:00Z'),allDays=[0,1,2,3,4,5,6];
const input={serviceListingId:service,firstDate:'2026-12-25',lastDate:'2026-12-27',weekdays:[5,0],startLocalTime:'09:00',endLocalTime:'10:00',resourceKey:'room_1'};
const view=()=>({apiVersion:1,actorId:actor,businessId:business,services:[{id:service,title:'Approved consultation',durationMinutes:30,canSchedule:true},{id:foreign,title:'Private draft',durationMinutes:45,canSchedule:false}],slots:[],truncated:false,servicesTruncated:false,slotsTruncated:false});
function receipt(command){const plan=lifecycle.previewAvailabilityBatch(command,0+Date.parse(command.localDates[0]+'T00:00:00+05:30')-86400000);return{status:'scheduled',serviceListingId:command.serviceListingId,resourceKey:command.resourceKey,timezone:'Asia/Kolkata',count:plan.count,slots:plan.slots.map((s,i)=>({...s,slotId:id(100+i),status:i===0?'held':'available'}))};}
function committed(data,command,returned=receipt(command)){return{...data,slots:[...data.slots,...returned.slots.map(s=>({id:s.slotId,serviceId:command.serviceListingId,resourceKey:command.resourceKey,startsAt:s.startsAt,endsAt:s.endsAt,status:s.status}))]};}
function probe(data,command){
 const plan=lifecycle.expandAvailabilityBatch(command),current=data.services.find(s=>s.id===command.serviceListingId);
 const rows=data.slots.filter(s=>s.resourceKey===command.resourceKey);
 const matches=rows.filter(s=>s.serviceId===current.id&&plan.slots.some(w=>Date.parse(w.startsAt)===Date.parse(s.startsAt)&&Date.parse(w.endsAt)===Date.parse(s.endsAt)));
 const conflict=rows.some(s=>plan.slots.some(w=>(s.status!=='cancelled'&&Date.parse(s.startsAt)<Date.parse(w.endsAt)&&Date.parse(s.endsAt)>Date.parse(w.startsAt))||(s.serviceId===current.id&&Date.parse(s.startsAt)===Date.parse(w.startsAt))));
 return{apiVersion:1,businessId:data.businessId,actorId:data.actorId,service:current,conflict,windowAllowed:true,matches};
}
function setup(opts={}){let data=view(),writes=0,reads=0;const states=[];const host=plannerModule.createProviderBatchPlanner({now:()=>now,render:s=>states.push(s),read:async(b,a)=>{reads++;assert.equal(b,business);if(a)assert.equal(a,actor);return structuredClone(data);},probe:async(b,c,a)=>{reads++;assert.equal(b,business);assert.equal(a,actor);return probe(data,c);},send:async(c,a)=>{writes++;assert.equal(a,actor);const r=receipt(c);data=committed(data,c,r);return r;},...opts});return{host,states,counts:()=>({writes,reads}),get:()=>data,set:v=>{data=v;}};}
test('date range, selected weekdays and explicit IST work without a device timezone; only current eligible services can prepare',()=>{
 assert.deepEqual(plannerModule.availabilityDates(input.firstDate,input.lastDate,input.weekdays),['2026-12-25','2026-12-27']);
 const plan=plannerModule.prepareProviderBatch(view(),input,now);assert.equal(plan.count,4);assert.equal(plan.slots[0].startsAt,'2026-12-25T03:30:00.000Z');assert.match(plannerModule.summarizeProviderBatch(plan),/4 slots.*30 min.*IST/);
 for(const bad of [{...input,lastDate:'2027-01-09'},{...input,lastDate:'2026-02-30'},{...input,weekdays:[]},{...input,serviceListingId:foreign},{...input,endLocalTime:'09:45'}])assert.throws(()=>plannerModule.prepareProviderBatch(view(),bad,now));
 assert.throws(()=>plannerModule.prepareProviderBatch({...view(),truncated:true,servicesTruncated:true},input,now),/complete/);
 const existing={id:id(99),serviceId:id(9),startsAt:plan.slots[0].startsAt,endsAt:plan.slots[0].endsAt,resourceKey:'room_1',status:'booked'};
 assert.throws(()=>plannerModule.prepareProviderBatch({...view(),slots:[existing]},input,now),/already has a slot/);
 assert.doesNotThrow(()=>plannerModule.prepareProviderBatch({...view(),slots:[{...existing,resourceKey:'room_2'}]},input,now));
 assert.doesNotThrow(()=>plannerModule.prepareProviderBatch({...view(),truncated:true,slotsTruncated:true,slots:Array.from({length:200},(_,i)=>({...existing,id:id(400+i),resourceKey:'room_2'}))},input,now));
});
test('private projection rejects foreign account/scope, ambiguous IDs, malformed service and slot metadata and strips extra fields',()=>{
 const data=view();assert.deepEqual(plannerModule.projectProviderAvailability({...data,privateCredential:'must not project'},business,actor),data);
 for(const bad of [{...data,actorId:foreign},{...data,businessId:foreign},{...data,services:[data.services[0],data.services[0]]},{...data,services:[{...data.services[0],durationMinutes:null}]},{...data,truncated:'false'},{...data,truncated:true},{...data,slots:[{id:foreign,serviceId:service,resourceKey:'default',status:'available',startsAt:'2026-12-25T09:00',endsAt:'2026-12-25T10:00'}]}])assert.throws(()=>plannerModule.projectProviderAvailability(bad,business,actor));
});
test('explicit confirm reads current scope, coalesces taps and checks exact receipt in fresh records',async()=>{
 const h=setup();await h.host.load(business);assert.equal(h.host.snapshot().phase,'ready');assert.equal(h.host.prepare(input),true);assert.equal(h.host.snapshot().phase,'confirm');assert.equal(h.counts().writes,0);
 h.host.cancel();assert.equal(h.host.snapshot().phase,'ready');await h.host.confirm();assert.equal(h.counts().writes,0);
 h.host.prepare(input);const first=h.host.confirm();assert.equal(h.host.confirm(),first);await first;assert.deepEqual(h.counts(),{writes:1,reads:3});assert.equal(h.host.snapshot().phase,'success');assert.equal(h.host.snapshot().count,4);
 assert.equal(h.host.prepare(input),false);assert.equal(h.counts().writes,1);h.host.dispose();
});
test('duration or eligibility changes and conflicts in the fresh read stop dispatch and require reconciliation',async()=>{
 const h=setup();await h.host.load(business);h.host.prepare(input);h.set({...view(),services:[{...view().services[0],durationMinutes:15}]});await h.host.confirm();assert.equal(h.counts().writes,0);assert.equal(h.host.snapshot().phase,'rejected');assert.equal(h.host.prepare(input),false);await h.host.reconcile();assert.equal(h.host.snapshot().phase,'ready');assert.equal(h.host.prepare(input),true);assert.equal(h.host.snapshot().plan.count,8);h.host.dispose();
});
test('unknown outcomes cannot replay; a partial readback remains uncertain and complete windows reconcile without claiming authorship',async()=>{
 let writes=0,h;h=setup({send:async c=>{writes++;h.set(committed(h.get(),c));throw Object.assign(Error('network unavailable'),{status:0});}});
 await h.host.load(business);h.host.prepare(input);await h.host.confirm();assert.equal(h.host.snapshot().phase,'uncertain');assert.equal(h.host.prepare(input),false);await h.host.confirm();assert.equal(writes,1);
 const result=h.get();h.set({...result,slots:result.slots.slice(0,3)});await h.host.reconcile();assert.equal(h.host.snapshot().phase,'uncertain');h.set(result);await h.host.reconcile();assert.equal(h.host.snapshot().phase,'success');assert.match(h.host.snapshot().message,/original response was not confirmed/);assert.equal(writes,1);h.host.dispose();
});
test('a valid receipt with wrong readback IDs is not reported as success; account changes and clear prevent dispatch',async()=>{
 let h;h=setup({send:async c=>{const r=receipt(c);h.set({...committed(h.get(),c),slots:committed(h.get(),c).slots.map((s,i)=>({...s,id:id(300+i)}))});return r;}});
 await h.host.load(business);h.host.prepare(input);await h.host.confirm();assert.equal(h.host.snapshot().phase,'uncertain');await h.host.reconcile();assert.equal(h.host.snapshot().phase,'uncertain');h.host.dispose();
 let writes=0,finish;const other=setup({probe:async()=>new Promise(r=>finish=r),send:async()=>{writes++;}});
 await other.host.load(business);other.host.prepare(input);const pending=other.host.confirm();await drainNativeTasks();other.host.clear();finish({...probe(view(),lifecycle.previewAvailabilityBatch({action:"scheduleBatch",serviceListingId:service,localDates:["2026-12-25"],startLocalTime:"09:00",endLocalTime:"10:00",expectedDurationMinutes:30,resourceKey:"room_1"},now).command),actorId:foreign});await pending;assert.equal(writes,0);assert.equal(other.host.snapshot().phase,'idle');other.host.dispose();
});
function compile(path,deps){const output=ts.transpileModule(readFileSync(new URL('../'+path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const exports={};new Function('require','exports',output)(name=>{assert.ok(Object.hasOwn(deps,name),name);return deps[name];},exports);return exports;}
test('private availability API uses exact verified actor, business and query and native transport sends expected bearer',async()=>{
 let verified=actor,raw=view();const rpc=[];
 const route=compile('src/pages/api/appointments.ts',{'@supabase/supabase-js':{createClient:()=>({})},'../../lib/supabase/config':{getSupabasePublicConfig:()=>null},'../../lib/supabase/api-auth':{authenticateApiRequest:async()=>verified?{state:'authenticated',user:{id:verified},supabase:{}}:{state:'unauthenticated'}},'../../lib/api/request-security.js':security,'../../lib/api/json-body.js':jsonBody,'../../lib/services/appointment-lifecycle.js':lifecycle,'../../lib/services/provider-availability.js':plannerModule,'../../lib/services/appointment-notifications.js':notices,'../../lib/services/appointment-lifecycle-api':{appointmentRpcStatus:()=>403,callAppointmentLifecycle:async(_c,name,args)=>{rpc.push({name,args});return{data:raw};}}});
 const calls=[],fetchImpl=async(url,init)=>{calls.push(init);const request=new Request(url,init);return nativeTestApiRejection(request)??route[request.method]({request,cookies:{},url:new URL(url)});};
 const request=()=>getProviderAvailability(business,{baseUrl:origin,accessToken:token,expectedUserId:actor,fetchImpl});
 assert.deepEqual(await request(),raw);assert.deepEqual(rpc,[{name:'appointment_provider_availability',args:{p_business_id:business}}]);assert.equal(calls[0].credentials,'omit');assert.equal(calls[0].headers['x-vetit-expected-user'],actor);
 verified=foreign;await assert.rejects(request(),e=>e.status===401);assert.equal(rpc.length,1);verified=actor;
 const bad=new Request(origin+'/api/appointments?view=availability&businessId='+business+'&businessId='+foreign,{headers:{authorization:'Bearer '+token}});assert.equal((await route.GET({request:bad,url:new URL(bad.url),cookies:{}})).status,422);assert.equal(rpc.length,1);
 raw={...raw,businessId:foreign};await assert.rejects(request(),e=>e.status===503);verified=null;await assert.rejects(request(),e=>e.status===401);
 verified=actor;const command=plannerModule.prepareProviderBatch(view(),input,now).command,options={baseUrl:origin,accessToken:token,expectedUserId:actor,fetchImpl};
 raw=probe(view(),command);assert.deepEqual(await probeProviderAvailabilityBatch(business,command,options),raw);assert.equal(rpc.at(-1).name,'appointment_provider_batch_probe');assert.equal(calls.at(-1).method,'POST');
 const before=rpc.length;const badProbe=new Request(origin+'/api/appointments?view=availabilityBatch&businessId='+business,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(command)});
 assert.equal((await route.POST({request:badProbe,cookies:{}})).status,401);assert.equal(rpc.length,before);
 const calendarQuery={localDate:calendarDay};raw=calendarPage(calendarRows(),calendarQuery);
 const page=await getProviderCalendar(business,calendarQuery,options);assert.equal(page.slots.length,50);assert.deepEqual(page.nextCursor,raw.nextCursor);assert.equal(rpc.at(-1).name,'appointment_provider_calendar');
 const wrongCalendar=new Request(origin+'/api/appointments?view=availabilityCalendar&businessId='+business+'&localDate='+calendarDay+'&afterId='+service,{headers:{authorization:'Bearer '+token}});const invalid=await route.GET({request:wrongCalendar,cookies:{},url:new URL(wrongCalendar.url)});assert.equal(invalid.status,422);assert.equal(invalid.headers.get('cache-control'),'private, no-store');

});
function fakeForm(){
 const elements=new Map(),make=()=>({value:'',textContent:'',hidden:false,disabled:false,handlers:{},addEventListener(name,fn){this.handlers[name]=fn;},focus(){this.focused=true;},replaceChildren(...opts){this.options=opts;this.value=opts[0]?.value??'';},add(option){this.options.push(option);}});
 const keys=['[data-batch-fields]','[name=serviceListingId]','[data-batch-review]','[data-batch-summary]','[data-batch-status]','[data-batch-confirm]','[data-batch-cancel]','[data-batch-check]','[data-batch-refresh]','[data-batch-ready]','[name=firstDate]','[name=lastDate]','[name=startLocalTime]','[name=endLocalTime]','[name=resourceKey]'];
 for(const key of keys)elements.set(key,make());
 const form={...make(),querySelector:s=>elements.get(s),querySelectorAll:()=>input.weekdays.map(value=>({value:String(value)}))};
 const set=(name,value)=>{elements.get('[name='+name+']').value=value;};
 for(const [key,value] of Object.entries(input))if(key!=='weekdays')set(key,value);
 return{form,set,get:key=>elements.get(key),click:async key=>{elements.get(key).handlers.click();await drainNativeTasks();}};
}
test('actual browser form handlers preview, cancel, confirm and verify without a replay',async()=>{
 const old=globalThis.Option;globalThis.Option=class{constructor(text,value){this.text=text;this.value=value;}};
 try{
  let data=view(),writes=0,refreshes=0;const ui=fakeForm();
  const binder=bindProviderAvailabilityForm(ui.form,{now:()=>now,read:async()=>data,probe:async(_b,c)=>probe(data,c),send:async(c,o)=>{writes++;assert.equal(o.expectedUserId,actor);const r=receipt(c);data=committed(data,c,r);return r;},onVerified:()=>refreshes++});
  binder.setScope(business);await drainNativeTasks();
  assert.equal(ui.get('[name=serviceListingId]').options.length,2);
  for(const [key,value] of Object.entries(input))if(key!=='weekdays')ui.set(key,value);
  ui.form.handlers.submit({preventDefault(){}});assert.equal(writes,0);assert.equal(ui.get('[data-batch-review]').hidden,false);assert.match(ui.get('[data-batch-summary]').textContent,/4 slots/);
  await ui.click('[data-batch-cancel]');assert.equal(writes,0);
  ui.form.handlers.submit({preventDefault(){}});await ui.click('[data-batch-confirm]');await drainNativeTasks();assert.equal(writes,1);assert.equal(refreshes,1);assert.match(ui.get('[data-batch-status]').textContent,/4 slots verified/);binder.dispose();
 }finally{globalThis.Option=old;}
});
test('actual native component uses approved duration, review and fresh readback on shared Android/iOS screen',async()=>{
 let data=view(),writes=0,reads=0;const identity={userId:actor},session={snapshot:()=>identity,getSession:async()=>({...identity,accessToken:token}),subscribe:()=>()=>{}};
 const ui=mountNativeComponent('NativeAvailabilityBatch.tsx','NativeAvailabilityBatch',{session,apiBaseUrl:origin,testApiOrigin:origin,businessId:business,externalBusy:false,onBusy:()=>{}},{
  '../../src/lib/services/provider-availability.js':plannerModule,
  '../../src/lib/services/appointment-lifecycle-client.js':{getProviderAvailability:async(_id,options)=>{reads++;assert.equal(options.expectedUserId,actor);assert.equal(options.accessToken,token);return data;},probeProviderAvailabilityBatch:async(_b,c,o)=>{reads++;assert.equal(o.expectedUserId,actor);assert.equal(o.accessToken,token);return probe(data,c);},sendAppointmentCommand:async(c,o)=>{writes++;assert.equal(o.expectedUserId,actor);const r=receipt(c);data=committed(data,c,r);return r;}},
  '../../src/lib/supabase/test-endpoints.js':endpoints
 });
 await drainNativeTasks();ui.render();assert.ok(ui.button('Private draft · Not ready for booking').props.disabled);ui.button('Approved consultation · 30 min').props.onPress();ui.render();ui.input('Start time (HH:MM IST)','09:00');ui.input('End time (HH:MM IST)','10:00');ui.button('Review availability').props.onPress();ui.render();assert.match(ui.text(),/2 slots.*30 min.*IST/);assert.equal(writes,0);
 ui.button('Keep schedule unchanged').props.onPress();ui.render();assert.equal(writes,0);ui.button('Review availability').props.onPress();ui.render();ui.button('Publish all reviewed slots').props.onPress();await drainNativeTasks();await drainNativeTasks();ui.render();assert.equal(writes,1);assert.equal(reads,3);assert.match(ui.text(),/2 slots verified/);ui.appState('background');assert.ok(!ui.text().includes('Approved consultation'));ui.unmount();
});

test('native slot management uses real cancelled, available and held database statuses for post-batch changes',async()=>{
 const slotId=id(777),slot={id:slotId,serviceId:service,resourceKey:'room_1',status:'held',startsAt:'2026-12-27T03:30:00Z',endsAt:'2026-12-27T04:00:00Z'};
 let data={phase:'ready',businessId:business,businesses:[{id:business}],services:[{id:service}],slots:[slot],policies:[],truncated:false};
 const identity={userId:actor},session={snapshot:()=>identity,getSession:async()=>({...identity,accessToken:token}),subscribe:()=>()=>{}};
 const writes=[];const host=createProviderSchedule({session,apiBaseUrl:origin,testApiOrigin:origin,getView:()=>data,refresh:async()=>{},render:()=>{},now:()=>now,send:async c=>{writes.push(c);data={...data,slots:[{...slot,status:c.action==='blockSlot'?'cancelled':'held'}]};return{slotId,status:data.slots[0].status};}});
 assert.equal(host.prepare({action:'blockSlot',slotId}),true);await host.confirm();assert.equal(host.snapshot().phase,'success');
 assert.equal(host.prepare({action:'reopenSlot',slotId}),true);await host.confirm();assert.equal(host.snapshot().phase,'success');assert.equal(writes.length,2);host.dispose();
});

test('a capped summary cannot hide conflicts or prevent verifying new windows outside its first 200 rows',async()=>{
 const plan=plannerModule.prepareProviderBatch(view(),input,now);
 const many=Array.from({length:230},(_,i)=>({id:id(1000+i),serviceId:service,resourceKey:'other_'+i,startsAt:plan.slots[0].startsAt,endsAt:plan.slots[0].endsAt,status:'available'}));
 let data={...view(),slots:many},writes=0;
 const read=async()=>({...data,slots:data.slots.slice(0,200),truncated:true,slotsTruncated:true});
 const host=plannerModule.createProviderBatchPlanner({read,probe:async(_b,c)=>probe(data,c),send:async c=>{writes++;const r=receipt(c);data=committed(data,c,r);return r;},render(){},now:()=>now});
 await host.load(business);assert.equal(host.prepare(input),true);
 data.slots[229]={...data.slots[229],resourceKey:input.resourceKey};
 await host.confirm();assert.equal(host.snapshot().phase,'rejected');assert.equal(writes,0);
 data.slots[229]={...data.slots[229],resourceKey:'other_229'};
 await host.reconcile();assert.equal(host.prepare(input),true);await host.confirm();
 assert.equal(host.snapshot().phase,'success');assert.equal(host.snapshot().count,4);assert.equal(writes,1);assert.equal((await read()).slots.length,200);
 host.dispose();
});
const calendarDay='2026-12-25';
function calendarRows(day=calendarDay,n=101){return Array.from({length:n},(_,i)=>({id:id(2000+i),serviceId:service,title:'Approved consultation',resourceKey:'room_'+i,startsAt:day+'T03:30:00.000123Z',endsAt:day+'T04:00:00.000123Z',status:'available',canReopen:true}));}
function calendarPage(rows,rawQuery){
 const q=plannerModule.normalizeProviderCalendarQuery(rawQuery);
 const eligible=rows.filter(r=>plannerModule.indiaDate(Date.parse(r.startsAt))===q.localDate&&(!q.slotId||r.id===q.slotId));
 const idx=q.afterId?eligible.findIndex(r=>r.id===q.afterId)+1:0;
 const slots=eligible.slice(idx,idx+50),hasMore=eligible.length>idx+50;
 return{apiVersion:1,actorId:actor,businessId:business,localDate:q.localDate,slots,hasMore,nextCursor:hasMore?{afterStart:slots.at(-1).startsAt,afterId:slots.at(-1).id}:null};
}
test('keyset calendar reaches later pages, keeps precise cursors, verifies exact slot changes and never replays unknown writes',async()=>{
 const rows=calendarRows(),reads=[],writes=[];let lost=false;
 const read=async(b,q,a)=>{assert.equal(b,business);if(a)assert.equal(a,actor);reads.push(q);return calendarPage(rows,q);};
 const send=async(c,a)=>{assert.equal(a,actor);writes.push(c);const row=rows.find(r=>r.id===c.slotId);row.status=c.action==='blockSlot'?'cancelled':'available';if(lost)throw Object.assign(Error('lost reply'),{status:0});return{slotId:row.id,status:row.status};};
 const host=plannerModule.createProviderCalendarController({read,send,render(){},now:()=>now});
 await host.load(business,calendarDay);assert.equal(host.snapshot().page.slots.length,50);
 await host.next();assert.equal(reads.at(-1).afterStart,calendarDay+'T03:30:00.000123Z');assert.equal(host.snapshot().pageNumber,2);
 await host.next();assert.equal(host.snapshot().pageNumber,3);assert.equal(host.snapshot().page.slots[0].id,rows[100].id);assert.equal(host.snapshot().page.hasMore,false);
 assert.equal(host.prepare(rows[100].id),true);host.cancel();assert.equal(writes.length,0);
 host.prepare(rows[100].id);await host.confirm();assert.equal(writes.length,1);assert.equal(host.snapshot().phase,'success');assert.equal(host.snapshot().page.slots[0].status,'cancelled');assert.equal(reads.at(-1).slotId,rows[100].id);
 assert.equal(host.prepare(rows[100].id),true);lost=true;await host.confirm();assert.equal(host.snapshot().phase,'uncertain');await host.confirm();assert.equal(writes.length,2);await host.reconcile();assert.equal(host.snapshot().phase,'success');assert.match(host.snapshot().message,/original response was not confirmed/);
 await host.previous();assert.equal(host.snapshot().pageNumber,2);await host.previous();assert.equal(host.snapshot().pageNumber,1);
 host.prepare(rows[0].id);rows[0].status='booked';await host.confirm();assert.equal(host.snapshot().phase,'rejected');assert.equal(writes.length,2);await host.reconcile();assert.equal(host.prepare(rows[0].id),false);
 host.dispose();
});
test('calendar rejects mixed cursors, foreign scope and malformed or wrong exact slot responses',()=>{
 const rows=calendarRows(),query={localDate:calendarDay},page=calendarPage(rows,query);
 for(const q of [{localDate:'2026-02-30'},{...query,afterId:id(1)},{...query,...page.nextCursor,slotId:rows[0].id},{...query,afterStart:'2026-12-26T03:00:00Z',afterId:id(1)}])assert.throws(()=>plannerModule.normalizeProviderCalendarQuery(q));
 for(const raw of [{...page,businessId:foreign},{...page,actorId:foreign},{...page,nextCursor:{...page.nextCursor,afterId:id(1)}},{...page,slots:page.slots.slice(0,49)}])assert.throws(()=>plannerModule.projectProviderCalendar(raw,business,actor,query));
 assert.throws(()=>plannerModule.projectProviderCalendar(calendarPage(rows,{...query,slotId:rows[0].id}),business,actor,{...query,slotId:rows[1].id}));
});
test('actual native daily calendar pages beyond the summary and confirms an exact slot',async()=>{
 const day=plannerModule.indiaDate(Date.now()+86400000),rows=calendarRows(day,51),identity={userId:actor},session={snapshot:()=>identity,getSession:async()=>({...identity,accessToken:token}),subscribe:()=>()=>{}};
 const writes=[],ui=mountNativeComponent('NativeProviderCalendar.tsx','NativeProviderCalendar',{session,apiBaseUrl:origin,testApiOrigin:origin,businessId:business,externalBusy:false,onBusy:()=>{}},{
  '../../src/lib/services/provider-availability.js':plannerModule,
  '../../src/lib/services/appointment-lifecycle-client.js':{getProviderCalendar:async(b,q,o)=>{assert.equal(b,business);assert.equal(o.expectedUserId,actor);assert.equal(o.accessToken,token);return calendarPage(rows,q);},sendAppointmentCommand:async(c,o)=>{assert.equal(o.expectedUserId,actor);writes.push(c);const row=rows.find(r=>r.id===c.slotId);row.status='cancelled';return{slotId:row.id,status:row.status};}},
  '../../src/lib/supabase/test-endpoints.js':endpoints
 });
 await drainNativeTasks();ui.render();ui.input('Calendar date (YYYY-MM-DD)',day);ui.render();ui.button('Load calendar day').props.onPress();await drainNativeTasks();ui.render();
 assert.match(ui.text(),/Page 1 · 50 slots/);ui.button('Next calendar page').props.onPress();await drainNativeTasks();ui.render();assert.match(ui.text(),/Page 2 · 1 slots/);
 ui.button('Review closing room_50 at 09:00').props.onPress();ui.render();assert.equal(writes.length,0);ui.button('Apply slot change').props.onPress();await drainNativeTasks();ui.render();assert.equal(writes[0].slotId,rows[50].id);assert.match(ui.text(),/Slot change verified/);ui.appState('background');ui.render();assert.ok(!ui.text().includes('room_50'));ui.unmount();
});

test('actual browser calendar controls page, review and verify an exact later slot',async()=>{
 const original=globalThis.document,make=()=>({children:[],handlers:{},value:'',textContent:'',disabled:false,hidden:false,append(...x){this.children.push(...x);},replaceChildren(...x){this.children=x;},addEventListener(k,f){this.handlers[k]=f;},focus(){}});
 globalThis.document={createElement:make};
 try{
  const nodes=new Map(),node=k=>{if(!nodes.has(k))nodes.set(k,make());return nodes.get(k);};const form={...make(),querySelector:node},rows=calendarRows(calendarDay,51),writes=[];
  const binder=bindProviderCalendar(form,{now:()=>now,read:async(b,q)=>calendarPage(rows,q),send:async(c,o)=>{assert.equal(o.expectedUserId,actor);writes.push(c);rows.find(r=>r.id===c.slotId).status='cancelled';return{slotId:c.slotId,status:'cancelled'};}});
  binder.setScope(business);await drainNativeTasks();node('[name=localDate]').value=calendarDay;form.handlers.submit({preventDefault(){}});await drainNativeTasks();
  assert.match(node('[data-calendar-page]').textContent,/Page 1 · 50 slots/);node('[data-calendar-next]').handlers.click();await drainNativeTasks();assert.match(node('[data-calendar-page]').textContent,/Page 2 · 1 slot/);
  node('[data-calendar-list]').children[0].children[2].handlers.click();assert.equal(writes.length,0);assert.equal(node('[data-calendar-review]').hidden,false);node('[data-calendar-confirm]').handlers.click();await drainNativeTasks();assert.equal(writes[0].slotId,rows[50].id);assert.match(node('[data-calendar-status]').textContent,/Slot change verified/);binder.dispose();
 }finally{globalThis.document=original;}
});
