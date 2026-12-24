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
import {getProviderAvailability,sendAppointmentCommand} from '../src/lib/services/appointment-lifecycle-client.js';
import {bindProviderAvailabilityForm} from '../src/lib/services/provider-availability-browser.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import {createProviderSchedule} from '../mobile/src/provider-schedule.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),business=id(2),service=id(3),foreign=id(4),token='synthetic.header.signature',origin='https://isolated-test.example.invalid';
const now=Date.parse('2026-12-24T00:00:00Z'),allDays=[0,1,2,3,4,5,6];
const input={serviceListingId:service,firstDate:'2026-12-25',lastDate:'2026-12-27',weekdays:[5,0],startLocalTime:'09:00',endLocalTime:'10:00',resourceKey:'room_1'};
const view=()=>({apiVersion:1,actorId:actor,businessId:business,services:[{id:service,title:'Approved consultation',durationMinutes:30,canSchedule:true},{id:foreign,title:'Private draft',durationMinutes:45,canSchedule:false}],slots:[],truncated:false});
function receipt(command){const plan=lifecycle.previewAvailabilityBatch(command,0+Date.parse(command.localDates[0]+'T00:00:00+05:30')-86400000);return{status:'scheduled',serviceListingId:command.serviceListingId,resourceKey:command.resourceKey,timezone:'Asia/Kolkata',count:plan.count,slots:plan.slots.map((s,i)=>({...s,slotId:id(100+i),status:i===0?'held':'available'}))};}
function committed(data,command,returned=receipt(command)){return{...data,slots:[...data.slots,...returned.slots.map(s=>({id:s.slotId,serviceId:command.serviceListingId,resourceKey:command.resourceKey,startsAt:s.startsAt,endsAt:s.endsAt,status:s.status}))]};}
function setup(opts={}){let data=view(),writes=0,reads=0;const states=[];const host=plannerModule.createProviderBatchPlanner({now:()=>now,render:s=>states.push(s),read:async(b,a)=>{reads++;assert.equal(b,business);if(a)assert.equal(a,actor);return structuredClone(data);},send:async(c,a)=>{writes++;assert.equal(a,actor);const r=receipt(c);data=committed(data,c,r);return r;},...opts});return{host,states,counts:()=>({writes,reads}),get:()=>data,set:v=>{data=v;}};}
test('date range, selected weekdays and explicit IST work without a device timezone; only current eligible services can prepare',()=>{
 assert.deepEqual(plannerModule.availabilityDates(input.firstDate,input.lastDate,input.weekdays),['2026-12-25','2026-12-27']);
 const plan=plannerModule.prepareProviderBatch(view(),input,now);assert.equal(plan.count,4);assert.equal(plan.slots[0].startsAt,'2026-12-25T03:30:00.000Z');assert.match(plannerModule.summarizeProviderBatch(plan),/4 slots.*30 min.*IST/);
 for(const bad of [{...input,lastDate:'2027-01-09'},{...input,lastDate:'2026-02-30'},{...input,weekdays:[]},{...input,serviceListingId:foreign},{...input,endLocalTime:'09:45'}])assert.throws(()=>plannerModule.prepareProviderBatch(view(),bad,now));
 assert.throws(()=>plannerModule.prepareProviderBatch({...view(),truncated:true},input,now),/complete/);
 const existing={id:id(99),serviceId:id(9),startsAt:plan.slots[0].startsAt,endsAt:plan.slots[0].endsAt,resourceKey:'room_1',status:'booked'};
 assert.throws(()=>plannerModule.prepareProviderBatch({...view(),slots:[existing]},input,now),/already has a slot/);
 assert.doesNotThrow(()=>plannerModule.prepareProviderBatch({...view(),slots:[{...existing,resourceKey:'room_2'}]},input,now));
 assert.throws(()=>plannerModule.prepareProviderBatch({...view(),slots:Array.from({length:198},(_,i)=>({...existing,id:id(400+i),resourceKey:'room_2'}))},input,now),/200-slot/);
});
test('private projection rejects foreign account/scope, ambiguous IDs, malformed service and slot metadata and strips extra fields',()=>{
 const data=view();assert.deepEqual(plannerModule.projectProviderAvailability({...data,privateCredential:'must not project'},business,actor),data);
 for(const bad of [{...data,actorId:foreign},{...data,businessId:foreign},{...data,services:[data.services[0],data.services[0]]},{...data,services:[{...data.services[0],durationMinutes:null}]},{...data,truncated:'false'},{...data,slots:[{id:foreign,serviceId:service,resourceKey:'default',status:'available',startsAt:'2026-12-25T09:00',endsAt:'2026-12-25T10:00'}]}])assert.throws(()=>plannerModule.projectProviderAvailability(bad,business,actor));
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
 let reads=0,writes=0,finish;const other=setup({read:async()=>++reads===1?view():new Promise(r=>finish=r),send:async()=>{writes++;}});
 await other.host.load(business);other.host.prepare(input);const pending=other.host.confirm();await drainNativeTasks();other.host.clear();finish({...view(),actorId:foreign});await pending;assert.equal(writes,0);assert.equal(other.host.snapshot().phase,'idle');other.host.dispose();
});
function compile(path,deps){const output=ts.transpileModule(readFileSync(new URL('../'+path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const exports={};new Function('require','exports',output)(name=>{assert.ok(Object.hasOwn(deps,name),name);return deps[name];},exports);return exports;}
test('private availability API uses exact verified actor, business and query and native transport sends expected bearer',async()=>{
 let verified=actor,raw=view();const rpc=[];
 const route=compile('src/pages/api/appointments.ts',{'@supabase/supabase-js':{createClient:()=>({})},'../../lib/supabase/config':{getSupabasePublicConfig:()=>null},'../../lib/supabase/api-auth':{authenticateApiRequest:async()=>verified?{state:'authenticated',user:{id:verified},supabase:{}}:{state:'unauthenticated'}},'../../lib/api/request-security.js':security,'../../lib/api/json-body.js':jsonBody,'../../lib/services/appointment-lifecycle.js':lifecycle,'../../lib/services/provider-availability.js':plannerModule,'../../lib/services/appointment-notifications.js':notices,'../../lib/services/appointment-lifecycle-api':{appointmentRpcStatus:()=>403,callAppointmentLifecycle:async(_c,name,args)=>{rpc.push({name,args});return{data:raw};}}});
 const calls=[],fetchImpl=async(url,init)=>{calls.push(init);const request=new Request(url,init);return nativeTestApiRejection(request)??route.GET({request,cookies:{},url:new URL(url)});};
 const request=()=>getProviderAvailability(business,{baseUrl:origin,accessToken:token,expectedUserId:actor,fetchImpl});
 assert.deepEqual(await request(),raw);assert.deepEqual(rpc,[{name:'appointment_provider_availability',args:{p_business_id:business}}]);assert.equal(calls[0].credentials,'omit');assert.equal(calls[0].headers['x-vetit-expected-user'],actor);
 verified=foreign;await assert.rejects(request(),e=>e.status===401);assert.equal(rpc.length,1);verified=actor;
 const bad=new Request(origin+'/api/appointments?view=availability&businessId='+business+'&businessId='+foreign,{headers:{authorization:'Bearer '+token}});assert.equal((await route.GET({request:bad,url:new URL(bad.url),cookies:{}})).status,422);assert.equal(rpc.length,1);
 raw={...raw,businessId:foreign};await assert.rejects(request(),e=>e.status===503);verified=null;await assert.rejects(request(),e=>e.status===401);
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
  const binder=bindProviderAvailabilityForm(ui.form,{now:()=>now,read:async()=>data,send:async(c,o)=>{writes++;assert.equal(o.expectedUserId,actor);const r=receipt(c);data=committed(data,c,r);return r;},onVerified:()=>refreshes++});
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
  '../../src/lib/services/appointment-lifecycle-client.js':{getProviderAvailability:async(_id,options)=>{reads++;assert.equal(options.expectedUserId,actor);assert.equal(options.accessToken,token);return data;},sendAppointmentCommand:async(c,o)=>{writes++;assert.equal(o.expectedUserId,actor);const r=receipt(c);data=committed(data,c,r);return r;}},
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
