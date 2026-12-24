import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as providerAvailability from '../src/lib/services/provider-availability.js';
import * as lifecycle from '../src/lib/services/appointment-lifecycle.js';
import {sendAppointmentCommand} from '../src/lib/services/appointment-lifecycle-client.js';
import * as security from '../src/lib/api/request-security.js';
import * as jsonBody from '../src/lib/api/json-body.js';
import * as notices from '../src/lib/services/appointment-notifications.js';
import * as slots from '../src/lib/services/appointment-slots.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),service=id(1),actor=id(2),other=id(3),token='synthetic.header.signature',origin='https://test.example.invalid';
const now=Date.parse('2026-12-24T00:00:00Z');
const batch={action:'scheduleBatch',serviceListingId:service,localDates:['2026-12-26','2026-12-25'],startLocalTime:'09:00',endLocalTime:'11:00',resourceKey:'room_1',expectedDurationMinutes:30};
const plan=lifecycle.previewAvailabilityBatch(batch,now);
const receipt={status:'scheduled',serviceListingId:service,resourceKey:'room_1',timezone:'Asia/Kolkata',count:8,slots:plan.slots.map((s,i)=>({...s,slotId:id(10+i),status:i===0?'held':'available'}))};
function compile(path,deps){const output=ts.transpileModule(readFileSync(new URL('../'+path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const exports={};new Function('require','exports',output)(name=>{assert.ok(name in deps,name);return deps[name];},exports);return exports;}
test('India-local plan expands whole services, sorts dates and confirms the exact persisted slot receipt',()=>{
 assert.equal(plan.timezone,'Asia/Kolkata');assert.equal(plan.count,8);assert.deepEqual(plan.command.localDates,['2026-12-25','2026-12-26']);
 assert.equal(plan.slots[0].startsAt,'2026-12-25T03:30:00.000Z');assert.equal(plan.slots[3].endsAt,'2026-12-25T05:30:00.000Z');
 assert.equal(plan.slots[4].startsAt,'2026-12-26T03:30:00.000Z');assert.deepEqual(lifecycle.normalizeAppointmentCommand(batch),plan.command);
 assert.deepEqual(lifecycle.projectAvailabilityBatchReceipt(receipt,batch),receipt);
 for(const forged of [{...receipt,count:7},{...receipt,timezone:'UTC'},{...receipt,serviceListingId:other},{...receipt,slots:receipt.slots.map(s=>({...s,slotId:id(15)}))},{...receipt,slots:receipt.slots.map(s=>({...s,status:'booked'}))},{...receipt,slots:receipt.slots.map(s=>({...s,endsAt:'2026-12-25T09:00:00Z'}))}])assert.throws(()=>lifecycle.projectAvailabilityBatchReceipt(forged,batch),e=>e.status===503);
});
test('rejects impossible or duplicate dates, stale-shaped commands, overnight/partial windows and unbounded batches',()=>{
 for(const patch of [{localDates:[]},{localDates:['2026-02-30']},{localDates:['2026-12-25','2026-12-25']},{localDates:['2026-12-25','2027-01-08']},{localDates:['2026-12-23']},{localDates:['2027-01-25']},{startLocalTime:'9:00'},{endLocalTime:'09:15'},{startLocalTime:'22:00',endLocalTime:'01:00'},{expectedDurationMinutes:0},{expectedDurationMinutes:30.5},{resourceKey:'bad key'},{credentialStatus:'verified'},{localDates:Array.from({length:14},(_,i)=>String(new Date(Date.UTC(2026,11,25+i)).toISOString().slice(0,10))),startLocalTime:'00:00',endLocalTime:'08:00'}])assert.throws(()=>lifecycle.previewAvailabilityBatch({...batch,...patch},now),JSON.stringify(patch));
});
test('actual appointment endpoint requires the current verified actor for batches and projects the receipt',async()=>{
 const calls=[];let result=receipt;
 const route=compile('src/pages/api/appointments.ts',{
 '@supabase/supabase-js':{createClient:()=>({})},'../../lib/supabase/config':{getSupabasePublicConfig:()=>null},
 '../../lib/supabase/api-auth':{authenticateApiRequest:async()=>({state:'authenticated',user:{id:actor},supabase:{}})},
 '../../lib/api/request-security.js':security,'../../lib/api/json-body.js':jsonBody,'../../lib/services/appointment-lifecycle.js':lifecycle,
 '../../lib/services/appointment-notifications.js':notices,'../../lib/services/provider-availability.js':providerAvailability,'../../lib/services/appointment-lifecycle-api':{appointmentRpcStatus:()=>422,callAppointmentLifecycle:async(_client,name,args)=>{calls.push({name,args});return{data:result,error:null};}}
 });
 const post=(body,headers={})=>route.POST({request:new Request(origin+'/api/appointments',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json',...headers},body:JSON.stringify(body)}),cookies:{}});
 assert.equal((await post(batch)).status,401);assert.equal((await post(batch,{'x-vetit-expected-user':other})).status,401);
 assert.equal((await post(batch,{'x-vetit-expected-user':actor,'sec-fetch-site':'cross-site'})).status,403);
 assert.equal((await post({...batch,credentialStatus:'verified'},{'x-vetit-expected-user':actor})).status,422);assert.equal(calls.length,0);
 const r=await post(batch,{'x-vetit-expected-user':actor});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.deepEqual((await r.json()).data,receipt);
 assert.deepEqual(calls[0],{name:'appointment_lifecycle_command',args:{p_command:plan.command}});
 result={...receipt,count:7};assert.equal((await post(batch,{'x-vetit-expected-user':actor})).status,503);
});
test('actual transport requires expected account and verifies no missing or foreign receipt',async()=>{
 const calls=[],options={baseUrl:origin,accessToken:token,expectedUserId:actor,fetchImpl:async(url,init)=>{calls.push({url,init});return Response.json({apiVersion:1,state:'accepted',data:receipt});}};
 const result=await sendAppointmentCommand(batch,options);assert.deepEqual(result,receipt);
 assert.equal(calls[0].init.headers['x-vetit-expected-user'],actor);assert.equal(calls[0].init.credentials,'omit');assert.deepEqual(JSON.parse(calls[0].init.body),plan.command);
 assert.throws(()=>sendAppointmentCommand(batch,{...options,expectedUserId:undefined}));assert.equal(calls.length,1);
 await assert.rejects(sendAppointmentCommand(batch,{...options,fetchImpl:async()=>Response.json({apiVersion:1,state:'accepted',data:{...receipt,serviceListingId:other}})}));
});
test('the public slot handler never caches expiring availability after suspension or booking',async()=>{
 const queries=[];const q={};for(const method of ['select','eq','gt','gte','lt','order'])q[method]=(...args)=>{queries.push([method,...args]);return q;};q.limit=async()=>({data:[],error:null});
 const route=compile('src/pages/api/services/slots.ts',{'@supabase/supabase-js':{createClient:()=>({from:()=>q})},'../../../lib/services/appointment-slots.js':slots,'../../../lib/supabase/config':{getSupabasePublicConfig:()=>({url:'https://synthetic.example.invalid',publishableKey:'synthetic'})}});
 const res=await route.GET({url:new URL(origin+'/api/services/slots?serviceListingId='+service)});assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');assert.ok(queries.some(q=>q[0]==='eq'&&q[1]==='status'&&q[2]==='available'));
});
