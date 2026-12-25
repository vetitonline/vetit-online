import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {allowTestDispatchAddress,canRevealDispatchAddress,normalizeDispatchAddress,dispatchAddressResponse,requestDispatchAddress,createDispatchAddressReveal,dispatchAddressLines} from '../src/lib/seller/dispatch-address.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id='10000000-0000-4000-8000-000000000001',actor='10000000-0000-4000-8000-000000000002',other='10000000-0000-4000-8000-000000000003',origin='https://isolated-test.example.invalid';
const address={recipientName:'Synthetic Recipient',addressLine1:'Synthetic Street',addressLine2:null,locality:null,city:'Pune',stateRegion:'Maharashtra',postalCode:'411001',countryCode:'IN'};
const raw={state:'available',fulfilmentId:id,address:{...address,phone:'PRIVATE_PHONE',latitude:12.3},buyerId:'PRIVATE_BUYER',paymentRef:'PRIVATE_REF'};
const value={fulfilmentId:id,address};
const req=(query='fulfilmentId='+id,expected=actor)=>new Request(origin+'/api/seller/dispatch-address?'+query,{headers:expected===null?{}:{'x-vetit-expected-user':expected}});
const auth={state:'authenticated',user:{id:actor}};
test('dispatch is Test-only and only shows for allocated pending or packed shipments',()=>{
 assert.equal(allowTestDispatchAddress(TEST_SUPABASE_ORIGIN,'true'),true);
 for(const [url,flag] of [[TEST_SUPABASE_ORIGIN,'false'],['https://production.invalid','true'],[undefined,'true']])assert.equal(allowTestDispatchAddress(url,flag),false);
 for(const status of ['pending','packed','shipped','delivered','cancelled'])assert.equal(canRevealDispatchAddress({status,packing_list:{state:'available'}}),['pending','packed'].includes(status));
 assert.equal(canRevealDispatchAddress({status:'packed',packing_list:{state:'unallocated'}}),false);
});
test('API denies disabled capability, invalid scope and missing expected identity before RPC',async()=>{
 let calls=0;const invoke=async()=>{calls++;return{data:raw,error:null};};
 for(const [request,identity,enabled,status] of [[req(),auth,false,503],[req(),{state:'unauthenticated'},true,401],[req(),{state:'unavailable'},true,503],
 [req(undefined,other),auth,true,401],[req(undefined,null),auth,true,401],[req('fulfilmentId=bad'),auth,true,400],[req('fulfilmentId='+id+'&more=x'),auth,true,400]]){
  const response=await dispatchAddressResponse(request,identity,enabled,invoke);assert.equal(response.status,status);assert.equal(response.headers.get('cache-control'),'private, no-store');
 }
 assert.equal(calls,0);
 const result=await dispatchAddressResponse(req(),auth,true,async args=>{assert.deepEqual(args,{p_fulfilment_id:id});return{data:raw,error:null};});
 assert.equal(result.status,200);assert.deepEqual(await result.json(),{apiVersion:1,state:'available',...value});
 const no=await dispatchAddressResponse(req(),auth,true,async()=>({data:{state:'not_found'},error:null}));assert.equal(no.status,404);
 const wrong=await dispatchAddressResponse(req(),auth,true,async()=>({data:{...raw,fulfilmentId:other},error:null}));assert.equal(wrong.status,503);
});
test('projection and client reject invalid addresses, mismatched shipment or unsafe origin',async()=>{
 assert.deepEqual(normalizeDispatchAddress(raw,id),value);
 for(const change of [{postalCode:'12345'},{countryCode:'GB'},{recipientName:3},{addressLine1:'bad\nline'},{addressLine2:[]}]){
  assert.throws(()=>normalizeDispatchAddress({...raw,address:{...raw.address,...change}},id));
 }
 assert.throws(()=>normalizeDispatchAddress(raw,other));
 const opts={baseUrl:origin,fulfilmentId:id,expectedUserId:actor,accessToken:'synthetic',fetchImpl:async(url,init)=>{
  assert.equal(url,origin+'/api/seller/dispatch-address?fulfilmentId='+id);assert.equal(init.cache,'no-store');assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.headers['x-vetit-expected-user'],actor);
  return Response.json({apiVersion:1,...raw});
 }};
 assert.deepEqual(await requestDispatchAddress(opts),value);await assert.rejects(requestDispatchAddress({...opts,baseUrl:'https://vetit.online'}));
 assert.deepEqual(dispatchAddressLines(address),['Synthetic Recipient','Synthetic Street','Pune, Maharashtra, 411001','India']);
});
test('reveal is explicit and clearing suppresses a response that ignores abort; expiry hides data',async()=>{
 let release,calls=0;const states=[];
 const controller=createDispatchAddressReveal({load:()=>{calls++;return new Promise(resolve=>{release=resolve;});},render:s=>states.push(s),visibleMs:10});
 assert.equal(calls,0);const pending=controller.show();controller.clear();release(value);await pending;assert.equal(states.at(-1).phase,'hidden');
 const next=controller.show();release(value);await next;assert.equal(states.at(-1).phase,'ready');
 await new Promise(r=>setTimeout(r,30));assert.equal(states.at(-1).phase,'hidden');controller.dispose();
});
test('native actual component only requests on reveal, clears on background and sign-out',async()=>{
 let calls=0,owner=actor;const subs=new Set();
 const session={snapshot:()=>owner?{userId:owner}:null,subscribe:fn=>{subs.add(fn);return()=>subs.delete(fn);},getSession:async()=>({userId:owner,accessToken:'synthetic'})};
 const mod=await import('../src/lib/seller/dispatch-address.js');
 const ui=mountNativeComponent('NativeDispatchAddress.tsx','NativeDispatchAddress',{session,fulfilmentId:id,apiBaseUrl:origin,testApiOrigin:origin},{
  '../../src/lib/seller/dispatch-address.js':{...mod,requestDispatchAddress:async opts=>{calls++;assert.equal(opts.expectedUserId,actor);assert.equal(opts.fulfilmentId,id);return value;}}
 });
 assert.equal(calls,0);ui.button('View delivery address').props.onPress();await drainNativeTasks();ui.render();
 assert.match(ui.text(),/Synthetic Recipient/);assert.equal(calls,1);ui.appState('background');assert.doesNotMatch(ui.text(),/Synthetic Recipient/);
 ui.button('View delivery address').props.onPress();await drainNativeTasks();ui.render();assert.match(ui.text(),/Synthetic Recipient/);
 owner=null;for(const fn of subs)fn(null);ui.render();assert.doesNotMatch(ui.text(),/Synthetic Recipient/);ui.unmount();
});
test('web reveal is not rendered in bulk and uses textContent; SQL uses narrow role and one parcel',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const page=read('src/pages/seller/index.astro'),web=read('src/components/seller/DispatchAddress.astro'),sql=read('supabase/test-project/seller-dispatch-address.proposal.sql');
 assert.match(page,/dispatchAddress && dashboard\?\.user && canRevealDispatchAddress\(row\)/);assert.match(web,/p.textContent=line/);assert.match(web,/visibilitychange/);
 assert.match(sql,/nologin noinherit nobypassrls/);assert.match(sql,/set row_security=on/);assert.match(sql,/where f.id=p_fulfilment_id/);assert.match(sql,/left join public.order_items/);
 assert.doesNotMatch(sql,/['"]phone['"]|['"]latitude['"]|['"]longitude['"]/);
});
