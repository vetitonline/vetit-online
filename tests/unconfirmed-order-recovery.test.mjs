import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createTestUnconfirmedOrderRecovery} from '../src/lib/payments/unconfirmed-order-recovery.server.js';
import {createRazorpayTestLookup} from '../src/lib/payments/razorpay-lookup.server.js';
import {testOrderReceipt,isTestOrderReceipt,validOrderAmounts} from '../src/lib/payments/order-receipt.server.js';

const attempt='ab000000-0000-4000-8000-000000000001',receipt=testOrderReceipt(attempt),accountId='acc_Synthetic';
const config={enabled:true,environment:'test',databaseMode:'disposable-test',accountId};
const scope={provider:'razorpay',environment:'test',accountId};
const amount=105000,order={...scope,id:'order_One',receipt,currency:'INR',status:'created',amountMinor:amount,paidMinor:0,dueMinor:amount,attempts:0};
const candidate={state:'candidate',order};
const body={id:order.id,entity:'order',receipt,currency:'INR',status:'created',amount,amount_paid:0,amount_due:amount,attempts:0,notes:{private:'not projected'}};
const collection=items=>({entity:'collection',count:items.length,items});
const response=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
const credentials={...config,keyId:'rzp_test_Synthetic',keySecret:'synthetic-key'};
function reader(list,detail=body){
 const calls=[];
 const lookup=createRazorpayTestLookup({...credentials,fetchImpl:async(url,init)=>{
  calls.push(url);assert.equal(init.method,'GET');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');
  return response(url.includes('?')?list:detail);
 }});
 return {lookup,calls};
}
test('opaque receipt is deterministic, bounded and invalid attempts or receipt injection are rejected',async()=>{
 assert.equal(receipt,'vt_ab000000000040008000000000000001');assert.equal(receipt.length,35);assert.ok(isTestOrderReceipt(receipt));
 for(const invalid of ['../secret','VT_'+ 'f'.repeat(32),attempt.toUpperCase(),undefined])assert.throws(()=>testOrderReceipt(invalid));
 const f=reader(collection([]));await assert.rejects(f.lookup.orderByReceipt('arbitrary?count=100'));assert.equal(f.calls.length,0);
});
test('exact receipt requires collection and independent order GET; sensitive provider fields are not retained',async()=>{
 const f=reader(collection([body]));
 assert.deepEqual(await f.lookup.orderByReceipt(receipt),candidate);
 assert.deepEqual(f.calls,['https://api.razorpay.com/v1/orders?receipt='+receipt+'&count=2&skip=0','https://api.razorpay.com/v1/orders/'+order.id]);
});
test('missing or ambiguous receipt never triggers another provider lookup or creation',async()=>{
 for(const [items,state] of [[[],'not_observed'],[[{...body,receipt:receipt+'x'}],'ambiguous'],[[body,{...body,id:'order_Two'}],'ambiguous']]){
  const f=reader(collection(items));assert.deepEqual(await f.lookup.orderByReceipt(receipt),{state});assert.equal(f.calls.length,1);
 }
 for(const malformed of [{...collection([body]),count:2},collection([body,body,body]),{entity:'order',items:[body],count:1}]){
  const f=reader(malformed);await assert.rejects(f.lookup.orderByReceipt(receipt));assert.equal(f.calls.length,1);
 }
});
test('order identity and exact monetary state are verified independently; payment state can advance during lookup',async()=>{
 for(const detail of [{...body,id:'order_Other'},{...body,receipt:'vt_'+'f'.repeat(32)},{...body,amount:1,amount_due:1},{...body,amount_due:1},{...body,currency:'USD'},{...body,status:'paid'},{...body,amount_paid:1}]){
  const f=reader(collection([body]),detail);await assert.rejects(f.lookup.orderByReceipt(receipt));
 }
 const f=reader(collection([body]),{...body,status:'paid',amount_paid:amount,amount_due:0,attempts:1});
 const result=await f.lookup.orderByReceipt(receipt);assert.equal(result.order.status,'paid');assert.equal(result.order.paidMinor,amount);
 assert.equal(validOrderAmounts(result.order),true);
});
function fixture({target={name:'vetit_payment_inbox_scratch',host:'127.0.0.1'},lookupResult=candidate,snapshot={receipt,total_minor:String(amount)},changed=false,commitFailure=false,previous=null}={}){
 let active=false,lookups=0,reads=0,stored=previous,inserts=0,commits=0;
 const calls=[],released=[];
 const pool={async connect(){let pending=null;return {async query(sql,args){
  calls.push({sql,args});
  if(sql.startsWith('select current_database'))return {rows:[target]};
  if(sql.startsWith('begin')){assert.equal(active,false);active=true;}
  if(sql==='commit'){commits++;if(pending){stored=pending;pending=null;}active=false;if(commitFailure&&commits===2)throw Error('private error');return {rows:[]};}
  if(sql==='rollback'){active=false;pending=null;return{rows:[]};}
  if(sql.includes('from vetit_payments.checkout_intents i')){assert.deepEqual(args,[attempt,accountId]);reads++;return {rows:!snapshot||(changed&&reads>1)?[]:[snapshot]};}
  if(sql.startsWith('select attempt from'))return{rows:[{attempt}]};
  if(sql.includes('insert into vetit_payments.unconfirmed_order_observations')){inserts++;assert.deepEqual(args,[attempt,accountId,receipt,order.id,amount,0,amount,0,'created']);if(stored)return{rows:[]};pending={provider_order_id:order.id,account_id:accountId,receipt,amount_minor:amount};return{rows:[{hold_attempt:attempt}]};}
  if(sql.startsWith('select provider_order_id'))return{rows:stored?[stored]:[]};
  return{rows:[]};
 },release(discard){released.push(discard);}};}};
 const recovery=createTestUnconfirmedOrderRecovery({...config,pool,lookup:{orderByReceipt:async r=>{assert.equal(active,false);assert.equal(r,receipt);lookups++;if(lookupResult instanceof Error)throw lookupResult;return lookupResult;}}});
 return{recovery,calls,released,lookups:()=>lookups,inserts:()=>inserts,stored:()=>stored};
}
test('disabled, invalid, remote and unavailable intent are fail-closed before provider lookup',async()=>{
 assert.equal((await createTestUnconfirmedOrderRecovery().observe(attempt)).state,'disabled');
 assert.throws(()=>createTestUnconfirmedOrderRecovery({...config,environment:'live'}));
 const invalid=fixture();assert.equal((await invalid.recovery.observe('bad')).reason,'invalid_intent');assert.equal(invalid.calls.length,0);
 for(const options of [{target:{name:'other',host:'127.0.0.1'}},{target:{name:'vetit_payment_inbox_scratch',host:'8.8.8.8'}},{snapshot:null},{snapshot:{receipt:'bad',total_minor:amount}}]){
  const f=fixture(options);assert.equal((await f.recovery.observe(attempt)).state,'manual_review');assert.equal(f.lookups(),0);assert.equal(f.inserts(),0);
 }
});
test('unknown, ambiguous, mismatched and changed intents receive no evidence and no release instruction',async()=>{
 for(const options of [{lookupResult:{state:'not_observed'}},{lookupResult:{state:'ambiguous'}},{lookupResult:new Error('private')},{lookupResult:{state:'candidate',order:{...order,accountId:'acc_Other'}}},{lookupResult:{state:'candidate',order:{...order,amountMinor:1,dueMinor:1}}},{changed:true}]){
  const f=fixture(options);const result=await f.recovery.observe(attempt);assert.equal(result.state,'manual_review');assert.equal(f.inserts(),0);assert.equal(f.stored(),null);assert.doesNotMatch(JSON.stringify(result),/private|release|intent_recorded/);
 }
});
test('observation commits once, stays review-only on retry and conflicts never overwrite first evidence',async()=>{
 const f=fixture();assert.deepEqual(await f.recovery.observe(attempt),{state:'manual_review',reason:'order_observed_review_required'});
 assert.deepEqual(await f.recovery.observe(attempt),{state:'manual_review',reason:'order_already_observed_review_required'});
 assert.equal(f.stored().provider_order_id,order.id);
 const other={provider_order_id:'order_Other',account_id:accountId,receipt,amount_minor:amount};
 const conflict=fixture({previous:other});assert.equal((await conflict.recovery.observe(attempt)).reason,'conflicting_order_observation');assert.deepEqual(conflict.stored(),other);
 assert.ok(!f.calls.some(x=>/update vetit_stock|insert into vetit_payments.checkout_bindings|release_authoritative/.test(x.sql)));
});
test('lost commit acknowledgement is uncertain, not successful recovery',async()=>{
 const f=fixture({commitFailure:true});assert.deepEqual(await f.recovery.observe(attempt),{state:'uncertain',reason:'commit_not_confirmed'});
 assert.equal(f.stored().provider_order_id,order.id);assert.deepEqual(f.released,[false,true]);
});
test('private fixture rejects observing other intents, subsequent edits and binding of observed evidence',()=>{
 const sql=readFileSync(new URL('../docs/offline/payment-order-observation.sql',import.meta.url),'utf8');
 assert.match(sql,/current_database\(\) <> 'vetit_payment_inbox_scratch'/);assert.match(sql,/host\(inet_server_addr\(\)\) is distinct from '127.0.0.1'/);
 assert.match(sql,/enable row level security/);assert.match(sql,/revoke all on vetit_payments.unconfirmed_order_observations from public/);
 assert.match(sql,/for update/);assert.match(sql,/i.account_id=new.account_id/);assert.match(sql,/i.receipt=new.receipt/);
 assert.match(sql,/unique\(account_id,provider_order_id\)/);assert.match(sql,/before insert or update or delete/);assert.match(sql,/zz_reject_observed_order_binding/);assert.equal((sql.match(/pg_advisory_xact_lock/g)||[]).length,2);
 assert.doesNotMatch(sql,/grant\s+(execute|select|all)|update\s+vetit_stock|release_authoritative\(/i);
});
