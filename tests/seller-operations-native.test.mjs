import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadSellerOperations,sellerOperationsResponse} from '../src/lib/seller/operations-api.js';
import {normalizeSellerOperations} from '../src/lib/seller/operations-contract.js';
import {createNativeSellerOperations,requestSellerOperations} from '../mobile/src/seller-operations.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const user=id(1), business=id(2), other=id(3), variant=id(4);
const stock={id:id(5),business_id:business,product_variant_id:variant,stock_location:null,quantity_on_hand:10,quantity_reserved:3,private:'never'};
const shipment={id:id(6),business_id:business,order_id:id(7),status:'shipped',created_at:'2026-12-20T09:00:00Z',carrier:'Courier',tracking_reference:'ABC',shipped_at:'2026-12-20T09:00:00Z',delivered_at:null,buyer_address:'never'};
const allocation={id:id(8),fulfilment_id:shipment.id,order_item_id:id(9),quantity_shipped:2,order_items:{id:id(9),business_id:business,order_id:shipment.order_id,title_snapshot:'Food bag',seller_sku_snapshot:'FOOD-01',product_variant_id:variant,quantity:5,private:'never'}};
const member=(overrides={})=>({business_id:business,profile_id:user,membership_status:'active',member_role:'fulfillment_manager',...overrides});
function db({members=[member(),member({business_id:other,member_role:'catalog_manager'})],count=members.length,inventory=[stock],shipments=[shipment],allocations=[allocation],badLabels=false}={}){
 const queries=[];
 const supabase={from(table){
  const q={table,filters:[]};queries.push(q);
  const get=()=>({data:table==='business_memberships'?members:table==='inventory_levels'?inventory:table==='fulfilments'?shipments:table==='fulfilment_items'?allocations:[{id:variant,seller_sku:'PET-01',listings:{business_id:badLabels?other:business}}],count:table==='business_memberships'?count:table==='fulfilment_items'?allocations.length:undefined,error:null});
  return {select(columns){q.columns=columns;return this;},eq(k,v){q.filters.push([k,v]);return this;},in(k,v){q.filters.push([k,v]);return this;},order(){return this;},limit(n){q.limit=n;return Promise.resolve(get());},then(resolve){return Promise.resolve(get()).then(resolve);}};
 },rpc(name){assert.equal(name,'get_my_seller_businesses');return Promise.resolve({data:[{id:business,display_name:'Own Shop'},{id:other,display_name:'Other Shop'}]});}};
 return {supabase,queries};
}
const data=await loadSellerOperations(db().supabase,user);
test('only verified active operations-role businesses are queried; project only necessary fields',async()=>{
 const {supabase,queries}=db();
 const result=await loadSellerOperations(supabase,user);
 assert.deepEqual(queries[0].filters,[['profile_id',user],['membership_status','active']]);
 for(const q of queries.filter(q=>['inventory_levels','fulfilments'].includes(q.table)))assert.deepEqual(q.filters,[['business_id',[business]]]);
 assert.equal(result.inventory.rows[0].seller_sku,'PET-01');assert.equal(result.inventory.rows[0].business_name,'Own Shop');
 assert.equal(result.fulfilments.rows[0].tracking_reference,'ABC');
 assert.equal(result.inventory.rows[0].private,undefined);assert.equal(result.fulfilments.rows[0].buyer_address,undefined);assert.deepEqual(result.fulfilments.rows[0].packing_list.items,[{id:id(8),orderItemId:id(9),title:'Food bag',sku:'FOOD-01',variantId:variant,quantity:2}]);
});
test('membership truncation and mismatched identity fail closed',async()=>{
 for(const options of [{count:200},{members:[member({profile_id:other})]},{members:[member({membership_status:'inactive'})]}])await assert.rejects(loadSellerOperations(db(options).supabase,user));
});
test('no operations memberships do not query inventory or shipments',async()=>{
 const {supabase,queries}=db({members:[member({member_role:'catalog_manager'})]});
 const result=await loadSellerOperations(supabase,user);
 assert.equal(result.inventory.state,'restricted');assert.equal(result.fulfilments.state,'restricted');assert.equal(queries.length,1);
});
test('out-of-scope operational row is rejected independently and mismatched variant label omitted',async()=>{
 const result=await loadSellerOperations(db({shipments:[{...shipment,business_id:other}],badLabels:true}).supabase,user);
 assert.equal(result.fulfilments.state,'unavailable');assert.equal(result.inventory.rows[0].seller_sku,null);
});
test('invalid quantity, unsupported status and restricted rows are rejected',()=>{
 for(const invalid of [
  {...data,inventory:{...data.inventory,rows:[{...data.inventory.rows[0],quantity_reserved:11}]}},
  {...data,fulfilments:{...data.fulfilments,rows:[{...data.fulfilments.rows[0],status:'unknown'}]}},
  {...data,inventory:{...data.inventory,state:'restricted'}},
 ])assert.throws(()=>normalizeSellerOperations(invalid));
});
test('private GET sends only bearer authentication, refuses redirects and malformed replies',async()=>{
 const options={baseUrl:'https://test.example.invalid',accessToken:'abc',expectedUserId:user};
 const result=await requestSellerOperations({...options,fetchImpl:async(url,opts)=>{
  assert.equal(url,'https://test.example.invalid/api/seller/operations');
  assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');assert.equal(opts.headers.authorization,'Bearer abc');assert.equal(opts.headers['x-vetit-expected-user'],user);
  return {ok:true,json:async()=>data};
 }});
 assert.deepEqual(result,data);
 for(const response of [{ok:true,redirected:true},{ok:true,json:async()=>({apiVersion:2})},{ok:false,status:401}])await assert.rejects(requestSellerOperations({...options,fetchImpl:async()=>response}));
});
function setup(read,origin='https://test.example.invalid'){
 let identity={userId:user};const listeners=new Set(),states=[];
 const session={snapshot:()=>identity,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},getSession:async()=>({...identity,accessToken:'abc'})};
 const controller=createNativeSellerOperations({session,apiBaseUrl:origin,testApiOrigin:origin,read,render:s=>states.push(s)});
 return {controller,states,publish(value){identity=value;for(const fn of listeners)fn(value);}};
}
test('native owner-scoped read loads stock and tracking, then clears on sign-out',async()=>{
 const f=setup(async()=>data);await f.controller.load();assert.equal(f.states.at(-1).phase,'ready');f.publish(null);assert.deepEqual(f.states.at(-1),{phase:'signin'});f.controller.dispose();
});
test('account switch and background clear suppress late old-account responses',async()=>{
 for(const change of ['switch','background']){
  let done;const f=setup(()=>new Promise(resolve=>{done=resolve;}));const pending=f.controller.load();await Promise.resolve();
  if(change==='switch')f.publish({userId:other});else f.controller.clear();
  done(data);await pending;assert.deepEqual(f.states.at(-1),{phase:'signin'});f.controller.dispose();
 }
});
test('production API blocked before request',async()=>{
 let called=false;const f=setup(async()=>{called=true;return data;},'https://vetit.online');await f.controller.load();assert.equal(called,false);assert.equal(f.states.at(-1).phase,'error');f.controller.dispose();
});
test('both mobile platforms share the seller screen and authenticated endpoint stays read-only',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const account=read('mobile/src/NativeAccount.tsx'),screen=read('mobile/src/NativeSellerOperations.tsx'),api=read('src/pages/api/seller/operations.ts'),web=read('src/pages/seller/index.astro');
 assert.match(account,/nativeProps && <NativeSellerOperations key=\{identity\?\.userId\}/);
 assert.match(screen,/quantity_on_hand-row.quantity_reserved/);assert.match(screen,/tracking_reference/);
 assert.match(api,/authenticateApiRequest\(request,cookies\)/);assert.match(read('src/lib/seller/operations-api.js'),/private, no-store/);assert.match(web,/Cache-Control', 'private, no-store'/);assert.doesNotMatch(api,/export const (POST|PUT|PATCH|DELETE)/);
 assert.match(web,/Tracking: \{row.tracking_reference\}/);
});

test('verified actor mismatch denies private read before touching seller data',async()=>{
 const auth={state:'authenticated',user:{id:user},supabase:{}};let reads=0;
 const load=async(client,actor)=>{assert.equal(client,auth.supabase);assert.equal(actor,user);reads++;return data;};
 const call=(expected,identity=auth)=>sellerOperationsResponse(new Request('https://test.example.invalid/api/seller/operations',{headers:expected?{'x-vetit-expected-user':expected}:{}}),identity,true,load);
 for(const [expected,identity,status] of [[other,auth,401],['invalid',auth,401],[user,{state:'unauthenticated'},401],[user,{state:'unavailable'},503]]){
  const response=await call(expected,identity);assert.equal(response.status,status);assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal((await response.json()).inventory,undefined);
 }
 assert.equal(reads,0);
 const response=await call(user);assert.equal(response.status,200);assert.equal((await response.json()).forwardActions,true);assert.equal(reads,1);
 // Existing cookie or older bearer clients remain compatible and RLS-bound.
 assert.equal((await call(null)).status,200);assert.equal(reads,2);
});
test('native client refuses malformed expected account before transport',async()=>{
 let calls=0;
 for(const expectedUserId of [undefined,'invalid',''])await assert.rejects(requestSellerOperations({baseUrl:'https://test.example.invalid',accessToken:'abc',expectedUserId,fetchImpl:async()=>{calls++;}}));
 assert.equal(calls,0);
});
test('native requests are bound to the owner and expired auth does not display records',async()=>{
 const f=setup(async input=>{assert.equal(input.expectedUserId,user);throw Object.assign(Error('private error'),{status:401});});
 await f.controller.load();assert.deepEqual(f.states.at(-1),{phase:'signin'});f.controller.dispose();
});
