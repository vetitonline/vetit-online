import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {nextFulfilmentStatus,allowTestFulfilmentActions,normalizeForwardFulfilment,executeForwardFulfilment,requestForwardFulfilment} from '../src/lib/seller/fulfilment-actions.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {createNativeSellerOperations} from '../mobile/src/seller-operations.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),shipment=id(2),other=id(3);
const cmd={fulfilmentId:shipment,expectedActorId:actor,expectedStatus:'packed',nextStatus:'shipped',carrier:' Courier ',trackingReference:' ABC ',confirmed:true};
test('only explicit Test project and exact opt-in allow writes',()=>{
 assert.equal(allowTestFulfilmentActions(TEST_SUPABASE_ORIGIN,'true'),true);
 for(const url of [undefined,'https://aaqnglzqcfdytythqzju.supabase.co',TEST_SUPABASE_ORIGIN+'/'])assert.equal(allowTestFulfilmentActions(url,'true'),false);
 for(const flag of [undefined,'false','TRUE','1'])assert.equal(allowTestFulfilmentActions(TEST_SUPABASE_ORIGIN,flag),false);
});
test('only adjacent forward states and explicit confirmation, tracking required for shipping',()=>{
 assert.deepEqual(['pending','packed','shipped','delivered','cancelled','unknown'].map(nextFulfilmentStatus),['packed','shipped','delivered',null,null,null]);
 assert.equal(normalizeForwardFulfilment(cmd).trackingReference,'ABC');
 for(const input of [{...cmd,confirmed:false},{...cmd,expectedStatus:'pending'},{...cmd,nextStatus:'cancelled'},{...cmd,carrier:''},{...cmd,expectedActorId:'invalid'},{...cmd,expectedStatus:'shipped',nextStatus:'delivered'}])assert.throws(()=>normalizeForwardFulfilment(input));
});
test('server never invokes RPC when gated, stale actor or invalid command',async()=>{
 let calls=0;const invoke=async()=>{calls++;return {data:shipment,error:null};};
 for(const [input,actorId,enabled,status] of [[cmd,actor,false,503],[cmd,other,true,409],[{...cmd,confirmed:false},actor,true,400]]){
  assert.equal((await executeForwardFulfilment({input,actorId,enabled,invoke})).status,status);
 }
 assert.equal(calls,0);
});
test('server sends normalized RPC arguments, checks receipt and maps denied/missing/stale outcomes',async()=>{
 const run=invoke=>executeForwardFulfilment({input:cmd,actorId:actor,enabled:true,invoke});
 assert.deepEqual(await run(async args=>{assert.deepEqual(args,{p_fulfilment_id:shipment,p_next_status:'shipped',p_carrier:'Courier',p_tracking_reference:'ABC'});return {data:shipment,error:null};}),{status:200,body:{apiVersion:1,state:'updated',fulfilmentId:shipment}});
 for(const [error,status] of [['42501',403],['P0002',403],['22023',409],['40001',409],['PGRST202',503]])assert.equal((await run(async()=>({data:null,error:{code:error}}))).status,status);
 assert.equal((await run(async()=>({data:other,error:null}))).status,503);
 assert.equal((await run(async()=>{throw Error();})).status,503);
});
test('client validates receipt, refuses redirects and production origin, never retries',async()=>{
 let calls=0;
 const run=(response,baseUrl='https://test.example.invalid',accessToken='token')=>requestForwardFulfilment(cmd,{baseUrl,accessToken,fetchImpl:async(url,options)=>{
  calls++;assert.equal(url,'https://test.example.invalid/api/seller/fulfilments');assert.equal(options.method,'POST');assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');assert.equal(options.headers.authorization,'Bearer token');assert.equal(JSON.parse(options.body).expectedActorId,actor);return response;
 }});
 assert.deepEqual(await run({ok:true,json:async()=>({apiVersion:1,state:'updated',fulfilmentId:shipment})}),{fulfilmentId:shipment});
 for(const response of [{ok:true,redirected:true},{ok:false,status:409},{ok:true,json:async()=>({apiVersion:1,state:'updated',fulfilmentId:other})}])await assert.rejects(run(response));
 assert.equal(calls,4);
 await assert.rejects(run({},'https://vetit.online'));assert.equal(calls,4);
});
const dashboard=(status='packed',enabled=true)=>({apiVersion:1,forwardActions:enabled,inventory:{state:'available',rows:[],more:false},fulfilments:{state:'available',rows:[{id:shipment,business_id:id(4),business_name:'Shop',order_id:id(5),status,created_at:'2026-12-20T00:00:00Z',carrier:status==='shipped'?'Courier':null,tracking_reference:status==='shipped'?'ABC':null,shipped_at:null,delivered_at:null,packing_list:{state:'available',items:[{id:id(6),orderItemId:id(7),title:'Food bag',sku:'SKU',variantId:null,quantity:2}]}}],more:false}});
function native({enabled=true,write,read,getSession,readTimeoutMs,writeTimeoutMs}={}){
 let identity={userId:actor};const states=[],listeners=new Set();
 const session={snapshot:()=>identity,getSession:getSession??(async()=>({...identity,accessToken:'token'})),subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);}};
 const controller=createNativeSellerOperations({session,apiBaseUrl:'https://test.example.invalid',testApiOrigin:'https://test.example.invalid',render:s=>states.push(s),read:read??(async()=>dashboard('packed',enabled)),write,readTimeoutMs,writeTimeoutMs});
 return {controller,states,publish(value){identity=value;for(const listener of listeners)listener(value);}};
}
const action={fulfilmentId:shipment,expectedStatus:'packed',carrier:'Courier',trackingReference:'ABC'};
test('native cannot update an unknown row, stale status or disabled capability',async()=>{
 let writes=0;const write=async()=>{writes++;};
 const off=native({enabled:false,write});await off.controller.load();await off.controller.advance(action);off.controller.dispose();
 const on=native({write});await on.controller.load();await on.controller.advance({...action,expectedStatus:'pending'});await on.controller.advance({...action,fulfilmentId:other});on.controller.dispose();assert.equal(writes,0);
});
test('native double submit does not duplicate; server acknowledgement reloads current status',async()=>{
 let writes=0,reads=0,done;
 const f=native({read:async()=>dashboard(++reads<=2?'packed':'shipped'),write:async(input)=>{writes++;assert.equal(input.expectedActorId,actor);assert.equal(input.nextStatus,'shipped');await new Promise(resolve=>{done=resolve;});}});
 await f.controller.load();const pending=f.controller.advance(action);while(!done)await new Promise(resolve=>setImmediate(resolve));await f.controller.advance(action);assert.equal(writes,1);done();await pending;
 assert.equal(f.states.at(-1).data.fulfilments.rows[0].status,'shipped');assert.equal(reads,3);f.controller.dispose();
});
test('ambiguous mutation clears data and requires explicit reload; account changes suppress late result',async()=>{
 let writes=0;const f=native({write:async()=>{writes++;throw Error('network');}});await f.controller.load();await f.controller.advance(action);assert.deepEqual(f.states.at(-1),{phase:'uncertain'});await f.controller.advance(action);assert.equal(writes,1);f.controller.dispose();
 let done;const g=native({write:()=>new Promise(resolve=>{done=resolve;})});await g.controller.load();const pending=g.controller.advance(action);while(!done)await new Promise(resolve=>setImmediate(resolve));g.publish({userId:other});done();await pending;assert.deepEqual(g.states.at(-1),{phase:'signin'});g.controller.dispose();
});
test('web and mobile share explicit review, gated controls and authenticated route',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const web=read('src/components/seller/FulfilmentAction.astro'),page=read('src/pages/seller/index.astro'),mobile=read('mobile/src/NativeSellerOperations.tsx'),native=read('mobile/src/NativeFulfilmentAction.tsx'),api=read('src/pages/api/seller/fulfilments.ts');
 assert.match(page,/forwardActions && dashboard\?\.user/);assert.match(web,/name="confirmed" required/);assert.match(web,/requestForwardFulfilment/);
 assert.match(mobile,/state.data.forwardActions&&row.packing_list.state==='available'&&<NativeFulfilmentAction/);assert.match(native,/Confirm status update/);
 assert.match(api,/isSameOriginMutation/);assert.match(api,/authenticateApiRequest/);assert.match(api,/VETIT_TEST_FULFILMENT_ACTIONS/);assert.match(api,/advance_seller_fulfilment/);
});

test('receipt requires exact fresh shipment status, business, order and tracking before ready',async()=>{
 for(const variant of ['stale','missing','restricted','carrier','order','business']){
  let reads=0,writes=0;
  const f=native({write:async()=>{writes++;},read:async()=>{
   if(++reads<=2)return dashboard();
   const data=dashboard(variant==='stale'?'packed':'shipped');
   const row=data.fulfilments.rows[0];
   if(variant==='missing')data.fulfilments.rows=[];
   if(variant==='restricted')data.fulfilments={state:'restricted',rows:[],more:false};
   if(variant==='carrier')row.tracking_reference='DIFFERENT';
   if(variant==='order')row.order_id=id(77);
   if(variant==='business')row.business_id=id(78);
   return data;
  }});
  await f.controller.load();await f.controller.advance(action);
  assert.deepEqual(f.states.at(-1),{phase:'uncertain'},variant);
  await f.controller.advance(action);assert.equal(writes,1);f.controller.dispose();
 }
});
test('deadline covers authentication before dispatch and suppresses late reads or writes',async()=>{
 let deferred,reads=0;
 const f=native({getSession:()=>new Promise(resolve=>{deferred=resolve;}),read:async()=>{reads++;return dashboard();},readTimeoutMs:15});
 await f.controller.load();assert.equal(f.states.at(-1).phase,'error');
 deferred({userId:actor,accessToken:'token'});await new Promise(resolve=>setImmediate(resolve));assert.equal(reads,0);f.controller.dispose();
 let authCalls=0,writes=0,finish;
 const g=native({getSession:async()=>{if(++authCalls===5)return new Promise(resolve=>{finish=resolve;});return {userId:actor,accessToken:'token'};},write:async()=>{writes++;},writeTimeoutMs:15});
 await g.controller.load();await g.controller.advance(action);assert.equal(g.states.at(-1).phase,'uncertain');
 finish({userId:actor,accessToken:'token'});await new Promise(resolve=>setImmediate(resolve));assert.equal(writes,0);g.controller.dispose();
});
test('late post-write readback cannot repopulate a different account',async()=>{
 let reads=0,finish;
 const f=native({write:async()=>{},read:async()=>++reads<=2?dashboard():new Promise(resolve=>{finish=resolve;})});
 await f.controller.load();const pending=f.controller.advance(action);
 while(!finish)await new Promise(resolve=>setImmediate(resolve));
 f.publish({userId:other});finish(dashboard('shipped'));await pending;
 assert.deepEqual(f.states.at(-1),{phase:'signin'});f.controller.dispose();
});
