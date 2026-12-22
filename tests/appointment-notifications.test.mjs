import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {appointmentActorMatches} from '../src/lib/services/appointment-lifecycle.js';
import {projectAppointmentNotifications,normalizeAppointmentNotifications} from '../src/lib/services/appointment-notifications.js';
import {getAppointmentNotifications,sendAppointmentCommand} from '../src/lib/services/appointment-lifecycle-client.js';
import {createNativeAppointmentNotifications,notificationLabel} from '../mobile/src/appointment-notifications.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),other=id(2),notice=id(3),origin='https://test.example.invalid',origins={apiBaseUrl:origin,testApiOrigin:origin};
const row={id:notice,event_type:'slot_offered',created_at:'2026-12-22T10:00:00Z',read_at:null};
const readAt='2026-12-22T10:02:00Z';
const inbox=(read=false)=>({notifications:[{...row,read_at:read?readAt:null}],truncated:false});
function session(){let identity=actor;const listeners=new Set();return{snapshot:()=>identity?{userId:identity}:null,getSession:async()=>({userId:identity,accessToken:'synthetic-token'}),subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},change:id=>{identity=id;for(const fn of listeners)fn(identity?{userId:identity}:null);}};}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('server projection exposes only owner-scoped notification fields and no payload',()=>{
 const source={notifications:[{...row,recipient_profile_id:actor,payload:{private:'secret'},deduplication_key:'secret'}],truncated:false,bookings:[{private:true}]};
 assert.deepEqual(projectAppointmentNotifications(source,actor),inbox());
 for(const bad of [{...source,notifications:[{...source.notifications[0],recipient_profile_id:other}]},{...source,notifications:[row]}])assert.throws(()=>projectAppointmentNotifications(bad,actor));
 for(const bad of [{notifications:[row,row],truncated:false},{notifications:[{...row,created_at:'2026-02-30T10:00:00Z'}],truncated:false},{notifications:[{...row,read_at:'2026-12-21T10:00:00Z'}],truncated:false},{notifications:[{...row,event_type:'<script>'}],truncated:false},{notifications:Array(201).fill(row),truncated:false}])assert.throws(()=>normalizeAppointmentNotifications(bad));
 assert.equal(notificationLabel('unknown_event'),'Appointment update');assert.notEqual(notificationLabel('slot_offered','hi'),'Appointment slot offered');assert.equal(notificationLabel('slot_offered','ta'),'Appointment slot offered');
});
test('transport uses authenticated no-store inbox projection and expected actor on read and mark-read',async()=>{
 const options={baseUrl:origin,expectedUserId:actor,accessToken:'synthetic-token'};
 const result=await getAppointmentNotifications({...options,fetchImpl:async(url,init)=>{
  assert.equal(new URL(url).searchParams.get('view'),'notifications');assert.equal(init.method,'GET');assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.equal(init.headers['x-vetit-expected-user'],actor);
  return Response.json({apiVersion:1,state:'available',data:inbox()});
 }});assert.deepEqual(result,inbox());
 await sendAppointmentCommand({action:'readNotification',notificationId:notice},{...options,fetchImpl:async(url,init)=>{
  assert.equal(init.headers['x-vetit-expected-user'],actor);assert.equal(init.method,'POST');assert.deepEqual(JSON.parse(init.body),{action:'readNotification',notificationId:notice});
  return Response.json({apiVersion:1,state:'accepted',data:{status:'read'}});
 }});
 let calls=0;assert.throws(()=>getAppointmentNotifications({...options,expectedUserId:other+'x',fetchImpl:async()=>{calls++;}}));assert.equal(calls,0);
 const request=expected=>new Request(origin,{headers:expected?{'x-vetit-expected-user':expected}:{}});
 assert.equal(appointmentActorMatches(request(other),actor),false);assert.equal(appointmentActorMatches(request(actor),actor),true);assert.equal(appointmentActorMatches(request(null),actor),true);
 const route=readFileSync(new URL('../src/pages/api/appointments.ts',import.meta.url),'utf8');
 assert.equal(route.match(/appointmentActorMatches\(request,auth.user.id\)/g)?.length,2);assert.match(route,/projectAppointmentNotifications\(result.data,auth.user.id\)/);
});
function setup(options={}){
 const s=options.session??session(),states=[];
 const controller=createNativeAppointmentNotifications({...origins,session:s,render:v=>states.push(v),read:async()=>inbox(),send:async()=>({status:'read'}),...options});
 return {s,states,controller};
}
test('only a displayed unread notification can be marked; duplicate taps coalesce and readback confirms',async()=>{
 let writes=0,reads=0,finish;
 const f=setup({read:async options=>{assert.equal(options.expectedUserId,actor);return inbox(++reads>1);},send:async(command,options)=>{writes++;assert.equal(options.expectedUserId,actor);assert.deepEqual(command,{action:'readNotification',notificationId:notice});await new Promise(resolve=>{finish=resolve;});return{status:'read'};}});
 await f.controller.load();await f.controller.markRead(other);assert.equal(writes,0);
 const pending=f.controller.markRead(notice);await tick();await f.controller.markRead(notice);assert.equal(writes,1);finish();await pending;
 assert.equal(f.states.at(-1).notifications[0].read_at,readAt);await f.controller.markRead(notice);assert.equal(writes,1);f.controller.dispose();
});
test('stale or missing readback stays uncertain and does not replay a mark-read',async()=>{
 for(const readback of [inbox(),{notifications:[],truncated:false}]){
  let reads=0,writes=0;const f=setup({read:async()=>++reads===1?inbox():readback,send:async()=>{writes++;return{status:'read'};}});
  await f.controller.load();await f.controller.markRead(notice);assert.equal(f.states.at(-1).phase,'uncertain');await f.controller.markRead(notice);assert.equal(writes,1);await f.controller.load();assert.equal(f.states.at(-1).phase,'ready');f.controller.dispose();
 }
});
test('account switch and background clear suppress late inbox results',async()=>{
 for(const change of ['switch','background']){
  let finish;const f=setup({read:()=>new Promise(resolve=>{finish=resolve;})});
  const pending=f.controller.load();await tick();if(change==='switch')f.s.change(other);else f.controller.clear();
  finish(inbox());await pending;assert.deepEqual(f.states.at(-1),{phase:'signin',notifications:[],truncated:false});f.controller.dispose();
 }
});
test('deadline during authentication prevents late reads and writes; unauthorized entries remain private',async()=>{
 let finish,reads=0;const s=session();const f=setup({session:{...s,getSession:()=>new Promise(resolve=>{finish=resolve;})},timeoutMs:15,read:async()=>{reads++;return inbox();}});
 await f.controller.load();assert.equal(f.states.at(-1).phase,'error');finish({userId:actor,accessToken:'synthetic-token'});await tick();assert.equal(reads,0);f.controller.dispose();
 let calls=0,writes=0;const g=setup({session:{...s,getSession:async()=>{if(++calls===4)return new Promise(resolve=>{finish=resolve;});return{userId:actor,accessToken:'synthetic-token'};}},timeoutMs:15,send:async()=>{writes++;return{status:'read'};}});
 await g.controller.load();await g.controller.markRead(notice);assert.equal(g.states.at(-1).phase,'uncertain');finish({userId:actor,accessToken:'synthetic-token'});await tick();assert.equal(writes,0);g.controller.dispose();
});
