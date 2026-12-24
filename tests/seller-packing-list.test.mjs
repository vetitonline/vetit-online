import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {attachPackingLists,normalizePackingList,samePackingList,reviewedShipment,verifiedShipmentOutcome} from '../src/lib/seller/packing-list.js';
import {requestSellerOperations} from '../src/lib/seller/operations-client.js';
import {createNativeSellerOperations} from '../mobile/src/seller-operations.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),business=id(2),order=id(3),shipment=id(4),other=id(5),item=id(6),allocation=id(7),variant=id(8);
const row={id:shipment,business_id:business,business_name:'Shop',order_id:order,status:'packed',created_at:'2026-12-24T00:00:00Z',carrier:null,tracking_reference:null,shipped_at:null,delivered_at:null};
const itemRow={id:item,business_id:business,order_id:order,title_snapshot:'Puppy food',seller_sku_snapshot:'FOOD-01',product_variant_id:variant,quantity:6,buyer_address:'must never appear'};
const alloc={id:allocation,fulfilment_id:shipment,order_item_id:item,quantity_shipped:2,order_items:itemRow};
const packing={state:'available',items:[{id:allocation,orderItemId:item,title:'Puppy food',sku:'FOOD-01',variantId:variant,quantity:2}]};
const dashboard=(status='packed',packing_list=packing)=>({apiVersion:1,forwardActions:true,inventory:{state:'available',rows:[],more:false},fulfilments:{state:'available',rows:[{...row,status,packing_list,carrier:status==='shipped'?'Courier':null,tracking_reference:status==='shipped'?'ABC':null}],more:false}});
function db(data,count=data.length,error=null){
 const queries=[];return{queries,from(table){queries.push(table);return{select(columns,opt){queries.push(columns,opt);return this;},in(k,v){queries.push([k,v]);return this;},order(){return this;},async limit(limit){queries.push(limit);return{data,error,count};}};}};
}
test('packing list uses exact fulfilment allocation, snapshots and verified scope, not whole order quantity',async()=>{
 const client=db([alloc]);const result=await attachPackingLists(client,[row]);
 assert.deepEqual(result[0].packing_list,packing);assert.deepEqual(client.queries[3],['fulfilment_id',[shipment]]);assert.equal(client.queries[4],501);assert.match(client.queries[1],/order_items\(id,business_id,order_id,title_snapshot/);
 assert.doesNotMatch(JSON.stringify(result),/must never appear|buyer_address/);
 assert.deepEqual((await attachPackingLists(db([]),[row]))[0].packing_list,{state:'unallocated',items:[]});
});
test('hidden, foreign, duplicate, malformed, truncated and overallocated records never become a usable list',async()=>{
 for(const mode of ['wrong-business','wrong-order','hidden','wrong-item','overallocated','zero','duplicate','foreign-shipment','truncated','error']){
  const a=structuredClone(alloc);let data=[a],count=1,error=null;
  if(mode==='wrong-business')a.order_items.business_id=other;if(mode==='wrong-order')a.order_items.order_id=other;
  if(mode==='hidden')a.order_items=null;if(mode==='wrong-item')a.order_item_id=other;
  if(mode==='overallocated')a.quantity_shipped=7;if(mode==='zero')a.quantity_shipped=0;
  if(mode==='duplicate'){data.push({...a,id:other});count=2;}
  if(mode==='foreign-shipment')a.fulfilment_id=other;if(mode==='truncated')count=2;if(mode==='error')error={code:'42501'};
  assert.deepEqual((await attachPackingLists(db(data,count,error),[row]))[0].packing_list,{state:'unavailable',items:[]},mode);
 }
});
test('split parcels show only their allocations and one corrupt parcel does not expose another seller',async()=>{
 const second={...row,id:other};const secondAlloc={...alloc,id:id(9),fulfilment_id:other,quantity_shipped:4};
 const results=await attachPackingLists(db([alloc,secondAlloc]),[row,second]);assert.equal(results[0].packing_list.items[0].quantity,2);assert.equal(results[1].packing_list.items[0].quantity,4);
 secondAlloc.order_items={...itemRow,business_id:id(99)};const isolated=await attachPackingLists(db([alloc,secondAlloc]),[row,second]);assert.equal(isolated[0].packing_list.state,'available');assert.equal(isolated[1].packing_list.state,'unavailable');
});
test('packing comparison canonicalizes ordering and rejects missing or changed allocation and scope',()=>{
 const review=dashboard().fulfilments.rows[0];
 assert.ok(reviewedShipment(dashboard(),review));assert.ok(verifiedShipmentOutcome(dashboard('shipped'),review,{nextStatus:'shipped',carrier:'Courier',trackingReference:'ABC'}));
 assert.equal(normalizePackingList(undefined).state,'unavailable');assert.throws(()=>normalizePackingList({state:'available',items:[]}));
 const changed=structuredClone(packing);changed.items[0].quantity++;
 assert.equal(samePackingList(packing,changed),false);assert.equal(reviewedShipment(dashboard('packed',changed),review),null);assert.equal(verifiedShipmentOutcome(dashboard('shipped',changed),review,{nextStatus:'shipped',carrier:'Courier',trackingReference:'ABC'}),false);
});
test('shared browser reader binds expected identity and omits bearer for cookie session',async()=>{
 const result=await requestSellerOperations({baseUrl:'https://test.example.invalid',expectedUserId:actor,fetchImpl:async(url,opts)=>{
  assert.equal(url,'https://test.example.invalid/api/seller/operations');assert.equal(opts.credentials,'same-origin');assert.equal(opts.headers['x-vetit-expected-user'],actor);assert.equal(opts.cache,'no-store');assert.equal(opts.redirect,'error');return Response.json(dashboard());
 }});
 assert.equal(result.fulfilments.rows[0].packing_list.items[0].quantity,2);
});
function session(){return{snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'test-token'}),subscribe:()=>()=>{}};}
const origin='https://test.example.invalid';
test('native stops before write if packing list has changed since review, and rejects changed post-write parcel',async()=>{
 for(const mode of ['missing','preflight','postflight','success']){
  let reads=0,writes=0;const states=[];
  const changed=structuredClone(packing);changed.items[0].quantity++;
  const host=createNativeSellerOperations({session:session(),apiBaseUrl:origin,testApiOrigin:origin,render:s=>states.push(s),read:async()=>{
   reads++;return mode==='missing'?dashboard('packed',{state:'unavailable',items:[]}):reads===1?dashboard():reads===2?dashboard('packed',mode==='preflight'?changed:packing):dashboard('shipped',mode==='postflight'?changed:packing);
  },write:async()=>{writes++;}});
  await host.load();await host.advance({fulfilmentId:shipment,expectedStatus:'packed',carrier:'Courier',trackingReference:'ABC'});
  assert.equal(writes,['postflight','success'].includes(mode)?1:0,mode);assert.equal(states.at(-1).phase,mode==='missing'||mode==='success'?'ready':'uncertain',mode);host.dispose();
 }
});
test('actual shared mobile seller screen displays title and SKU and gates the action on allocations',async()=>{
 for(const mode of ['available','unallocated','unavailable']){
  const data=dashboard('packed',mode==='available'?packing:{state:mode,items:[]});
  const ui=mountNativeComponent('NativeSellerOperations.tsx','NativeSellerOperations',{session:session(),apiBaseUrl:origin,testApiOrigin:origin,language:'en'},{'./seller-operations.js':{createNativeSellerOperations:options=>createNativeSellerOperations({...options,read:async()=>data})},'./NativeFulfilmentAction':{NativeFulfilmentAction:'NativeFulfilmentAction'}});
  await drainNativeTasks();ui.render();assert.match(ui.text(),/Packing list/);assert.equal(ui.nodes().some(n=>n.type==='NativeFulfilmentAction'),mode==='available',mode);
  if(mode==='available'){assert.match(ui.text(),/Puppy food/);assert.match(ui.text(),/FOOD-01/);}else assert.doesNotMatch(ui.text(),/Puppy food/);
  ui.appState('background');assert.doesNotMatch(ui.text(),/Puppy food/);ui.unmount();
 }
});
test('web shows allocated quantities and uses reviewed packing-list preflight and verification',()=>{
 const page=readFileSync(new URL('../src/pages/seller/index.astro',import.meta.url),'utf8'),web=readFileSync(new URL('../src/components/seller/FulfilmentAction.astro',import.meta.url),'utf8');
 assert.match(page,/row.packing_list.items.map/);assert.match(page,/Qty \{item.quantity\}/);assert.match(web,/reviewedShipment\(fresh,reviewed\)/);assert.match(web,/verifiedShipmentOutcome\(after,reviewed,command\)/);
});

test('actual browser shipment form confirms only after an exact preflight and exact post-write read',async()=>{
 const ts=(await import('typescript')).default;
 const actions=await import('../src/lib/seller/fulfilment-actions.js');
 const packingModule=await import('../src/lib/seller/packing-list.js');
 const source=readFileSync(new URL('../src/components/seller/FulfilmentAction.astro',import.meta.url),'utf8').split('<script>')[1].split('</script>')[0];
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 for(const mode of ['success','preflight','postflight','unchecked']){
  let reads=0,writes=0,reloads=0;const handlers={};
  const changed=structuredClone(packing);changed.items[0].quantity++;
  const result={textContent:''},refresh={hidden:true,addEventListener(){}},button={disabled:true};
  const form={dataset:{id:shipment,actor,current:'packed',next:'shipped',reviewed:JSON.stringify(dashboard().fulfilments.rows[0])},reportValidity:()=>true,querySelector:key=>({'[data-result]':result,'[data-refresh]':refresh,button}[key]),addEventListener:(key,fn)=>{handlers[key]=fn;}};
  const modules={'../../lib/seller/fulfilment-actions.js':{...actions,requestForwardFulfilment:async(cmd,opts)=>{writes++;assert.equal(cmd.expectedActorId,actor);assert.equal(opts.expectedUserId,actor);}},'../../lib/seller/packing-list.js':packingModule,'../../lib/seller/operations-client.js':{requestSellerOperations:async opts=>{assert.equal(opts.expectedUserId,actor);return ++reads===1?dashboard('packed',mode==='preflight'?changed:packing):dashboard('shipped',mode==='postflight'?changed:packing);}}};
  const document={querySelectorAll:()=>[form]},location={origin,reload:()=>{reloads++;}};
  class FakeFormData{get(key){return {confirmed:mode==='unchecked'?null:'on',carrier:'Courier',trackingReference:'ABC'}[key];}}
  new Function('require','exports','document','location','FormData',compiled)(name=>modules[name],{},document,location,FakeFormData);
  assert.equal(button.disabled,false);
  await handlers.submit({preventDefault(){}});
  assert.equal(writes,['success','postflight'].includes(mode)?1:0,mode);assert.equal(reloads,mode==='success'?1:0,mode);
  if(['preflight','postflight'].includes(mode)){assert.equal(button.disabled,true);assert.equal(refresh.hidden,false);assert.match(result.textContent,/not confirmed/);}
 }
});
