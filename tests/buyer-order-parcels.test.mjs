import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createBuyerOrderHistoryHandler} from '../src/lib/buyer/order-history.js';
import {requestBuyerOrders} from '../src/lib/buyer/orders-client.js';
import * as parcelContract from '../src/lib/buyer/order-parcels.js';
import * as buyerCopy from '../src/lib/marketplace/workspace-copy.js';
import {createNativeBuyerOrders} from '../mobile/src/buyer-orders.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),orderId=id(2),seller=id(3),otherSeller=id(4),itemId=id(5),otherItem=id(6),p1=id(7),p2=id(8),p3=id(9),a1=id(10),a2=id(11),a3=id(12),origin='https://test.example.invalid';
const order={id:orderId,customer_profile_id:actor,market_code:'IN',order_status:'processing',currency_code:'INR',subtotal_minor:6000,delivery_minor:0,tax_minor:0,total_minor:6000,created_at:'2026-12-24T10:00:00Z',delivery_address_snapshot:{private:'DO_NOT_LEAK'}};
const items=[{id:itemId,order_id:orderId,listing_id:id(20),business_id:seller,product_variant_id:null,title_snapshot:'Puppy food',quantity:5,unit_price_minor:1000,currency_code:'INR'}, {id:otherItem,order_id:orderId,listing_id:id(21),business_id:otherSeller,product_variant_id:null,title_snapshot:'Cat treats',quantity:1,unit_price_minor:1000,currency_code:'INR'}];
const parcel=(id,status,business_id=seller)=>({id,order_id:orderId,business_id,status,carrier:status==='shipped'?'Courier':null,tracking_reference:status==='shipped'?'ABC':null,shipped_at:status==='shipped'?'2026-12-24T10:30:00Z':null,delivered_at:null});
const parcels=[parcel(p1,'shipped'),parcel(p2,'packed'),parcel(p3,'cancelled')];
const allocation=(id,fulfilment_id,order_item_id,quantity_shipped)=>({id,fulfilment_id,order_item_id,quantity_shipped,private:'DO_NOT_LEAK'});
const allocations=[allocation(a1,p1,itemId,2),allocation(a2,p2,itemId,3),allocation(a3,p3,itemId,5)];
function fixture(options={}){
 const calls=[];
 const results={orders:{data:options.order??order,error:null},order_items:{data:options.items??items,error:null},fulfilments:{data:options.parcels??parcels,error:null},fulfilment_items:{data:options.allocations??allocations,count:options.count??(options.allocations??allocations).length,error:options.error??null}};
 const supabase={from(table){const trace={table,steps:[]};calls.push(trace);const q={then(resolve,reject){return Promise.resolve(results[table]).then(resolve,reject);}};for(const k of ['select','eq','in','order','limit','maybeSingle'])q[k]=(...args)=>{trace.steps.push([k,...args]);return q;};return q;}};
 const handler=createBuyerOrderHistoryHandler({authenticate:async()=>({state:'authenticated',user:{id:actor},supabase})});
 const read=(url,headers={})=>handler({request:new Request(url,{headers}),cookies:{},url:new URL(url)});
 return{calls,read,detail:()=>read(origin+'/api/buyer/orders?orderId='+orderId)};
}
const responseDetail=async options=>{const f=fixture(options);const r=await f.detail();assert.equal(r.status,200);return r.json();};
test('owned split parcel projection exposes exact allocations, original titles and no private data',async()=>{
 const f=fixture();const result=await requestBuyerOrders({baseUrl:origin,orderId,expectedUserId:actor,fetchImpl:(url,opts)=>f.read(url,opts.headers)});
 assert.deepEqual(f.calls.map(x=>x.table),['orders','order_items','fulfilments','fulfilment_items']);
 const last=f.calls.at(-1);assert.deepEqual(last.steps.find(s=>s[0]==='in'),['in','fulfilment_id',[p1,p2,p3]]);assert.deepEqual(last.steps.find(s=>s[0]==='limit'),['limit',501]);assert.deepEqual(last.steps[0],['select','id,fulfilment_id,order_item_id,quantity_shipped',{count:'exact'}]);
 assert.deepEqual(result.fulfilments.map(p=>p.contents.items.map(i=>i.quantity)),[[2],[3],[5]]);
 assert.equal(result.fulfilments[0].tracking_reference,'ABC');assert.equal(result.items[0].quantity,5);
 assert.deepEqual(parcelContract.buyerParcelLines(result.fulfilments[0],result.items),[{id:a1,title:'Puppy food',quantity:2}]);
 assert.doesNotMatch(JSON.stringify(result),/customer_profile_id|order_id|DO_NOT_LEAK|delivery_address_snapshot/);
});
test('reject wrong parent owner or wrong child order before requesting parcel allocations',async()=>{
 for(const options of [{order:{...order,customer_profile_id:id(99)}},{items:[{...items[0],order_id:id(99)}]},{parcels:[{...parcels[0],order_id:id(99)}]}]){
  const f=fixture(options);const r=await f.detail();assert.equal(r.status,503);assert.equal(f.calls.some(x=>x.table==='fulfilment_items'),false);assert.doesNotMatch(await r.text(),/Puppy food|ABC/);
  if(options.order)assert.equal(f.calls.length,1);
 }
});
test('failed or capped parcel reads preserve the independently verified buyer order and tracking',async()=>{
 for(const options of [{error:{code:'42501',message:'DO_NOT_LEAK'}},{count:4},{allocations:[...allocations,allocation(id(40),id(99),itemId,1)]},{allocations:[allocations[0],{...allocations[1],id:a1}]}]){
  const result=await responseDetail(options);assert.equal(result.order.total_minor,6000);assert.equal(result.fulfilments[0].tracking_reference,'ABC');assert.ok(result.fulfilments.every(p=>p.contents.state==='unavailable'));assert.doesNotMatch(JSON.stringify(result),/DO_NOT_LEAK/);
 }
 const empty=await responseDetail({allocations:[]});assert.ok(empty.fulfilments.every(p=>p.contents.state==='unallocated'));
 const f=fixture({parcels:[]});assert.equal((await f.detail()).status,200);assert.equal(f.calls.some(c=>c.table==='fulfilment_items'),false);
});
test('foreign buyer item, other seller item, excessive quantity and conflicting non-cancelled parcels fail closed',async()=>{
 for(const options of [{allocations:[allocation(a1,p1,id(99),1),allocations[1],allocations[2]]},{allocations:[allocation(a1,p1,otherItem,1),allocations[1],allocations[2]]},{allocations:[allocation(a1,p1,itemId,6),allocations[1],allocations[2]]},{allocations:[allocation(a1,p1,itemId,4),allocations[1],allocations[2]]},{allocations:[allocations[0],allocation(id(41),p1,itemId,1),allocations[1],allocations[2]]}]){
  const result=await responseDetail(options);assert.equal(result.fulfilments[0].contents.state,'unavailable');assert.equal(result.fulfilments[2].contents.state,'available');assert.equal(result.fulfilments[0].contents.items.length,0);
 }
});
test('client independently validates allocations and differentiates legacy API from no recorded items',async()=>{
 const valid=await responseDetail();for(const mode of ['foreign','other-seller','duplicate','excess','legacy','redirect']){
  const value=structuredClone(valid);
  if(mode==='foreign')value.fulfilments[0].contents.items[0].orderItemId=id(99);
  if(mode==='other-seller')value.fulfilments[0].contents.items[0].orderItemId=otherItem;
  if(mode==='duplicate')value.fulfilments[1].contents.items[0].id=a1;
  if(mode==='excess')value.fulfilments[0].contents.items[0].quantity=4;
  if(mode==='legacy')delete value.fulfilments[0].contents;
  const pending=requestBuyerOrders({baseUrl:origin,orderId,fetchImpl:async()=>mode==='redirect'?{ok:true,redirected:true}:Response.json(value)});
  if(mode==='redirect')await assert.rejects(pending);else assert.equal((await pending).fulfilments[0].contents.state,'unavailable',mode);
 }
});
const session=()=>({snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'synthetic'}),subscribe:()=>()=>{}});
test('actual native buyer order screen renders parcel contents from owned API and clears on background',async()=>{
 const detail=await responseDetail();const f=fixture();
 const read=async opts=>opts.orderId?requestBuyerOrders({...opts,fetchImpl:(url,opts)=>f.read(url,opts.headers)}):{apiVersion:1,state:'available',orders:[detail.order],nextCursor:null};
 const ui=mountNativeComponent('NativeBuyerOrders.tsx','NativeBuyerOrders',{session:session(),apiBaseUrl:origin,testApiOrigin:origin,language:'en'},{'./buyer-orders.js':{createNativeBuyerOrders:opts=>createNativeBuyerOrders({...opts,read})}});
 await drainNativeTasks();ui.render();ui.button('View order').props.onPress();await drainNativeTasks();await drainNativeTasks();ui.render();
 assert.match(ui.text(),/Recorded parcel contents/);assert.match(ui.text(),/Tracking reference: ABC/);
 const labels=ui.nodes().filter(n=>n.type==='Text'&&JSON.stringify(n.children).includes('Puppy food')).map(n=>n.children.flat().join(''));assert.ok(labels.some(x=>x.includes('Quantity: 2')));assert.ok(labels.some(x=>x.includes('Quantity: 3')));
 ui.appState('background');assert.doesNotMatch(ui.text(),/Puppy food|ABC/);ui.unmount();
});
test('actual website order render shows each recorded quantity, handles refresh and clears hidden private records',async()=>{
 const ts=(await import('typescript')).default;const detail=await responseDetail();
 const node=(tag='div')=>({tag,children:[],textContent:'',value:'en',hidden:false,handlers:{},append(...nodes){this.children.push(...nodes);},replaceChildren(){this.children=[];},setAttribute(k,v){this[k]=v;},addEventListener(k,fn){this.handlers[k]=fn;}});
 const nodes=new Map(),get=k=>{if(!nodes.has(k))nodes.set(k,node());return nodes.get(k);};
 const document={documentElement:node('html'),hidden:false,getElementById:get,createElement:node,handlers:{},addEventListener(k,fn){this.handlers[k]=fn;}};
 const window={addEventListener(){}},location={search:'?orderId='+orderId,pathname:'/orders',href:origin+'/orders?orderId='+orderId};
 const loads=[];let render;
 const modules={'../lib/buyer/order-workspace.js':{createWebBuyerOrders:options=>{render=options.render;return {load:async q=>{loads.push(q);render({phase:'ready',mode:'detail',orders:[],detail,nextCursor:null});},clear:()=>render({phase:'idle',mode:'list',orders:[],detail:null,nextCursor:null})};}},'../lib/marketplace/workspace-copy.js':buyerCopy,'../lib/buyer/order-parcels.js':parcelContract,'../lib/i18n/language-preference.js':{readBrowserLanguage:()=>({contentLanguage:'en'}),languagePreference:()=>({contentLanguage:'en'})}};
 const source=readFileSync(new URL('../src/pages/orders.astro',import.meta.url),'utf8').split('<script>')[1].split('</script>')[0];
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','exports','document','window','location','history',compiled)(name=>modules[name],{},document,window,location,{replaceState(){}});
 const allText=n=>[n.textContent,...n.children.flatMap(allText)];
 const text=allText(get('orders-content')).join('\n');assert.match(text,/Recorded parcel contents/);assert.match(text,/Puppy food · Quantity: 2/);assert.match(text,/Puppy food · Quantity: 3/);assert.match(text,/Tracking reference: ABC/);
 get('orders-refresh').handlers.click();assert.deepEqual(loads.at(-1),{orderId});
 document.hidden=true;document.handlers.visibilitychange();assert.doesNotMatch(allText(get('orders-content')).join(' '),/Puppy food|ABC/);
});
