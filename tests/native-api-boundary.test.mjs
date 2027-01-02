import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import {serviceLocationPostStatus} from '../src/lib/api/public-service-request.js';
import {readJsonBody} from '../src/lib/api/json-body.js';
import * as search from '../src/lib/services/service-search.js';
import {requestServices} from '../src/lib/services/service-client.js';
import {createServiceDiscovery} from '../mobile/src/service-discovery.js';
import * as providerAvailability from '../src/lib/services/provider-availability.js';
import * as lifecycle from '../src/lib/services/appointment-lifecycle.js';
import * as notices from '../src/lib/services/appointment-notifications.js';
import {getAppointmentPolicy,getAppointmentDashboard,getAppointmentNotifications} from '../src/lib/services/appointment-lifecycle-client.js';
const origin='https://isolated-test.example.invalid',id='10000000-0000-4000-8000-000000000001',token='synthetic.header.signature';
const req=(path,method='GET',headers={},body)=>new Request(origin+path,{method,headers,...(body===undefined?{}:{body})});
const check=(path,method='GET',headers={})=>nativeTestApiRejection(req(path,method,headers));
const bearer={authorization:'Bearer '+token};
const status=(path,method,headers)=>check(path,method,headers)?.status;
function compile(path,deps){
 const output=ts.transpileModule(readFileSync(new URL('../'+path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};new Function('require','exports',output)(name=>{assert.ok(Object.hasOwn(deps,name),'Unexpected dependency: '+name);return deps[name];},exports);return exports;
}

test('native Test API accepts exactly the implemented signed client methods, never cookies alone',()=>{
 const routes=[
  ['GET','/api/moderation-session'],['GET','/api/moderation'],['POST','/api/moderation'],
  ['GET','/api/buyer/orders'],['GET','/api/account/deletion-request'],['POST','/api/account/deletion-request'],['GET','/api/account/support'],['POST','/api/account/support'],['GET','/api/buyer/order-cancellation?orderId='+id],['POST','/api/buyer/order-cancellation'],['GET','/api/buyer/addresses'],['POST','/api/buyer/addresses'],['PATCH','/api/buyer/addresses'],
  ['GET','/api/buyer/cart?view=saved'],['POST','/api/buyer/cart?view=saved'],
  ['GET','/api/appointments'],['GET','/api/appointments?view=notifications'],['GET','/api/appointments?view=availability&businessId='+id],['GET','/api/appointments?businessId='+id],
  ['POST','/api/appointments'],['POST','/api/buyer/appointments'],['POST','/api/checkout/quote'],['POST','/api/checkout/hold'],
  ['GET','/api/seller/catalogue'],['POST','/api/seller/catalogue'],['GET','/api/seller/onboarding'],['POST','/api/seller/onboarding'],['PATCH','/api/seller/onboarding'],['GET','/api/seller/provider-setup'],['POST','/api/seller/provider-setup'],['GET','/api/seller/provider-activation'],['GET','/api/seller/provider-activation?view=queue'],['GET','/api/seller/provider-activation?view=case&request='+id],['POST','/api/seller/provider-activation'],['GET','/api/seller/provider-services'],['POST','/api/seller/provider-services'],['PATCH','/api/seller/provider-services'],['GET','/api/seller/operations'],['GET','/api/seller/dispatch-address?fulfilmentId='+id],
  ['POST','/api/seller/fulfilments'],['POST','/api/seller/inventory'],['POST','/api/catalog/assistant'],
 ];
 for(const [method,path] of routes){
  assert.equal(check(path,method,bearer),undefined,path);
  for(const headers of [{},{cookie:'synthetic=1'},{authorization:'Bearer invalid',cookie:'synthetic=1'}]){
   const r=check(path,method,headers);assert.equal(r?.status,401,path);assert.equal(r.headers.get('cache-control'),'private, no-store');
  }
 }
 for(const [method,path] of [
  ['GET','/admin'],['POST','/api/auth/otp'],['GET','/login'],['GET','/api/admin/review-queue'],
  ['GET','/api/seller/inventory'],['PATCH','/api/seller/inventory'],['POST','/api/seller/product'],['POST','/api/seller/business'],['DELETE','/api/seller/onboarding'],['PATCH','/api/seller/provider-setup'],['DELETE','/api/seller/provider-setup'],['PATCH','/api/seller/provider-activation'],['DELETE','/api/seller/provider-activation'],['DELETE','/api/seller/provider-services'],
  ['DELETE','/api/buyer/addresses'],['DELETE','/api/buyer/cart?view=saved'],['POST','/api/buyer/cart'],
  ['GET','/api/buyer/cart?view=legacy'],['GET','/api/buyer/cart?view=saved&view=legacy'],
  ['POST','/api/buyer/orders'],['GET','/api/catalog/assistant'],['POST','/api/catalog'],
  ['POST','/api/seller/dispatch-address?fulfilmentId='+id],['GET','/api/seller/operations/extra'],['GET','/api/seller%2foperations'],['OPTIONS','/api/services']
 ])assert.equal(status(path,method,bearer),404,path);
});

test('onboarding contact correction is exact, signed-only and rejects query-supplied scope',()=>{
 for(const query of ['?businessId='+id,'?actor='+id,'?verificationState=verified'])assert.equal(status('/api/seller/onboarding'+query,'PATCH',bearer),400);
 assert.equal(status('/api/seller/onboarding','PATCH',{cookie:'synthetic=1'}),401);
 assert.equal(status('/api/seller/onboarding/extra','PATCH',bearer),404);
});

test('inventory mutation is signed-only, exact path and rejects query-supplied scope',()=>{
 assert.equal(status('/api/seller/inventory?businessId='+id,'POST',bearer),400);
 assert.equal(status('/api/seller/inventory','POST',{}),401);
 assert.equal(status('/api/seller/inventory/extra','POST',bearer),404);
});

test('only a single valid service ID makes appointment policy public; dashboard and notifications remain private',()=>{
 for(const path of ['/api/catalog','/api/catalog/window','/api/services?city=Pune','/api/services/slots?serviceListingId='+id,'/api/appointments?serviceListingId='+id])assert.equal(check(path),undefined);
 for(const q of ['serviceListingId=bad','serviceListingId=','serviceListingId='+id+'&serviceListingId='+id,'serviceListingId='+id+'&view=notifications','serviceListingId='+id+'&businessId='+id])
  assert.equal(status('/api/appointments?'+q,'GET'),400);
 assert.equal(status('/api/appointments','GET'),401);
 assert.equal(status('/api/appointments?view=notifications','GET'),401);
 assert.equal(status('/api/appointments?serviceListingId='+id,'POST'),401);
});

test('public nearby search passes only same-origin or native JSON POST, not coordinate URLs or cross-site input',()=>{
 const json={'content-type':'application/json'};
 for(const h of [json,{...json,origin},{...json,'sec-fetch-site':'same-origin'}])assert.equal(check('/api/services','POST',h),undefined);
 assert.equal(status('/api/services?latitude=1','POST',json),400);
 assert.equal(status('/api/services','POST',{}),415);
 assert.equal(status('/api/services','POST',{'content-type':'text/plain'}),415);
 assert.equal(status('/api/services','POST',{...json,origin:'https://unrelated.example.invalid'}),403);
 assert.equal(status('/api/services','POST',{...json,'sec-fetch-site':'cross-site'}),403);
});

test('actual native nearby controller reaches actual route through the Test gateway and receives uncached projected data',async()=>{
 const calls=[],states=[];
 const route=compile('src/pages/api/services/index.ts',{
  '../../../lib/api/public-service-request.js':{serviceLocationPostStatus},
  '../../../lib/api/json-body.js':{readJsonBody},
  '../../../lib/marketplace/services':{getPublicServices:async(_req,_cookies,input)=>{calls.push(input);return{state:'available',services:[],categories:[],truncated:false};}},
  '../../../lib/services/service-search.js':search
 });
 const fetchImpl=async(url,init)=>{
  const request=new Request(url,init);const denied=nativeTestApiRejection(request);
  if(denied)return denied;
  assert.equal(request.headers.get('authorization'),null);assert.equal(request.headers.get('cookie'),null);
  const response=await route[request.method]({request,cookies:{},url:new URL(url)});
  if(request.method==='POST')assert.equal(response.headers.get('cache-control'),'no-store');
  return response;
 };
 const controller=createServiceDiscovery({baseUrl:origin,requestPermission:async()=>({granted:true}),getPosition:async()=>({coords:{latitude:19.123456,longitude:72.987654}}),render:s=>states.push(s),read:args=>requestServices({...args,fetchImpl})});
 await controller.nearby('grooming',10);
 assert.equal(states.at(-1).stage,'ready');assert.equal(calls.length,1);
 assert.deepEqual([calls[0].latitude,calls[0].longitude,calls[0].radiusKm],[19.123,72.988,10]);
 // The handler must reject even when middleware is not active.
 for(const [path,headers,body,expected] of [
  ['/api/services?latitude=19',{'content-type':'application/json'},'{}',400],
  ['/api/services',{'content-type':'application/json',origin:'https://other.example.invalid'},'{}',403],
  ['/api/services',{'content-type':'text/plain'},'{}',415],
  ['/api/services',{'content-type':'application/json'},'{}',400],
  ['/api/services',{'content-type':'application/json'},JSON.stringify({latitude:10}),400],
  ['/api/services',{'content-type':'application/json'},JSON.stringify({latitude:19,longitude:72,unused:'x'.repeat(4096)}),413],
 ]){
  const request=req(path,'POST',headers,body);
  const response=await route.POST({request,cookies:{}});assert.equal(response.status,expected,path);assert.equal(response.headers.get('cache-control'),'no-store');
 }
 assert.equal(calls.length,1);controller.dispose();
});

test('actual appointment client gets policy through gateway; synthetic bearer still requires real handler verification',async()=>{
 let verified=0,rpc=0;
 const quote={title:'Synthetic clinic',priceMinor:25000,currencyCode:'INR',policy:lifecycle.INITIAL_APPOINTMENT_POLICY};
 const route=compile('src/pages/api/appointments.ts',{
  '@supabase/supabase-js':{createClient:()=>({})},
  '../../lib/supabase/config':{getSupabasePublicConfig:()=>({url:'https://fixture.invalid',publishableKey:'fixture'})},
  '../../lib/supabase/api-auth':{authenticateApiRequest:async()=>{verified++;return{state:'unauthenticated'};}},
  '../../lib/api/request-security.js':{isSameOriginMutation:()=>true},
  '../../lib/api/json-body.js':{readJsonBody},
  '../../lib/services/appointment-lifecycle.js':lifecycle,
  '../../lib/services/appointment-notifications.js':notices,'../../lib/services/provider-availability.js':providerAvailability,
  '../../lib/services/appointment-lifecycle-api':{appointmentRpcStatus:()=>503,callAppointmentLifecycle:async(_c,name,args)=>{rpc++;assert.equal(name,'appointment_lifecycle_policy');assert.equal(args.p_service_listing_id,id);return{data:quote};}},
 });
 const fetchImpl=async(url,init)=>{const request=new Request(url,init);return nativeTestApiRejection(request)??route[request.method]({request,cookies:{},url:new URL(url)});};
 assert.deepEqual(await getAppointmentPolicy(id,{baseUrl:origin,fetchImpl}),quote);
 assert.equal(rpc,1);assert.equal(verified,0);
 await assert.rejects(()=>getAppointmentDashboard({baseUrl:origin,accessToken:token,fetchImpl}),e=>e.status===401);
 await assert.rejects(()=>getAppointmentNotifications({baseUrl:origin,accessToken:token,expectedUserId:id,fetchImpl}),e=>e.status===401);
 assert.equal(verified,2);assert.equal(rpc,1);
 const malformed=req('/api/appointments?serviceListingId='+id+'&view=notifications');
 assert.equal((await route.GET({request:malformed,cookies:{},url:new URL(malformed.url)})).status,400);
 assert.equal(rpc,1);
});

test('actual public service reader creates an anonymous client without account cookies or persisted sessions',async()=>{
 let clientCalls=0;
 const select=()=>({select, in(){return this;},eq(){return this;},order(){return Promise.resolve({data:[]});},maybeSingle(){return Promise.resolve({data:null});}});
 const mod=compile('src/lib/marketplace/services.ts',{
  '@supabase/supabase-js':{createClient:(url,key,options)=>{clientCalls++;assert.equal(url,'https://fixture.invalid');assert.equal(key,'public-key');assert.deepEqual(options,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});return{from:select};}},
  '../supabase/config':{getSupabasePublicConfig:()=>({url:'https://fixture.invalid',publishableKey:'public-key'})},
  '../services/service-search.js':search
 });
 const result=await mod.getPublicServices(req('/api/services','GET',{cookie:'synthetic-private-session',authorization:'Bearer '+token}),{},{});assert.equal(clientCalls,1);assert.deepEqual(result,{state:'available',services:[],categories:[],truncated:false});
});

test('checkout hold bridge admits only exact signed JSON POST path with no query scope',()=>{
 assert.equal(status('/api/checkout/hold','POST',bearer),undefined);
 assert.equal(status('/api/checkout/hold','POST'),401);
 assert.equal(status('/api/checkout/hold','GET',bearer),404);
 assert.equal(status('/api/checkout/hold?buyer='+id,'POST',bearer),400);
});

test('dispatch address is exactly one authenticated GET for one parcel ID',()=>{
 for(const path of ['/api/seller/dispatch-address','/api/seller/dispatch-address?fulfilmentId=bad','/api/seller/dispatch-address?fulfilmentId='+id+'&extra=x','/api/seller/dispatch-address?fulfilmentId='+id+'&fulfilmentId='+id])
  assert.equal(status(path,'GET',bearer),400);
});

test('buyer cancellation admits only single-order read or queryless POST through bearer gateway',()=>{
 assert.equal(status('/api/buyer/order-cancellation','GET',bearer),400);
 assert.equal(status('/api/buyer/order-cancellation?orderId='+id+'&extra=1','GET',bearer),400);
 assert.equal(status('/api/buyer/order-cancellation?orderId='+id,'POST',bearer),400);
 assert.equal(status('/api/buyer/order-cancellation','PATCH',bearer),404);
});

test('privacy intake admits only queryless authenticated GET and POST, never staff or delete endpoints',()=>{
 for(const method of ['GET','POST']){assert.equal(status('/api/account/deletion-request?accountId='+id,method,bearer),400);assert.equal(status('/api/account/deletion-request',method),401);}
 assert.equal(status('/api/account/deletion-request','DELETE',bearer),404);assert.equal(status('/admin/account-deletion-requests','GET',bearer),404);assert.equal(status('/api/account/deletion-request/execute','POST',bearer),404);
});

test('support admits only queryless signed owner GET and POST, never staff queue or mutation endpoints',()=>{
 for(const method of ['GET','POST'])assert.equal(status('/api/account/support?accountId='+id,method,bearer),400);
 assert.equal(status('/api/account/support','PATCH',bearer),404);assert.equal(status('/admin/support-requests','GET',bearer),404);assert.equal(status('/api/account/support/staff','POST',bearer),404);
});

test('native favourites boundary only accepts valid signed queries and no POST parameters',()=>{
 const path='/api/buyer/favourites';
 assert.equal(status(path+'?view=list&kind=all','GET',bearer),undefined);
 assert.equal(status(path+'?view=target&kind=product&targetId='+id,'GET',bearer),undefined);
 assert.equal(status(path,'POST',bearer),undefined);
 assert.equal(status(path+'?view=list&kind=all&kind=product','GET',bearer),400);
 assert.equal(status(path+'?view=target&kind=product&targetId='+id+'&actor='+id,'GET',bearer),400);
 assert.equal(status(path+'?view=list&kind=all','POST',bearer),400);
 assert.equal(status(path+'?view=list&kind=all','GET',{}),401);
});

test('animal profiles allow only signed owner GET or POST without query scope',()=>{
 const path='/api/account/animals';
 assert.equal(status(path,'GET',bearer),undefined);
 assert.equal(status(path,'POST',bearer),undefined);
 assert.equal(status(path,'GET',{}),401);
 assert.equal(status(path+'?profileId='+id,'GET',bearer),400);
 assert.equal(status(path+'?ownerId='+id,'POST',bearer),400);
 assert.equal(status(path,'DELETE',bearer),404);
});

test('care reminders allow only signed GET or POST without query scope',()=>{
 const path='/api/account/animal-reminders';
 assert.equal(status(path,'GET',bearer),undefined);
 assert.equal(status(path,'POST',bearer),undefined);
 assert.equal(status(path,'GET',{}),401);
 assert.equal(status(path+'?profileId='+id,'GET',bearer),400);
 assert.equal(status(path+'?ownerId='+id,'POST',bearer),400);
 assert.equal(status(path,'DELETE',bearer),404);
});

test('stock health gateway permits only signed exact view/cursor and queryless threshold updates',()=>{
 const path='/api/seller/stock-health';
 for(const q of ['', '?view=attention','?view=all&after='+id]){assert.equal(status(path+q,'GET',bearer),undefined);assert.equal(status(path+q,'GET',{}),401);}
 for(const q of ['?view=all&view=attention','?view=all&businessId='+id,'?after='+id,'?view=all&after=bad'])assert.equal(status(path+q,'GET',bearer),400);
 assert.equal(status(path,'POST',bearer),undefined);assert.equal(status(path,'POST',{}),401);assert.equal(status(path+'?view=all','POST',bearer),400);assert.equal(status(path,'PATCH',bearer),404);
});

test('bulk stock gateway admits only authenticated queryless POST',()=>{
 const path='/api/seller/stock-batch';
 assert.equal(status(path,'POST',bearer),undefined);assert.equal(status(path,'POST',{}),401);assert.equal(status(path+'?businessId='+id,'POST',bearer),400);assert.equal(status(path,'GET',bearer),404);
});

test('customer return history is native bearer-only, read-only and cursor-bound',()=>{
 const path='/api/buyer/return-history',cursor='?'+new URLSearchParams({beforeAt:'2026-12-31T01:02:03.123456Z',beforeId:id});
 for(const url of [path,path+cursor]){
  assert.equal(check(url,'GET',bearer),undefined);
  assert.equal(status(url,'GET',{}),401);
  assert.equal(status(url,'GET',{cookie:'synthetic=1'}),401);
  assert.equal(status(url,'POST',bearer),404);
 }
 for(const query of ['?beforeId='+id,'?accountId='+id,'?beforeAt=2026-12-31T01:02:03Z&beforeId='+id])assert.equal(status(path+query,'GET',bearer),400);
});
