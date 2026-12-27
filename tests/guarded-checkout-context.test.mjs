import test from 'node:test';import assert from 'node:assert/strict';
import {createGuardedCheckoutContext} from '../src/lib/commerce/guarded-checkout-context.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),attempt=id(2),address=id(3),listing=id(4),variant=id(5),revision='2026-12-27T10:00:00Z',origin='http://127.0.0.1:4321';
const config={enabled:'true',supabaseUrl:TEST_SUPABASE_ORIGIN,baseUrl:origin,testApiOrigin:origin};
const input={expectedUserId:owner,holdAttempt:attempt,selection:{id:address,revision},cartRevision:'basket-v1',lines:[{listingId:listing,variantId:variant,quantity:2}]};
function fixture({token,configPatch={},holdPatch={},addressPatch={},getIdentity,intercept,timeoutMs}={}){
 const calls=[],states=[],expiry=new Date(Date.now()+120000).toISOString();
 const hold={state:'held',attemptId:attempt,expiresAt:expiry,subtotalMinor:1000,lines:[{listingId:listing,variantId:variant,quantity:2,unitAmountMinor:500}],...holdPatch};
 const row={id:address,recipient_name:'Synthetic Recipient',address_line1:'Synthetic Street',city:'Chennai',state_region:'Tamil Nadu',postal_code:'600001',country_code:'IN',is_default:true,updated_at:revision,...addressPatch};
 const fetchImpl=async(url,init)=>{
  const request=new Request(url,init),path=new URL(request.url).pathname;calls.push({path,method:request.method,headers:request.headers,credentials:request.credentials});
  assert.equal(request.headers.get('x-vetit-expected-user'),owner);assert.equal(request.headers.get('authorization'),token?'Bearer '+token:null);assert.equal(request.credentials,token?'omit':'same-origin');
  if(intercept){const result=await intercept(path,request);if(result)return result;}
  if(path==='/api/checkout/hold'){assert.deepEqual(await request.json(),{action:'status',attemptId:attempt,expectedActorId:owner,lines:[]});return Response.json({apiVersion:1,ownerId:owner,hold});}
  assert.equal(path,'/api/buyer/addresses');assert.equal(request.method,'GET');return Response.json({state:'available',addresses:[row]});
 };
 const controller=createGuardedCheckoutContext({config:{...config,...configPatch},getIdentity:getIdentity??(async()=>({userId:owner,accessToken:token})),render:s=>states.push(s),fetchImpl,...(timeoutMs?{timeoutMs}:{})});
 return {controller,calls,states,last:()=>states.at(-1),expiry};
}
test('web cookie and native bearer verify exact owned hold and destination via read-only requests',async()=>{
 for(const token of [undefined,'synthetic.token']){
  const f=fixture({token});f.controller.setInput(input);assert.equal(f.calls.length,0);
  await Promise.all([f.controller.verify(),f.controller.verify()]);
  assert.deepEqual(f.calls.map(c=>[c.path,c.method]),[['/api/checkout/hold','POST'],['/api/buyer/addresses','GET']]);
  assert.deepEqual(f.last(),{phase:'verified',context:{enabled:true,expectedUserId:owner,holdAttempt:attempt,selection:input.selection,cartRevision:'basket-v1',baseUrl:origin,testApiOrigin:origin,holdExpiresAtMs:Date.parse(f.expiry)}});
  assert.doesNotMatch(JSON.stringify(f.last()),/Synthetic|600001|synthetic.token/);f.controller.dispose();
 }
});
test('disabled or wrong environment, absent variant and malformed selection fail before network',async()=>{
 for(const configPatch of [{enabled:'false'},{supabaseUrl:'https://wrong.supabase.co'},{baseUrl:'https://vetit.online'},{testApiOrigin:'https://other.example'}]){
  const f=fixture({configPatch});f.controller.setInput(input);await f.controller.verify();assert.equal(f.last().context,null);assert.equal(f.calls.length,0);
 }
 for(const bad of [{...input,lines:[{listingId:listing,quantity:2}]},{...input,selection:{...input.selection,revision:'invalid'}},{...input,cartRevision:''}]){
  const f=fixture();f.controller.setInput(bad);await f.controller.verify();assert.equal(f.last().context,null);assert.equal(f.calls.length,0);
 }
});
test('expired, released, foreign, partial or different cart hold never unlocks review',async()=>{
 for(const holdPatch of [{expiresAt:new Date(Date.now()-1).toISOString()},{state:'released'},{attemptId:id(9)},{lines:[{listingId:listing,variantId:variant,quantity:1,unitAmountMinor:500}],subtotalMinor:500}]){
  const f=fixture({holdPatch});f.controller.setInput(input);await f.controller.verify();assert.equal(f.last().context,null);assert.equal(f.calls.length,1);
 }
 const f=fixture();f.controller.setInput({...input,lines:[{listingId:listing,variantId:variant,quantity:1}]});await f.controller.verify();assert.equal(f.last().phase,'changed');assert.equal(f.calls.length,1);
 const foreign=fixture({intercept:async(path)=>path==='/api/checkout/hold'?Response.json({apiVersion:1,ownerId:id(9),hold:{state:'none'}}):null});foreign.controller.setInput(input);await foreign.controller.verify();assert.equal(foreign.last().context,null);assert.equal(foreign.calls.length,1);
});
test('address edit, incomplete destination or account switch clears admission',async()=>{
 for(const addressPatch of [{updated_at:'2026-12-27T10:05:00Z'},{country_code:'GB'},{state_region:null}]){
  const f=fixture({addressPatch});f.controller.setInput(input);await f.controller.verify();assert.equal(f.last().phase,'changed');assert.equal(f.last().context,null);
 }
 let checks=0;const f=fixture({getIdentity:async()=>({userId:++checks<3?owner:id(9)})});f.controller.setInput(input);await f.controller.verify();assert.equal(f.last().phase,'signin');assert.equal(f.last().context,null);
});
test('new basket or lifecycle clear suppresses in-flight verification and no retry is automatic',async()=>{
 let release,entered;const gate=new Promise(r=>{entered=r;});
 const f=fixture({intercept:async(path)=>{if(path==='/api/buyer/addresses'){entered();await new Promise(r=>{release=r;});}return null;}});
 f.controller.setInput(input);const run=f.controller.verify();await gate;f.controller.setInput({...input,cartRevision:'basket-v2'});release();await run;assert.equal(f.last().phase,'idle');assert.equal(f.last().context,null);assert.equal(f.calls.length,2);f.controller.clear();f.controller.dispose();
 const timeout=fixture({timeoutMs:5,intercept:()=>new Promise(()=>{})});timeout.controller.setInput(input);await timeout.controller.verify();assert.equal(timeout.last().phase,'unavailable');assert.equal(timeout.calls.length,1);
});

import {mountGuardedCheckoutAdmission} from '../src/lib/commerce/guarded-checkout-admission-browser.js';
import {guardedCheckoutAdmissionModel} from '../src/lib/commerce/guarded-checkout-context.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const events=()=>{const listeners=new Map();return {addEventListener(n,cb){if(!listeners.has(n))listeners.set(n,new Set());listeners.get(n).add(cb);},removeEventListener(n,cb){listeners.get(n)?.delete(cb);},emit(n,e={}){for(const cb of listeners.get(n)??[])cb(e);},count:()=>[...listeners.values()].reduce((n,set)=>n+set.size,0)};};
const element=()=>({...events(),children:[],append(...v){this.children.push(...v);},replaceChildren(...v){this.children=v;},setAttribute(){},hidden:false,disabled:false});
function sessionFixture(){let userId=owner;const subscribers=new Set();return {snapshot:()=>({userId}),getSession:async()=>({userId}),subscribe(cb){subscribers.add(cb);return()=>subscribers.delete(cb);},change(id){userId=id;for(const cb of subscribers)cb({userId});}};}
function wiredAdmission(options){
 const f=fixture();return createGuardedCheckoutContext({...options,fetchImpl:async(url,init)=>{
  const path=new URL(url).pathname;
  if(path==='/api/checkout/hold')return Response.json({apiVersion:1,ownerId:owner,hold:{state:'held',attemptId:attempt,expiresAt:f.expiry,subtotalMinor:1000,lines:[{listingId:listing,variantId:variant,quantity:2,unitAmountMinor:500}]}});
  assert.equal(path,'/api/buyer/addresses');return Response.json({state:'available',addresses:[{id:address,recipient_name:'Synthetic Recipient',address_line1:'Synthetic Street',city:'Chennai',state_region:'Tamil Nadu',postal_code:'600001',country_code:'IN',is_default:true,updated_at:revision}]});
 }});
}
test('browser admission forwards only a verified context to the payable screen and clears it on cart or account changes',async()=>{
 const root=element(),document={...events(),hidden:false,createElement:element},window=events(),session=sessionFixture();let passed=null;
 const host=mountGuardedCheckoutAdmission({root,document,window,config,getIdentity:session.getSession,subscribeIdentity:session.subscribe,createAdmission:wiredAdmission,mountFlow:()=>({setContext:c=>{passed=c;},clear(){passed=null;},dispose(){passed=null;}})});
 try{host.setInput(input);assert.equal(passed,null);const button=root.children[0].children[1];button.emit('click');await drainNativeTasks();await new Promise(r=>setTimeout(r,0));assert.equal(passed?.holdAttempt,attempt);
 window.emit('storage',{key:'vetit-cart-v1'});assert.equal(passed,null);assert.equal(root.hidden,true);
 host.setInput(input);button.emit('click');await new Promise(r=>setTimeout(r,0));assert.ok(passed);session.change(id(9));assert.equal(passed,null);
 }finally{host.dispose();assert.equal(window.count()+document.count(),0);}
});
test('native admission passes verified context to shared iOS/Android checkout and clears on background and basket changes',async()=>{
 const session=sessionFixture(),props={input,config,session},ui=mountNativeComponent('NativeGuardedCheckoutAdmission.tsx','NativeGuardedCheckoutAdmission',props,{'../../src/lib/commerce/guarded-checkout-context.js':{createGuardedCheckoutContext:wiredAdmission,guardedCheckoutAdmissionModel},'./NativeGuardedCheckoutFlow':{NativeGuardedCheckoutFlow:'NativeGuardedCheckoutFlow'}});
 const passed=()=>ui.nodes().find(n=>n.type==='NativeGuardedCheckoutFlow')?.props.context;
 try{assert.equal(passed(),null);ui.button('Verify checkout details').props.onPress();await new Promise(r=>setTimeout(r,0));ui.render();assert.equal(passed()?.holdAttempt,attempt);
 props.input={...input,cartRevision:'basket-v2'};ui.render();assert.equal(passed(),null);ui.button('Verify checkout details').props.onPress();await new Promise(r=>setTimeout(r,0));ui.render();assert.ok(passed());ui.appState('background');assert.equal(passed(),undefined);ui.appState('active');assert.equal(passed(),null);
 }finally{ui.unmount();}
});
