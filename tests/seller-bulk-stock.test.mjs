import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {bulkStockEnabled,normalizeBulkStock,prepareBulkStock,normalizeBulkReceipt,bulkStockResponse,requestBulkStock,requestNativeBulkStock} from '../src/lib/seller/bulk-stock.js';
import {stockHealthResponse,normalizeStockHealthPage} from '../src/lib/seller/stock-health.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {mountNativeComponent} from './native-component-harness.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),actor=id(1),other=id(2),origin='https://test.example.invalid',updated='2026-12-26T10:00:00.123456Z',next='2026-12-26T10:00:00.123457Z';
const row={id:id(3),businessId:id(8),variantId:id(9),title:'Pet food',sku:'PET-01',businessName:'Seller',location:null,onHand:8,reserved:6,unreserved:2,threshold:3,status:'low',updatedAt:updated};
const rows=[row,{...row,id:id(4),sku:'PET-02',location:'Store 2',onHand:10,reserved:0,unreserved:10,threshold:10}];
const values={[id(3)]:'12',[id(4)]:'5'},command=prepareBulkStock(rows,values,actor);
const receipt={state:'updated',actorId:actor,receipts:command.rows.map(r=>({stockId:r.stockId,businessId:r.businessId,productVariantId:r.productVariantId,stockLocation:r.stockLocation,quantityOnHand:r.quantityOnHand,quantityReserved:r.expectedReserved,updatedAt:next}))};
test('all exact Test gates are required; review skips blank and unchanged and rejects invalid or reserved stock changes',()=>{
 assert.equal(bulkStockEnabled(TEST_SUPABASE_ORIGIN,'true','true','true'),true);
 for(const args of [[origin,'true','true','true'],[TEST_SUPABASE_ORIGIN,'false','true','true'],[TEST_SUPABASE_ORIGIN,'true','false','true'],[TEST_SUPABASE_ORIGIN,'true','true',undefined]])assert.equal(bulkStockEnabled(...args),false);
 assert.deepEqual(command.rows.map(r=>r.quantityOnHand),[12,5]);
 assert.equal(prepareBulkStock(rows,{[id(3)]:'8',[id(4)]:'6'},actor).rows.length,1);
 for(const value of [{},{[id(3)]:'5'},{[id(3)]:'-1'},{[id(3)]:'10000001'},{[id(3)]:'8'},{[id(99)]:'2'},{[id(3)]:'12',[id(4)]:'1e3'}])assert.throws(()=>prepareBulkStock(rows,value,actor));
 for(const input of [{...command,confirmed:false},{...command,expectedActorId:other},{...command,rows:[command.rows[0],command.rows[0]]},{...command,rows:[{...command.rows[0],extra:1}]},{...command,rows:Array.from({length:26},()=>command.rows[0])},{...command,rows:[{...command.rows[0],expectedActorId:other}]}])assert.throws(()=>normalizeBulkStock(input));
});
test('exact actor and complete unique receipts; any stale or tampered row invalidates confirmation',()=>{
 assert.deepEqual(normalizeBulkReceipt(receipt,command),receipt);
 assert.equal(normalizeBulkReceipt({...receipt,receipts:[...receipt.receipts].reverse()},command).receipts.length,2);
 for(const bad of [{...receipt,actorId:other},{...receipt,receipts:receipt.receipts.slice(0,1)},{...receipt,receipts:[receipt.receipts[0],receipt.receipts[0]]},...['quantityReserved','quantityOnHand','updatedAt','businessId','stockLocation'].map(k=>({...receipt,receipts:[receipt.receipts[0],{...receipt.receipts[1],[k]:null}]}))])assert.throws(()=>normalizeBulkReceipt(bad,command));
});
test('API rejects unsafe requests before one single transactional RPC; unknown result never claims success',async()=>{
 const auth={state:'authenticated',user:{id:actor}},headers={'x-vetit-expected-user':actor,'content-type':'application/json',authorization:'Bearer synthetic.header.signature'};
 let calls=0;const invoke=async args=>{calls++;assert.deepEqual(args,{p_commands:command.rows});return {data:receipt,error:null};};
 const req=(body=command,h=headers,suffix='')=>new Request(origin+'/api/seller/stock-batch'+suffix,{method:'POST',headers:h,body:JSON.stringify(body)});
 assert.equal((await bulkStockResponse(req(),auth,false,invoke)).status,404);
 for(const [r,a,status] of [[req(),{state:'unauthenticated'},401],[req(command,{...headers,'x-vetit-expected-user':other}),auth,401],[req(command,headers,'?actorId='+actor),auth,400],[req(command,{...headers,'sec-fetch-site':'cross-site'}),auth,403],[req({...command,confirmed:false}),auth,400],[req('x'.repeat(25000)),auth,413],[req({...command,rows:command.rows.map(r=>({...r,expectedActorId:other})),expectedActorId:other}),auth,401]])assert.equal((await bulkStockResponse(r,a,true,invoke)).status,status);
 assert.equal(calls,0);
 const response=await bulkStockResponse(req(),auth,true,invoke);assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'private, no-store');assert.deepEqual((await response.json()).data,receipt);assert.equal(calls,1);
 assert.equal((await bulkStockResponse(req(),auth,true,async()=>({error:{code:'40001'}}))).status,409);
 assert.equal((await bulkStockResponse(req(),auth,true,async()=>({data:{...receipt,receipts:[]}}))).status,503);
});
test('stock-health server advertises batch capability only when enabled, never from upstream payload',async()=>{
 const q={view:'attention',after:null},page={state:'available',actorId:actor,view:q.view,rows,nextAfter:null,batchEnabled:true};
 const req=new Request(origin+'/api/seller/stock-health',{headers:{'x-vetit-expected-user':actor}}),auth={state:'authenticated',user:{id:actor}},invoke=async()=>({data:page,error:null});
 for(const enabled of [true,false]){const r=await stockHealthResponse(req,auth,true,invoke,enabled);const p=normalizeStockHealthPage((await r.json()).data,q,actor);assert.equal(p.batchEnabled,enabled?true:undefined);}
});
test('native batch uses signed Test origin and current actor; no retries or success after identity changes',async()=>{
 let current=actor,calls=0;const session={snapshot:()=>({userId:current}),getSession:async()=>({userId:current,accessToken:'synthetic'})};
 const options={session,apiBaseUrl:origin,testApiOrigin:origin,fetchImpl:async(url,opts)=>{calls++;assert.equal(url,origin+'/api/seller/stock-batch');assert.equal(opts.headers.authorization,'Bearer synthetic');assert.equal(opts.headers['x-vetit-expected-user'],actor);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');return Response.json({apiVersion:1,data:receipt});}};
 assert.deepEqual(await requestNativeBulkStock(command,options),receipt);
 await assert.rejects(()=>requestNativeBulkStock(command,{...options,apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online'}));
 await assert.rejects(()=>requestNativeBulkStock(command,{...options,fetchImpl:async()=>{calls++;current=other;return Response.json({apiVersion:1,data:receipt});}}));
 await assert.rejects(()=>requestNativeBulkStock(command,options));assert.equal(calls,2);
 let failedCalls=0;await assert.rejects(()=>requestBulkStock(command,{baseUrl:origin,fetchImpl:async()=>{failedCalls++;return Response.json({}, {status:409});}}));assert.equal(failedCalls,1);
});
for(const OS of ['ios','android'])test('actual native bulk editor requires explicit review then one confirmation '+OS,()=>{
 let sent=[];const ui=mountNativeComponent('NativeBulkStock.tsx','NativeBulkStock',{rows,actorId:actor,language:'en',onConfirm:c=>sent.push(c)},{},{Platform:{OS}});
 ui.button('Bulk adjust stock').props.onPress();ui.render();ui.input('New on-hand quantity · Pet food · PET-01 · Seller · Default location','5');ui.button('Review stock changes').props.onPress();ui.render();assert.match(ui.text(),/Enter at least one/);assert.equal(sent.length,0);
 ui.input('New on-hand quantity · Pet food · PET-01 · Seller · Default location','12');ui.input('New on-hand quantity · Pet food · PET-02 · Seller · Store 2','5');
 ui.button('Review stock changes').props.onPress();ui.render();assert.match(ui.text(),/8.*12/);assert.equal(sent.length,0);
 const confirm=ui.button('Apply all stock changes').props.onPress;confirm();confirm();ui.render();assert.deepEqual(sent,[command]);ui.unmount();
});
test('web and native screens gate reviewed transaction; SQL delegates to locked stock adjustment, no partial handler',()=>{
 const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
 assert.match(read('src/pages/seller/stock-health.astro'),/bulkStockEnabled.*<BulkStockAdjustment/);
 const web=read('src/components/seller/BulkStockAdjustment.astro');assert.match(web,/prepareBulkStock/);assert.match(web,/apply.addEventListener/);assert.match(web,/requestBulkStock\(reviewed/);assert.match(web,/pagehide/);
 const native=read('mobile/src/NativeStockHealth.tsx');assert.match(native,/visible.batchEnabled/);assert.match(native,/requestNativeBulkStock/);
 const sql=read('supabase/test-project/seller-bulk-stock.proposal.sql');assert.match(sql,/security invoker/);assert.match(sql,/adjust_reviewed_seller_inventory/);assert.match(sql,/order by \(value->>'productVariantId'\)::uuid/);assert.doesNotMatch(sql,/exception\s+when/i);
});
