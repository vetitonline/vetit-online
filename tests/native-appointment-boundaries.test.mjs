import test from 'node:test';
import assert from 'node:assert/strict';
import { getAppointmentDashboard,getAppointmentPolicy,sendAppointmentCommand } from '../src/lib/services/appointment-lifecycle-client.js';
import { INITIAL_APPOINTMENT_POLICY } from '../src/lib/services/appointment-lifecycle.js';
import { createNativeAppointments } from '../mobile/src/appointments.js';
import { createProviderAppointmentActions } from '../mobile/src/provider-appointment-actions.js';

const id='10000000-0000-4000-8000-000000000001', business='10000000-0000-4000-8000-000000000002', other='10000000-0000-4000-8000-000000000003';
const origin='http://localhost:4321', origins={apiBaseUrl:origin,testApiOrigin:origin};
const auth={userId:id,accessToken:'synthetic-token'};
const makeSession=()=>({snapshot:()=>auth,getSession:async()=>auth,subscribe:()=>()=>{}});
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return{promise,resolve};};
const booking={id,service_listing_id:other,status:'requested',lifecycle_revision:1,requested_start:'2026-12-21T09:00:00Z',requested_end:'2026-12-21T10:00:00Z',price_minor:100,currency_code:'INR'};
const data=()=>({bookings:[booking],providerBusinesses:[{id:business,display_name:'Synthetic provider'}],services:[],slots:[],policies:[],truncated:false});

test('public policy reads omit cookies and redirects and project only documented public fields',async()=>{
 const policy=await getAppointmentPolicy(id,{baseUrl:origin,fetchImpl:async(url,init)=>{
  assert.equal(new URL(url).searchParams.get('serviceListingId'),id);
  assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');
  return Response.json({apiVersion:1,state:'available',data:{title:'Consultation',priceMinor:100,currencyCode:'INR',policy:INITIAL_APPOINTMENT_POLICY,internal:'not public'}});
 }});
 assert.deepEqual(Object.keys(policy).sort(),['currencyCode','policy','priceMinor','title']);
});
test('all lifecycle clients reject a redirected response before reading its body',async()=>{
 let reads=0;
 const fetchImpl=async()=>({ok:true,redirected:true,json:async()=>{reads++;return{};}});
 const options={baseUrl:origin,fetchImpl};
 for(const call of [()=>getAppointmentPolicy(id,options),()=>getAppointmentDashboard(options),()=>sendAppointmentCommand({action:'cancel',bookingId:id},options)]){
  await assert.rejects(call,e=>e.status===503&&/redirected/.test(e.message));
 }
 assert.equal(reads,0);
});
test('denied native scope aborts an earlier provider read and prevents stale data restoring the view',async()=>{
 for(const invalid of [other,'not-an-id']){
  const gate=deferred(),started=deferred(),states=[];let signal;
  const host=createNativeAppointments({...origins,session:makeSession(),render:s=>states.push(s),read:async options=>{
   if(!options.businessId)return data();
   signal=options.signal;started.resolve();return gate.promise;
  }});
  await host.load();const pending=host.load(business);await started.promise;await host.load(invalid);
  assert.equal(signal.aborted,true);assert.equal(states.at(-1).phase,'denied');
  gate.resolve(data());await pending;assert.equal(states.at(-1).phase,'denied');assert.deepEqual(states.at(-1).bookings,[]);
  host.dispose();
 }
});
test('native appointment view rejects impossible calendar dates instead of normalizing them',async()=>{
 const states=[];const host=createNativeAppointments({...origins,session:makeSession(),render:s=>states.push(s),read:async()=>({...data(),bookings:[{...booking,requested_start:'2026-02-30T09:00:00Z'}]})});
 await host.load();assert.equal(states.at(-1).phase,'error');assert.deepEqual(states.at(-1).bookings,[]);host.dispose();
});
test('provider confirmation rechecks scope and displayed revision after asynchronous authentication',async()=>{
 for(const change of ['scope','revision']){
  const verified=deferred(),session={...makeSession(),getSession:()=>verified.promise};
  let view={phase:'ready',businessId:business,businesses:[{id:business}],bookings:[{id,status:'requested',revision:1}]},writes=0;
  const host=createProviderAppointmentActions({...origins,session,getView:()=>view,render:()=>{},refresh:async()=>{},send:async()=>{writes++;return{bookingId:id,status:'confirmed'};}});
  assert.equal(host.prepare('confirm',id),true);const pending=host.confirm();
  view=change==='scope'?{...view,businessId:null}:{...view,bookings:[{id,status:'requested',revision:2}]};
  verified.resolve(auth);await pending;assert.equal(writes,0);assert.equal(host.snapshot().phase,'conflict');host.dispose();
 }
});
