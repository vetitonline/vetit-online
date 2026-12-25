import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createTestPaymentExpiry} from '../src/lib/payments/payment-aware-expiry.server.js';

const holdAttempt='a0000000-0000-4000-8000-000000000001',buyerId='b0000000-0000-4000-8000-000000000001';
const key={holdAttempt,buyerId},accountId='acc_Synthetic';
const reviewed={state:'payable_reviewed',holdState:'active',holdAttempt,buyerId,marketCode:'IN',currency:'INR',checkoutDigest:'a'.repeat(64),subtotalMinor:1000,deliveryMinor:100,taxMinor:50,totalMinor:1150,expiresAtMs:9999999999999};
const row=(released=0,queued=0,backlog=false,review_pending=queued>0)=>({released,queued,backlog,review_pending});
function fixture({rows=[row()],target={name:'vetit_payment_inbox_scratch',host:'127.0.0.1'},commitFailure=false,review=reviewed,invalidIntent=false}={}){
 const commands=[],releases=[];let prepared=false,sequence=0,connected=0,readClient;
 const pool={async connect(){connected++;let pending=false;const client={
  async query(sql,params){commands.push({sql,params});
   if(sql.startsWith('select current_database'))return{rows:[target]};
   if(sql==='commit'){if(commitFailure)throw Error('private connection error');if(pending)prepared=true;return{rows:[]};}
   if(sql.includes('prepare_checkout_intent')){assert.equal(client,readClient);assert.deepEqual(params,[holdAttempt,buyerId,reviewed.checkoutDigest,reviewed.totalMinor,reviewed.expiresAtMs,accountId]);pending=true;return{rows:[{created:invalidIntent?'true':!prepared}]};}
   if(sql.includes('drain_payment_aware_expiries'))return{rows:[rows[Math.min(sequence++,rows.length-1)]]};
   return{rows:[]};
  },release(discard){releases.push(discard);}
 };return client;}};
 const adapter=createTestPaymentExpiry({enabled:true,environment:'test',databaseMode:'disposable-test',accountId,pool,readLockedCheckout:async(client,k)=>{readClient=client;assert.deepEqual(k,key);return review;}});
 return{adapter,commands,releases,pool,connections:()=>connected};
}

test('disabled and wrong or remote database configurations do not mutate',async()=>{
 const disabled=createTestPaymentExpiry({pool:{connect:()=>assert.fail()}});
 assert.equal((await disabled.prepareIntent(key)).state,'disabled');
 assert.equal((await disabled.runCycle()).state,'disabled');
 assert.throws(()=>createTestPaymentExpiry({enabled:true,environment:'production',databaseMode:'disposable-test',pool:{connect(){}}}));
 for(const target of [{name:'other',host:'127.0.0.1'},{name:'vetit_payment_inbox_scratch',host:'8.8.8.8'},{name:'vetit_payment_inbox_scratch',host:null}]){
  const f=fixture({target});assert.equal((await f.adapter.runCycle()).reason,'not_disposable_loopback_database');assert.equal(f.commands.length,1);assert.deepEqual(f.releases,[true]);
 }
});
test('intent creation needs exact transaction-bound payable review; repeat is recovery only',async()=>{
 const f=fixture();
 assert.deepEqual(await f.adapter.prepareIntent(key),{state:'intent_recorded',receipt:'vt_'+holdAttempt.replaceAll('-','')});
 assert.deepEqual(await f.adapter.prepareIntent(key),{state:'recovery_only'});
 assert.equal(f.commands.filter(x=>x.sql==='commit').length,2);
 assert.equal((await f.adapter.prepareIntent({holdAttempt:'invalid',buyerId})).reason,'invalid_intent');
 for(const review of [null,{...reviewed,buyerId:holdAttempt},{...reviewed,totalMinor:1},{...reviewed,holdState:'consumed'},{...reviewed,checkoutDigest:'bad'}]){
  const bad=fixture({review});const r=await bad.adapter.prepareIntent(key);
  assert.equal(r.reason,'payable_review_unavailable');assert.ok(bad.commands.some(x=>x.sql==='rollback'));
  assert.ok(!bad.commands.some(x=>x.sql.includes('prepare_checkout_intent')));
 }
});
test('uncertain intent and malformed receipt never authorize provider creation',async()=>{
 for(const [options,state] of [[{commitFailure:true},'uncertain'],[{invalidIntent:true},'attention_required']]){
  const f=fixture(options);const r=await f.adapter.prepareIntent(key);assert.equal(r.state,state);assert.doesNotMatch(JSON.stringify(r),/private connection|intent_recorded/);
 }
});
test('bounded worker drains only aggregate receipts and distinguishes persistent reviews',async()=>{
 const f=fixture({rows:[row(25,25,true,true),row(2,1,false,true)]});
 assert.deepEqual(await f.adapter.runCycle(),{state:'review_required',released:27,queued:26,batches:2,reviewPending:true});
 assert.equal(f.commands.filter(x=>x.sql==='commit').length,2);
 assert.deepEqual(await fixture({rows:[row(2)]}).adapter.runCycle(),{state:'drained',released:2,queued:0,batches:1,reviewPending:false});
});
test('worker stops on no progress or four-batch cap; locked backlog is not drained',async()=>{
 const locked=fixture({rows:[row(0,0,true,false)]});assert.equal((await locked.adapter.runCycle()).state,'bounded');assert.equal(locked.connections(),1);
 const backlog=fixture({rows:[row(25,25,true,true)]});const r=await backlog.adapter.runCycle();assert.equal(r.state,'bounded');assert.equal(r.released,100);assert.equal(r.queued,100);assert.equal(backlog.connections(),4);
});
test('invalid or ambiguous expiry receipts roll back and do not count uncertain stock',async()=>{
 for(const receipt of [row(26),row(-1),row(1,1,false,false),{...row(),review_pending:'false'}]){
  const f=fixture({rows:[receipt]});const r=await f.adapter.runCycle();assert.equal(r.state,'attention_required');assert.equal(r.released,0);assert.ok(f.commands.some(x=>x.sql==='rollback'));
 }
 const f=fixture({rows:[row(1,1,false,true)],commitFailure:true});
 const r=await f.adapter.runCycle();assert.equal(r.state,'uncertain');assert.equal(r.released,0);assert.equal(r.queued,0);assert.equal(f.connections(),1);assert.deepEqual(f.releases,[true]);
});
test('overlapping cycles share one execution and report already queued review without duplicate writes',async()=>{
 const f=fixture({rows:[row(0,0,false,true)]});
 const a=f.adapter.runCycle(),b=f.adapter.runCycle();assert.equal(a,b);assert.equal((await a).state,'review_required');assert.equal(f.connections(),1);
});
test('SQL fixture requires protected intent before binding, guards all release paths and leaves reviews private',()=>{
 const sql=readFileSync(new URL('../docs/offline/payment-aware-expiry.sql',import.meta.url),'utf8');
 assert.match(sql,/current_database\(\) <> 'vetit_payment_inbox_scratch'/);
 assert.match(sql,/host\(inet_server_addr\(\)\) is distinct from '127.0.0.1'/);
 assert.match(sql,/payment_intent_guard before insert or update or delete/);
 assert.match(sql,/payment_binding_guard before insert or update or delete/);
 assert.match(sql,/i.checkout_digest=new.checkout_digest and i.total_minor=new.total_minor and i.payable_expires_ms=new.hold_expires_ms/);
 assert.match(sql,/payment_protected_hold_guard before update or delete/);
 assert.match(sql,/Payment-aware expiry drain required/);
 assert.equal((sql.match(/limit 25 for update of hold skip locked/g)||[]).length,2);
 assert.match(sql,/on conflict\(hold_attempt\) do nothing/);
 assert.match(sql,/provider_order_unconfirmed/);
 assert.match(sql,/recorded_capture_without_order/);
 assert.match(sql,/enable row level security/);
 assert.doesNotMatch(sql,/grant\s+(?:execute|select|all)|create extension|cron\.schedule/i);
});
