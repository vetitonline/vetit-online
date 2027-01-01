import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseFulfilmentQuery,fulfilmentQueryParams,firstFulfilmentPage,olderFulfilmentPage,exactFulfilment,assertFulfilmentPage} from '../src/lib/seller/fulfilment-queue.js';
import {readSellerOperations} from '../src/lib/seller/operations.js';
import {sellerOperationsResponse} from '../src/lib/seller/operations-api.js';
import {requestSellerOperations} from '../src/lib/seller/operations-client.js';
import {createNativeSellerOperations} from '../mobile/src/seller-operations.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
import {normalizeForwardFulfilment,nextFulfilmentStatus} from '../src/lib/seller/fulfilment-actions.js';
import {reviewedShipment,verifiedShipmentOutcome} from '../src/lib/seller/packing-list.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),actor=id(1),business=id(2),foreign=id(3),catalogue=id(4);
const iso=n=>'2026-12-29T12:00:00.'+String(n).padStart(6,'0')+'Z';
const row=(n,status='pending',b=business)=>({id:id(n+100),order_id:id(n+300),business_id:b,business_name:'Synthetic seller',status,created_at:iso(Math.floor(n/3)),carrier:null,tracking_reference:null,shipped_at:null,delivered_at:null,packing_list:{state:'unallocated',items:[]}});
const shipment={...row(1,'packed'),packing_list:{state:'available',items:[{id:id(900),orderItemId:id(901),title:'Synthetic tray',sku:'TRAY',variantId:null,quantity:2}]}};
const page=(rows,more=false)=>({state:'available',rows,more});
const dashboard=(rows,more=false)=>({apiVersion:1,forwardActions:true,inventoryActions:false,inventory:page([]),fulfilments:page(rows,more)});
const members=[{business_id:business,member_role:'owner',membership_status:'active'},{business_id:catalogue,member_role:'catalog_manager',membership_status:'active'}];
const origin='https://test.example.invalid';
const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sort=(a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id);

test('strict typed fulfilment views, exact identity and microsecond cursor reject malformed input before transport',async()=>{
 const q=firstFulfilmentPage('outstanding');assert.deepEqual(parseFulfilmentQuery(fulfilmentQueryParams(q)),q);
 for(const input of ['fulfilmentView=all&fulfilmentView=pending','fulfilmentView=unknown','fulfilmentView=all&fulfilmentBeforeAt=2026-12-29T12:00:00Z','fulfilmentId='+id(5)+'&fulfilmentView=all','businessId='+foreign,'fulfilmentBeforeId='+id(5),'fulfilmentView=all&fulfilmentBeforeAt=2026-02-30T00:00:00Z&fulfilmentBeforeId='+id(5),'fulfilmentView=all&fulfilmentBeforeAt=2026-12-29T12:00:00Z%2Cand%28x%29&fulfilmentBeforeId='+id(5)])assert.throws(()=>parseFulfilmentQuery(new URLSearchParams(input)));
 const before={kind:'page',view:'pending',beforeAt:iso(2),beforeId:id(1000)};
 assert.doesNotThrow(()=>assertFulfilmentPage(page([row(3)]),before));
 assert.throws(()=>assertFulfilmentPage(page([row(9)]),before));
 assert.throws(()=>assertFulfilmentPage(page([row(3,'delivered')]),before));
 assert.throws(()=>assertFulfilmentPage(page([row(3),row(4)]),firstFulfilmentPage('all')));
 assert.throws(()=>assertFulfilmentPage(page([row(3)],true),firstFulfilmentPage('all')));
 let calls=0;await assert.rejects(requestSellerOperations({baseUrl:origin,expectedUserId:actor,fulfilmentQuery:{...q,businessId:foreign},fetchImpl:async()=>{calls++;}}));assert.equal(calls,0);
});

test('100 recorded parcels: old outstanding parcels remain discoverable in stable 25-row pages, excluding foreign business',async()=>{
 const records=[...Array.from({length:100},(_,i)=>row(i+1,i<30?'pending':i<35?'packed':'delivered')),...Array.from({length:4},(_,i)=>row(i+101,'pending',foreign))];
 const queries=[];
 const db={from(table){
  const q={table,filters:[],orders:[],or:null};queries.push(q);
  const builder={select(){return this;},in(k,v){q.filters.push([k,v]);return this;},eq(k,v){q.filters.push([k,[v]]);return this;},or(value){q.or=value;return this;},order(k,v){q.orders.push([k,v]);return this;},async limit(n){
   if(table==='inventory_levels')return{data:[]};
   if(table==='fulfilment_items')return{data:[],count:0};
   let rows=records.filter(r=>q.filters.every(([k,v])=>v.includes(r[k]))).sort(sort);
   if(q.or){const m=/^created_at\.lt\."([^"]+)",and\(created_at\.eq\."([^"]+)",id\.lt\.([0-9a-f-]+)\)$/.exec(q.or);assert.ok(m);assert.equal(m[1],m[2]);rows=rows.filter(r=>r.created_at<m[1]||r.created_at===m[1]&&r.id<m[3]);}
   return{data:rows.slice(0,n)};
  }};return builder;
 }};
 const initial=await readSellerOperations(db,members,false,firstFulfilmentPage('all'));
 assert.equal(initial.fulfilments.rows.length,25);assert.ok(initial.fulfilments.rows.every(r=>r.status==='delivered'));
 let query=firstFulfilmentPage('outstanding'),seen=[];
 for(let i=0;i<3&&query;i++){
  const r=await readSellerOperations(db,members,false,query);assert.equal(r.fulfilments.state,'available');seen.push(...r.fulfilments.rows.map(x=>x.id));query=olderFulfilmentPage(query,r.fulfilments);
 }
 assert.equal(seen.length,35);assert.equal(new Set(seen).size,35);assert.deepEqual(seen,records.filter(r=>r.business_id===business&&r.status!=='delivered').sort(sort).map(r=>r.id));
 const exact=await readSellerOperations(db,members,false,exactFulfilment(row(1).id));assert.equal(exact.fulfilments.rows[0].id,row(1).id);assert.equal(exact.fulfilments.more,false);
 const denied=await readSellerOperations(db,members,false,exactFulfilment(row(101,'pending',foreign).id));assert.deepEqual(denied.fulfilments,page([]));
 assert.ok(queries.filter(q=>q.table==='fulfilments').every(q=>q.filters.some(([k,v])=>k==='business_id'&&v.length===1&&v[0]===business)));
 assert.ok(queries.filter(q=>q.table==='fulfilments').every(q=>q.orders[0][1].ascending===false&&q.orders[1][1].ascending===false));
});

test('new API scope requires expected signed-in actor, rejects malformed scope and mismatched exact receipts',async()=>{
 let calls=0;const auth={state:'authenticated',user:{id:actor},supabase:{}};
 const load=async(_db,who,_initial,scope)=>{calls++;assert.equal(who,actor);assert.deepEqual(scope,exactFulfilment(shipment.id));return dashboard([shipment]);};
 const req=(q,owner=actor)=>new Request(origin+'/api/seller/operations?'+q,{headers:owner?{'x-vetit-expected-user':owner}:{}});
 const p=fulfilmentQueryParams(exactFulfilment(shipment.id));
 assert.equal((await sellerOperationsResponse(req(p,foreign),auth,true,load)).status,401);
 assert.equal((await sellerOperationsResponse(req(p,null),auth,true,load)).status,401);
 assert.equal((await sellerOperationsResponse(req('fulfilmentView=bad'),auth,true,load)).status,400);assert.equal(calls,0);
 const res=await sellerOperationsResponse(req(p),auth,true,load);assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'private, no-store');assert.equal((await res.json()).fulfilments.rows[0].id,shipment.id);
 assert.equal((await sellerOperationsResponse(req(p),auth,true,async()=>dashboard([row(9)]))).status,503);
 await assert.rejects(requestSellerOperations({baseUrl:origin,expectedUserId:actor,fulfilmentQuery:exactFulfilment(shipment.id),fetchImpl:async(url,opts)=>{assert.equal(new URL(url).searchParams.get('fulfilmentId'),shipment.id);assert.equal(opts.headers['x-vetit-expected-user'],actor);return Response.json(dashboard([row(9)]));}}));
});

test('filtered shipment action checks exact reviewed parcel across a state transition, then refreshes the selected queue',async()=>{
 const states=[],queries=[],session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'token'}),subscribe:()=>()=>{}};
 for(const failRefresh of [false,true]){
  states.length=0;queries.length=0;let writes=0;
  const host=createNativeSellerOperations({session,apiBaseUrl:origin,testApiOrigin:origin,render:s=>states.push(s),
   read:async opts=>{queries.push(opts.fulfilmentQuery);if(opts.fulfilmentQuery?.kind==='exact')return dashboard([{...shipment,...(writes?{status:'shipped',carrier:'Courier',tracking_reference:'TRACK'}:{})}]);if(writes&&failRefresh)throw Error('refresh failure');return dashboard(writes?[]:[shipment]);},
   write:async c=>{writes++;assert.equal(c.fulfilmentId,shipment.id);}});
  await host.load(firstFulfilmentPage('packed'));
  await host.advance({fulfilmentId:shipment.id,expectedStatus:'packed',carrier:'Courier',trackingReference:'TRACK'});
  assert.equal(writes,1);assert.deepEqual(queries,[firstFulfilmentPage('packed'),exactFulfilment(shipment.id),exactFulfilment(shipment.id),firstFulfilmentPage('packed')]);
  assert.equal(states.at(-1).phase,failRefresh?'refresh_required':'ready');
  if(!failRefresh)assert.deepEqual(states.at(-1).data.fulfilments.rows,[]);
  await host.advance({fulfilmentId:shipment.id,expectedStatus:'packed',carrier:'Courier',trackingReference:'TRACK'});assert.equal(writes,1);host.dispose();
 }
});

test('both native component paths filter older pages and keep the first-page recovery action',async()=>{
 for(const OS of ['ios','android']){
  const rows=Array.from({length:25},(_,i)=>row(60-i,'pending')).sort(sort),sent=[];
  const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'token'}),subscribe:()=>()=>{}};
  const ui=mountNativeComponent('NativeSellerOperations.tsx','NativeSellerOperations',{session,apiBaseUrl:origin,testApiOrigin:origin,language:'en'},{'./seller-operations.js':{createNativeSellerOperations:opts=>createNativeSellerOperations({...opts,read:async q=>{sent.push(q.fulfilmentQuery);return q.fulfilmentQuery?.beforeAt?dashboard([row(5)]):dashboard(rows,true);}})},'./NativeFulfilmentAction':{NativeFulfilmentAction:'NativeFulfilmentAction'}},{Platform:{OS}});
  await drainNativeTasks();ui.render();ui.button('Awaiting packing').props.onPress();await drainNativeTasks();ui.render();assert.deepEqual(sent.at(-1),firstFulfilmentPage('pending'));
  ui.button('Older fulfilments').props.onPress();await drainNativeTasks();ui.render();assert.equal(sent.at(-1).beforeId,rows.at(-1).id);assert.equal(sent.at(-1).view,'pending');
  ui.button('First page').props.onPress();await drainNativeTasks();ui.render();assert.deepEqual(sent.at(-1),firstFulfilmentPage('pending'));ui.unmount();
 }
});

test('actual browser confirmation script rechecks the exact older parcel before and after write',async()=>{
 const ts=(await import('typescript')).default;
 const output=ts.transpileModule(source('src/components/seller/FulfilmentAction.astro').split('<script>')[1].split('</script>')[0],{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 for(const wrong of [false,true]){
  const nodes={button:{},'[data-result]':{},'[data-refresh]':{hidden:true,addEventListener(){}}},events={},form={dataset:{id:shipment.id,reviewed:JSON.stringify(shipment),actor,current:'packed',next:'shipped'},querySelector:k=>nodes[k],reportValidity:()=>true,addEventListener:(name,fn)=>events[name]=fn};
  let writes=0,reloads=0,reads=0;
  const mods={'../../lib/seller/fulfilment-actions.js':{normalizeForwardFulfilment,nextFulfilmentStatus,requestForwardFulfilment:async c=>{writes++;assert.equal(c.fulfilmentId,shipment.id);}},'../../lib/seller/operations-client.js':{requestSellerOperations:async opts=>{reads++;assert.deepEqual(opts.fulfilmentQuery,exactFulfilment(shipment.id));return dashboard([wrong?row(9):{...shipment,...(writes?{status:'shipped',carrier:'Courier',tracking_reference:'TRACK'}:{})}]);}},'../../lib/seller/fulfilment-queue.js':{exactFulfilment},'../../lib/seller/packing-list.js':{reviewedShipment,verifiedShipmentOutcome}};
  class Fields{get(k){return {confirmed:'on',carrier:'Courier',trackingReference:'TRACK'}[k];}}
  new Function('require','exports','document','location','FormData',output)(k=>mods[k],{},{querySelectorAll:()=>[form]},{origin,reload:()=>reloads++},Fields);
  await events.submit({preventDefault(){}});assert.equal(writes,wrong?0:1);assert.equal(reloads,wrong?0:1);assert.equal(reads,wrong?1:2);
 }
 assert.match(source('src/pages/seller/index.astro'),/name="fulfilmentView"/);assert.match(source('src/pages/seller/index.astro'),/queueLink\(nextFulfilments\)/);
});

test('installed Supabase JS client encodes the quoted microsecond cursor and role/status filters without network access',async()=>{
 const {createClient}=await import('@supabase/supabase-js');const requests=[];
 const scope={kind:'page',view:'pending',beforeAt:'2026-12-29T17:30:00.000002+05:30',beforeId:id(150)};
 const client=createClient('https://vetit-fixture.invalid','synthetic-test-key',{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:async input=>{
  const url=new URL(typeof input==='string'?input:input.url??String(input));requests.push(url);return Response.json([]);
 }}});
 const result=await readSellerOperations(client,members,false,scope);
 assert.equal(result.fulfilments.state,'available');
 const q=requests.find(u=>u.pathname.endsWith('/fulfilments'));assert.ok(q);
 assert.equal(q.searchParams.get('business_id'),'in.('+business+')');
 assert.equal(q.searchParams.get('status'),'in.(pending)');
 assert.equal(q.searchParams.get('or'),'('+'created_at.lt."'+scope.beforeAt+'",and(created_at.eq."'+scope.beforeAt+'",id.lt.'+scope.beforeId+'))');
 assert.equal(q.searchParams.get('order'),'created_at.desc,id.desc');
 assert.equal(q.searchParams.get('limit'),'26');
 assert.match(q.href,/%2B05%3A30/i);
});

test('unavailable page packing lists can be reviewed by exact parcel without changing shipment status',async()=>{
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'token'}),subscribe:()=>()=>{}},sent=[];
 const incomplete={...shipment,packing_list:{state:'unavailable',items:[]}};
 const ui=mountNativeComponent('NativeSellerOperations.tsx','NativeSellerOperations',{session,apiBaseUrl:origin,testApiOrigin:origin,language:'en'},{'./seller-operations.js':{createNativeSellerOperations:opts=>createNativeSellerOperations({...opts,read:async q=>{sent.push(q.fulfilmentQuery);return dashboard([q.fulfilmentQuery?.kind==='exact'?shipment:incomplete]);}})},'./NativeFulfilmentAction':{NativeFulfilmentAction:'NativeFulfilmentAction'}});
 await drainNativeTasks();ui.render();assert.equal(ui.nodes().filter(n=>n.type==='NativeFulfilmentAction').length,0);
 ui.button('Review this parcel separately').props.onPress();await drainNativeTasks();ui.render();
 assert.deepEqual(sent.at(-1),exactFulfilment(shipment.id));assert.equal(ui.nodes().filter(n=>n.type==='NativeFulfilmentAction').length,1);
 ui.button('Back to fulfilment queue').props.onPress();await drainNativeTasks();ui.render();assert.deepEqual(sent.at(-1),firstFulfilmentPage());assert.equal(ui.nodes().filter(n=>n.type==='NativeFulfilmentAction').length,0);
 ui.unmount();assert.match(source('src/pages/seller/index.astro'),/queueLink\(exactFulfilment\(row.id\)\)/);
});
