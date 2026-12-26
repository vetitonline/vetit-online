import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuyerOrderHistoryHandler,readRecordedPaymentStatus} from '../src/lib/buyer/order-history.js';
import {BuyerOrderError,encodeOrderCursor,normalizeOrderHistoryQuery,normalizeRecordedPaymentStatus} from '../src/lib/buyer/order-contract.js';
import {requestBuyerOrders} from '../src/lib/buyer/orders-client.js';
import {createOrderWorkspace,createWebBuyerOrders} from '../src/lib/buyer/order-workspace.js';
import {recordedPaymentCopy} from '../src/lib/marketplace/workspace-copy.js';
import {createNativeBuyerOrders} from '../mobile/src/buyer-orders.js';
const id='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002';
const order={id,customer_profile_id:other,market_code:'IN',order_status:'confirmed',currency_code:'INR',subtotal_minor:10000,delivery_minor:100,tax_minor:1800,total_minor:11900,created_at:'2026-10-15T12:00:00.123456+00:00'};
const item={id,order_id:id,listing_id:id,business_id:other,product_variant_id:null,title_snapshot:'Original title',quantity:2,unit_price_minor:5000,currency_code:'INR'};
const fulfilment={id,order_id:id,business_id:other,status:'shipped',carrier:'Local carrier',tracking_reference:'TEST_ONLY',shipped_at:'2026-10-15T12:00:00Z',delivered_at:null};
function setup(results=[],state='authenticated',paymentReader,rpcResult){
  const calls=[];let authCalls=0;
  const supabase={from(table){const record={table,steps:[]};calls.push(record);const result=results.shift();const query={then(resolve,reject){return Promise.resolve(result).then(resolve,reject);}};for(const method of ['select','eq','in','order','limit','or','maybeSingle'])query[method]=(...args)=>{record.steps.push([method,...args]);return query;};return query;}};
  supabase.rpc=async(name,args)=>{calls.push({table:name,args});if(rpcResult instanceof Error)throw rpcResult;return rpcResult;};
  const handler=createBuyerOrderHistoryHandler({authenticate:async()=>{authCalls++;return{state,supabase,user:{id:other}};},readPaymentStatus:paymentReader});
  return{calls,get authCalls(){return authCalls;},async read(search='',headers={}){const url=new URL('http://localhost/api/buyer/orders'+search);return handler({request:new Request(url,{headers}),cookies:{},url});}};
}
test('authentication gates all queries, including malformed input',async()=>{
  for(const state of ['unauthenticated','unavailable']){const s=setup([],state);const r=await s.read('?limit=bad');assert.equal(r.status,state==='unavailable'?503:401);assert.equal(s.calls.length,0);}
});
test('history is explicitly scoped to verified customer, bounded, uncached and stripped of private snapshots',async()=>{
  const s=setup([{data:[{...order,delivery_address_snapshot:{secret:'DO_NOT_LEAK'}},{...order,id:other}],error:null}]);
  const r=await s.read('?limit=1&customerId='+id);const body=await r.json();
  assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(r.headers.get('x-content-type-options'),'nosniff');
  assert.equal(body.orders.length,1);assert.equal(JSON.stringify(body).includes('DO_NOT_LEAK'),false);assert.equal(body.nextCursor,encodeOrderCursor(order));
  assert.ok(s.calls[0].steps.some(step=>step[0]==='eq'&&step[1]==='customer_profile_id'&&step[2]===other));
  assert.ok(s.calls[0].steps.some(step=>step[0]==='limit'&&step[1]===2));
  assert.deepEqual(s.calls[0].steps.filter(step=>step[0]==='order').map(step=>step[1]),['created_at','id']);
});
test('cursor preserves PostgreSQL microseconds and uses UUID tie-breaking without filter injection',async()=>{
  const cursor=encodeOrderCursor(order);const s=setup([{data:[],error:null}]);await s.read('?cursor='+cursor);
  assert.equal(normalizeOrderHistoryQuery(new URLSearchParams({cursor})).cursor.createdAt,order.created_at);
  assert.equal(s.calls[0].steps.find(step=>step[0]==='or')[1],`created_at.lt.${order.created_at},and(created_at.eq.${order.created_at},id.lt.${id})`);
  const attack=btoa(JSON.stringify({createdAt:'2026-10-15T12:00:00Z),id.gt.0',id})).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  const denied=setup();assert.equal((await denied.read('?cursor='+attack)).status,400);assert.equal(denied.calls.length,0);
});
test('invalid pagination/IDs fail before queries and unknown owned detail does not load children',async()=>{
  for(const search of ['?limit=0','?limit=51','?limit=1.5','?cursor=bad','?orderId=bad','?orderId='+id+'&limit=1']){const s=setup();assert.equal((await s.read(search)).status,400);assert.equal(s.calls.length,0);}
  const s=setup([{data:null,error:null}]);assert.equal((await s.read('?orderId='+id)).status,404);assert.equal(s.calls.length,1);
});
test('owned detail returns saved prices and fulfilment states with bounded children only',async()=>{
  const s=setup([{data:order,error:null},{data:Array.from({length:101},(_,i)=>({...item,id:i===0?id:'10000000-0000-4000-8000-'+String(100+i).padStart(12,'0'),secret:'DO_NOT_LEAK'})),error:null},{data:[fulfilment],error:null},{data:[{id:'10000000-0000-4000-8000-000000000003',fulfilment_id:id,order_item_id:id,quantity_shipped:1}],count:1,error:null}]);
  const r=await s.read('?orderId='+id);const body=await r.json();assert.equal(r.status,200);assert.equal(body.order.total_minor,11900);assert.equal(body.items[0].unit_price_minor,5000);assert.equal(body.items.length,100);assert.equal(body.truncated,true);assert.equal(body.fulfilments[0].status,'shipped');
  assert.equal(JSON.stringify(body).includes('DO_NOT_LEAK'),false);
  for(const call of s.calls.slice(1,3)){assert.ok(call.steps.some(step=>step[0]==='eq'&&step[1]==='order_id'&&step[2]===id));assert.ok(call.steps.some(step=>step[0]==='limit'&&step[1]===101));}
});
test('database failures, inconsistent totals and malformed children fail closed without raw error disclosure',async()=>{
  for(const result of [{data:null,error:{message:'PRIVATE_SQL'}},{data:[{...order,total_minor:1}],error:null},{data:[null],error:null}]){const s=setup([result]);const r=await s.read();assert.equal(r.status,503);assert.equal((await r.text()).includes('PRIVATE_SQL'),false);}
  const s=setup([{data:order,error:null},{data:[{...item,currency_code:'USD'}],error:null},{data:[],error:null}]);assert.equal((await s.read('?orderId='+id)).status,503);
});
test('shared web/mobile client preserves cookie/bearer transport and validates sparse HTTP errors before JSON',async()=>{
  for(const accessToken of [undefined,'synthetic-token']){
    let captured;const result=await requestBuyerOrders({baseUrl:'http://localhost:4322',accessToken,fetchImpl:async(url,options)=>{captured={url,options};return new Response(JSON.stringify({apiVersion:1,state:'available',orders:[order],nextCursor:null}));}});
    assert.equal(result.orders[0].total_minor,11900);assert.equal(captured.options.credentials,accessToken?'omit':'same-origin');assert.equal(captured.options.redirect,'error');assert.equal(captured.options.cache,'no-store');assert.equal(captured.options.headers.authorization,accessToken?'Bearer synthetic-token':undefined);
  }
  for(const status of [401,404,503])await assert.rejects(()=>requestBuyerOrders({baseUrl:'http://localhost',fetchImpl:async()=>new Response('PRIVATE_ERROR',{status})}),error=>error instanceof BuyerOrderError&&error.status===status&&!error.message.includes('PRIVATE_ERROR'));
});
test('client rejects unsafe origins, mismatched details and malformed response rows',async()=>{
  await assert.rejects(()=>requestBuyerOrders({baseUrl:'https://user:password@example.test'}),BuyerOrderError);
  for(const body of [{apiVersion:1,state:'available',orders:[null],nextCursor:null},{apiVersion:1,state:'available',order:{...order,id:other},items:[],fulfilments:[],truncated:false}]){
    await assert.rejects(()=>requestBuyerOrders({baseUrl:'http://localhost',...(body.order?{orderId:id}:{}),fetchImpl:async()=>new Response(JSON.stringify(body))}),BuyerOrderError);
  }
});

test('shared detail client consumes the actual handler contract in process without network or database access',async()=>{
  const s=setup([{data:order,error:null},{data:[item],error:null},{data:[fulfilment],error:null},{data:[{id:'10000000-0000-4000-8000-000000000003',fulfilment_id:id,order_item_id:id,quantity_shipped:1}],count:1,error:null}]);
  const result=await requestBuyerOrders({baseUrl:'http://localhost',orderId:id,fetchImpl:async url=>s.read(new URL(url).search)});
  assert.equal(result.order.id,id);assert.equal(result.items[0].title_snapshot,'Original title');assert.equal(result.fulfilments[0].tracking_reference,'TEST_ONLY');assert.equal(result.truncated,false);
});


test('malformed summary scalar fields and overflowing extended item prices fail at API and shared web/native client boundaries',async()=>{
  for(const invalid of [{...order,id:[id]},{...order,market_code:['IN']},{...order,currency_code:['INR']}]){
    const s=setup([{data:[invalid],error:null}]);
    assert.equal((await s.read()).status,503);
    for(const accessToken of [undefined,'synthetic-token']){
      await assert.rejects(()=>requestBuyerOrders({baseUrl:'http://localhost',accessToken,
        fetchImpl:async()=>Response.json({apiVersion:1,state:'available',orders:[invalid],nextCursor:null})}),
      error=>error instanceof BuyerOrderError&&error.status===503);
    }
  }
  const overflowing={...item,quantity:2,unit_price_minor:Number.MAX_SAFE_INTEGER};
  const s=setup([{data:order,error:null},{data:[overflowing],error:null},{data:[],error:null}]);
  assert.equal((await s.read('?orderId='+id)).status,503);
  for(const accessToken of [undefined,'synthetic-token']){
    await assert.rejects(()=>requestBuyerOrders({baseUrl:'http://localhost',orderId:id,accessToken,
      fetchImpl:async()=>Response.json({apiVersion:1,state:'available',order,items:[overflowing],fulfilments:[],truncated:false})}),
    error=>error instanceof BuyerOrderError&&error.status===503);
  }
});

test('a mismatched upstream detail never triggers private child queries',async()=>{
  const s=setup([{data:{...order,id:other},error:null}]);
  const response=await s.read('?orderId='+id);
  assert.equal(response.status,503);
  assert.equal(s.calls.length,1);
  assert.equal((await response.text()).includes(other),false);
});


test('web and native order workspaces clear detail and report an error instead of showing unsafe item totals',async()=>{
  const baseUrl='http://localhost:4321';
  for(const platform of ['web','ios','android']){
    const states=[];
    const read=options=>requestBuyerOrders({...options,baseUrl,fetchImpl:async(url,request)=>{
      assert.equal(request.credentials,platform==='web'?'same-origin':'omit');
      assert.equal(request.headers.authorization,platform==='web'?undefined:'Bearer synthetic-token');
      const detail=new URL(url).searchParams.has('orderId');
      return Response.json(detail?{apiVersion:1,state:'available',order,
        items:[{...item,quantity:2,unit_price_minor:Number.MAX_SAFE_INTEGER}],fulfilments:[],truncated:false}
        :{apiVersion:1,state:'available',orders:[order],nextCursor:null});
    }});
    const render=state=>states.push(state);
    const session={snapshot:()=>({userId:id}),getSession:async()=>({userId:id,accessToken:'synthetic-token'}),subscribe:()=>()=>{}};
    const workspace=platform==='web'?createOrderWorkspace({render,read}):createNativeBuyerOrders({session,apiBaseUrl:baseUrl,testApiOrigin:baseUrl,render,read});
    try{
      await workspace.load();
      assert.equal(states.at(-1).phase,'ready',platform);
      await workspace.load({orderId:id});
      assert.equal(states.at(-1).phase,'error',platform);
      assert.equal(states.at(-1).detail,null,platform);
      assert.deepEqual(states.at(-1).orders,[],platform);
      assert.equal(JSON.stringify(states).includes('synthetic-token'),false);
    }finally{workspace.dispose();}
  }
});


test('expected identity is a consistency guard, not a caller-controlled database scope',async()=>{
  const rejected=setup();
  assert.equal((await rejected.read('?orderId='+id,{'x-vetit-expected-user':id})).status,401);
  assert.equal(rejected.calls.length,0);
  const matched=setup([{data:[],error:null}]);
  await requestBuyerOrders({baseUrl:'http://localhost',expectedUserId:other,fetchImpl:async(url,options)=>{
    assert.equal(options.headers['x-vetit-expected-user'],other);
    return matched.read(new URL(url).search,options.headers);
  }});
  assert.ok(matched.calls[0].steps.some(x=>x[0]==='eq'&&x[1]==='customer_profile_id'&&x[2]===other));
});

test('web order pagination cannot mix accounts or show previous private records while verifying',async()=>{
  let owner=id;const states=[],calls=[];
  const cursor=encodeOrderCursor(order);
  const host=createWebBuyerOrders({getIdentity:async()=>({userId:owner}),render:s=>states.push(s),
    read:async options=>{calls.push(options);return {orders:[order],nextCursor:cursor};}});
  try{
    await host.load();assert.equal(states.at(-1).phase,'ready');
    owner=other;
    const pending=host.load({more:true});assert.deepEqual(states.at(-1).orders,[]);
    await pending;assert.equal(states.at(-1).phase,'signin');
    assert.deepEqual(states.at(-1).orders,[]);assert.equal(states.at(-1).nextCursor,null);
    assert.equal(calls.length,1);
    await host.load();assert.equal(calls[1].expectedUserId,other);
  }finally{host.dispose();}
});

test('web order results are discarded on mid-request account change or backgrounding',async()=>{
  let owner=id,finish,started;const states=[];
  const host=createWebBuyerOrders({getIdentity:async()=>({userId:owner}),render:s=>states.push(s),
    read:()=>new Promise(resolve=>{finish=resolve;started?.();})});
  try{
    for(const background of [false,true]){
      const ready=new Promise(resolve=>{started=resolve;});
      const pending=host.load({orderId:id});await ready;
      if(background)host.clear();else owner=other;
      finish({order,items:[item],fulfilments:[],truncated:false});await pending;
      assert.equal(states.at(-1).phase,background?'idle':'signin');assert.equal(states.at(-1).detail,null);
    }
  }finally{host.dispose();}
});

test('web identity failure during pagination discards the previous private rows',async()=>{
  let unavailable=false;const states=[];
  const host=createWebBuyerOrders({getIdentity:async()=>{if(unavailable)throw Error('offline');return {userId:id};},
    render:s=>states.push(s),read:async()=>({orders:[order],nextCursor:encodeOrderCursor(order)})});
  try{await host.load();unavailable=true;await host.load({more:true});assert.equal(states.at(-1).phase,'signin');
    assert.deepEqual(states.at(-1).orders,[]);assert.equal(states.at(-1).nextCursor,null);
  }finally{host.dispose();}
});

test('both native clients bind verified identity to the server request',async()=>{
  const baseUrl='http://localhost:4321';
  for(const platform of ['ios','android']){
    const states=[],session={snapshot:()=>({userId:other}),getSession:async()=>({userId:other,accessToken:'synthetic-token'}),subscribe:()=>()=>{}};
    const handler=setup([{data:[],error:null}]);
    const host=createNativeBuyerOrders({session,apiBaseUrl:baseUrl,testApiOrigin:baseUrl,render:s=>states.push(s),
      read:options=>requestBuyerOrders({...options,fetchImpl:async(url,request)=>{
        assert.equal(request.headers['x-vetit-expected-user'],other,platform);
        assert.equal(request.headers.authorization,'Bearer synthetic-token');
        return handler.read(new URL(url).search,request.headers);
      }})});
    try{await host.load();assert.equal(states.at(-1).phase,'empty');}finally{host.dispose();}
  }
});


const detailRows=()=>[{data:order,error:null},{data:[item],error:null},{data:[fulfilment],error:null},{data:[{id:'10000000-0000-4000-8000-000000000003',fulfilment_id:id,order_item_id:id,quantity_shipped:1}],count:1,error:null}];
test('optional payment projection is off by default and cannot run before ownership',async()=>{
  const disabled=setup(detailRows());assert.equal((await (await disabled.read('?orderId='+id)).json()).payment,undefined);assert.equal(disabled.calls.length,4);
  for(const [data,state,code] of [[null,'authenticated',404],[order,'unauthenticated',401],[{...order,id:other},'authenticated',503]]){
    const s=setup([{data,error:null}],state,readRecordedPaymentStatus);
    assert.equal((await s.read('?orderId='+id)).status,code);
    assert.ok(!s.calls.some(call=>call.table==='vetit_buyer_payment_status'));
  }
  const list=setup([{data:[order],error:null}],'authenticated',readRecordedPaymentStatus);
  await list.read();assert.equal(list.calls.length,1);
});
test('actual handler and shared client expose only the owned recorded payment state',async()=>{
  const s=setup(detailRows(),'authenticated',readRecordedPaymentStatus,{data:{state:'recorded',orderId:id,status:'captured',providerReference:'PRIVATE',amount_minor:11900},error:null});
  const result=await requestBuyerOrders({baseUrl:'http://localhost',orderId:id,fetchImpl:async(url,request)=>s.read(new URL(url).search,request.headers)});
  assert.deepEqual(result.payment,{state:'recorded',orderId:id,status:'captured'});
  assert.deepEqual(s.calls.at(-1),{table:'vetit_buyer_payment_status',args:{p_order_id:id}});
  assert.equal(JSON.stringify(result).includes('PRIVATE'),false);
});
test('missing RPC, foreign or malformed records do not block legitimate order detail or imply successful payment',async()=>{
  for(const result of [new Error('private SQL'),{error:{message:'SQL'}},{data:{state:'not_found'}},{data:{state:'recorded',orderId:other,status:'captured'}},{data:{state:'recorded',orderId:id,status:'paid'}},null]){
    const s=setup(detailRows(),'authenticated',readRecordedPaymentStatus,result);
    const response=await s.read('?orderId='+id),body=await response.json();
    assert.equal(response.status,200);assert.deepEqual(body.payment,{state:'unavailable'});
    assert.equal(JSON.stringify(body).includes('private SQL'),false);
  }
});
test('recorded payment copy distinguishes authorised, captured, ambiguous and absent states without inferring full or partial refund',()=>{
  for(const language of ['en','hi','ja','ta']){
    assert.equal(recordedPaymentCopy(undefined,language),null);
    const states=['pending','authorized','captured','failed','refunded','cancelled'].map(status=>recordedPaymentCopy({state:'recorded',orderId:id,status},language).status);
    assert.equal(new Set(states).size,6);
    assert.notEqual(recordedPaymentCopy({state:'review_required',orderId:id},language).status,states[2]);
    assert.notEqual(recordedPaymentCopy({state:'not_recorded',orderId:id},language).status,states[2]);
  }
  assert.match(recordedPaymentCopy({state:'recorded',orderId:id,status:'captured'},'ja').note,/not a live payment check/);
  assert.deepEqual(normalizeRecordedPaymentStatus({state:'recorded',orderId:other,status:'captured'},id),{state:'unavailable'});
});
test('web and both native order workspaces receive the same conservative payment projection',async()=>{
  const baseUrl='http://localhost:4321';
  for(const platform of ['web','ios','android']){
    const states=[],session={snapshot:()=>({userId:other}),getSession:async()=>({userId:other,accessToken:'synthetic-token'}),subscribe:()=>()=>{}};
    const handler=setup(detailRows(),'authenticated',readRecordedPaymentStatus,{data:{state:'review_required',orderId:id},error:null});
    const render=s=>states.push(s);
    const read=options=>requestBuyerOrders({...options,baseUrl,fetchImpl:async(url,request)=>handler.read(new URL(url).search,request.headers)});
    const host=platform==='web'?createWebBuyerOrders({getIdentity:async()=>({userId:other}),read,render}):createNativeBuyerOrders({session,apiBaseUrl:baseUrl,testApiOrigin:baseUrl,read,render});
    try{await host.load({orderId:id});assert.deepEqual(states.at(-1).detail.payment,{state:'review_required',orderId:id});host.clear();assert.equal(states.at(-1).detail,null);}finally{host.dispose();}
  }
});

test('optional item return projection is loaded only for the verified owned order and checked against exact order items',async()=>{
 const itemId=item.id,returnRows={state:'available',orderId:id,rows:[{orderItemId:itemId,recordedDeliveredQuantity:1,request:null}]};
 let calls=0;
 const make=rows=>{
  const results=[{data:order,error:null},{data:[item],error:null},{data:[],error:null}];
  const supabase={from(){const value=results.shift();const q={then(resolve,reject){return Promise.resolve(value).then(resolve,reject);}};for(const f of ['select','eq','maybeSingle','order','limit'])q[f]=()=>q;return q;}};
  return createBuyerOrderHistoryHandler({authenticate:async()=>({state:'authenticated',supabase,user:{id:other}}),readReturnIntakes:async({auth,orderId})=>{calls++;assert.equal(orderId,id);assert.equal(auth.user.id,other);return rows;}});
 };
 const url=new URL('http://localhost/api/buyer/orders?orderId='+id);
 const fetchImpl=async()=>make(returnRows)({request:new Request(url),cookies:{},url});
 const result=await requestBuyerOrders({baseUrl:'http://localhost',orderId:id,fetchImpl});assert.deepEqual(result.returns,returnRows);assert.equal(calls,1);
 const malformed=await make({...returnRows,rows:[{...returnRows.rows[0],recordedDeliveredQuantity:999}]})({request:new Request(url),cookies:{},url});assert.deepEqual((await malformed.json()).returns,{state:'unavailable'});
 const wrong=await make(returnRows)({request:new Request(url,{headers:{'x-vetit-expected-user':id}}),cookies:{},url});assert.equal(wrong.status,401);assert.equal(calls,2);
});
