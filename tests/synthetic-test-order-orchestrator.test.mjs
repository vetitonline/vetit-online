import test from 'node:test';
import assert from 'node:assert/strict';
import {createSyntheticTestOrderOrchestrator} from '../src/lib/payments/synthetic-test-order-orchestrator.server.js';
import {createTestPaymentExpiry} from '../src/lib/payments/payment-aware-expiry.server.js';
import {testOrderReceipt} from '../src/lib/payments/order-receipt.server.js';
const key={holdAttempt:'a0000000-0000-4000-8000-000000000001',buyerId:'b0000000-0000-4000-8000-000000000001',checkoutDigest:'a'.repeat(64),manifestDigest:'b'.repeat(64)};
const cfg={enabled:true,databaseMode:'disposable-test',environment:'test',providerMode:'synthetic-test',accountId:'acc_Synthetic'};
const receipt=testOrderReceipt(key.holdAttempt),order={id:'order_Synthetic',provider:'razorpay',environment:'test',accountId:cfg.accountId,receipt,currency:'INR',amountMinor:1150,paidMinor:0,dueMinor:1150,attempts:0,status:'created'};
function fixture({accepted=key.manifestDigest,commitFailure=false,markerOverride={},ack={id:order.id},observed={state:'candidate',order},createFailure=false,bindingFailure=false,slow=false}={}){
 let prepared=false,creates=0,reads=0,binds=0,marks=0,committed=false,locked;
 const pool={async connect(){return {async query(sql){
  if(sql.startsWith('select current_database'))return {rows:[{name:'vetit_payment_inbox_scratch',host:'127.0.0.1'}]};
  if(sql.includes('prepare_checkout_intent')){marks++;const created=!prepared;prepared=true;return {rows:[{created}]};}
  if(sql==='commit'){if(commitFailure)throw Error('unknown commit');committed=true;}
  return {rows:[]};
 },release(){}};}};
 const intents=createTestPaymentExpiry({...cfg,pool,readLockedCheckout:async(client)=>{locked=client;return {...key,state:'payable_reviewed',holdState:'active',marketCode:'IN',currency:'INR',subtotalMinor:1000,deliveryMinor:100,taxMinor:50,totalMinor:1150,expiresAtMs:Date.now()+100000};},returnPolicyAcceptance:{verifyCurrent:async(client,r)=>{assert.equal(client,locked);assert.equal(r.checkoutDigest,key.checkoutDigest);return accepted;}}});
 const adapter=createSyntheticTestOrderOrchestrator({...cfg,timeoutMs:20,intents:{prepareAcceptedIntent:async k=>({...await intents.prepareAcceptedIntent(k),...markerOverride})},createOrder:async(request,signal)=>{
  assert.equal(committed,true);creates++;assert.deepEqual(request,{receipt,currency:'INR',amountMinor:1150});
  if(slow){await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));return ack;}
  if(createFailure)throw Error('lost acknowledgement');return ack;
 },lookup:{orderByReceipt:async r=>{reads++;assert.equal(r,receipt);return observed;}},binding:{bind:async input=>{binds++;assert.deepEqual(input,{holdAttempt:key.holdAttempt,buyerId:key.buyerId,providerOrder:order});if(bindingFailure)throw Error('binding unavailable');return {state:'bound',providerOrderId:order.id};}}});
 return {adapter,intents,counts:()=>[marks,creates,reads,binds]};
}
test('default off, live configuration rejected and incomplete command does nothing',async()=>{
 assert.deepEqual(await createSyntheticTestOrderOrchestrator().start(key),{state:'disabled'});
 assert.throws(()=>createSyntheticTestOrderOrchestrator({...cfg,environment:'live'}));
 const f=fixture();assert.equal((await f.adapter.start({...key,amountMinor:1})).state,'unavailable');assert.deepEqual(f.counts(),[0,0,0,0]);
});
test('only fresh confirmed acceptance creates once, independently observes then binds',async()=>{
 const f=fixture();assert.deepEqual(await f.adapter.start(key),{state:'bound_test_order',providerOrderId:order.id});
 assert.equal((await f.adapter.start(key)).state,'recovery_required');assert.deepEqual(f.counts(),[2,1,1,1]);
});
test('wrong manifest or checkout and missing policy do not mark or call provider',async()=>{
 for(const k of [{...key,checkoutDigest:'c'.repeat(64)},{...key,manifestDigest:'c'.repeat(64)}]){
  const f=fixture();assert.equal((await f.adapter.start(k)).state,'unavailable');assert.deepEqual(f.counts(),[0,0,0,0]);
 }
 const f=fixture({accepted:null});assert.equal((await f.adapter.start(key)).state,'unavailable');assert.deepEqual(f.counts(),[0,0,0,0]);
});
test('uncertain commit and inconsistent marker do not create',async()=>{
 for(const options of [{commitFailure:true},{markerOverride:{accountId:'acc_Other'}}]){
  const f=fixture(options);assert.equal((await f.adapter.start(key)).state,'recovery_required');assert.deepEqual(f.counts(),[1,0,0,0]);
 }
});
test('lost response or timeout never repeats creation or binds',async()=>{
 for(const options of [{createFailure:true},{slow:true},{ack:{id:'untrusted'}}]){
  const f=fixture(options);assert.equal((await f.adapter.start(key)).state,'recovery_required');assert.equal((await f.adapter.start(key)).state,'recovery_required');assert.deepEqual(f.counts(),[2,1,0,0]);
 }
});
test('ambiguous, mismatched or already-paid independent observations never bind',async()=>{
 for(const observed of [{state:'ambiguous'},...[{id:'order_Other'},{accountId:'acc_Other'},{amountMinor:1,dueMinor:1},{status:'paid',paidMinor:1150,dueMinor:0,attempts:1},{receipt:'vt_wrong'}].map(p=>({state:'candidate',order:{...order,...p}}))]){
  const f=fixture({observed});assert.equal((await f.adapter.start(key)).state,'recovery_required');assert.deepEqual(f.counts(),[1,1,1,0]);
 }
});
test('binding failure leaves a recovery-only marker; no second provider call',async()=>{
 const f=fixture({bindingFailure:true});assert.equal((await f.adapter.start(key)).state,'recovery_required');assert.equal((await f.adapter.start(key)).state,'recovery_required');assert.deepEqual(f.counts(),[2,1,1,1]);
});
