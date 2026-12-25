import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHmac} from 'node:crypto';
import {createPostgresTestPaymentInbox} from '../src/lib/payments/payment-inbox-postgres.server.js';
import {acceptRazorpayTestEvent} from '../src/lib/payments/webhook-intake.server.js';
import {assessRecordedRazorpayEvent} from '../src/lib/payments/payment-event-worker.server.js';
const schema=readFileSync(new URL('../docs/offline/payment-event-inbox.sql',import.meta.url),'utf8');
const accountId='acc_TestMerchant01',scope={provider:'razorpay',environment:'test',accountId};
const config={enabled:true,databaseMode:'disposable-test',environment:'test',accountId};
const secret='synthetic-not-a-real-webhook-secret',webhook={environment:'test',accountId,secret};
const paymentId='pay_Test01',providerOrderId='order_Test01';
const fixture=(eventId='evt_1',amount=150000,account=accountId)=>{
 const rawBody=Buffer.from(JSON.stringify({entity:'event',account_id:account,event:'payment.captured',created_at:1797840000,payload:{payment:{entity:{entity:'payment',id:paymentId,order_id:providerOrderId,amount,currency:'INR',status:'captured',captured:true,email:'not-stored@example.invalid'}}}}));
 return {rawBody,eventId,signature:createHmac('sha256',secret).update(rawBody).digest('hex')};
};
/** Actual file-backed SQLite transaction/constraint rehearsal, not PostgreSQL.
 * Only dialect changes: schema qualification/privileges, BEGIN IMMEDIATE and
 * no row locks, and a controllable stand-in for the DB clock. The adapter's
 * parameterized inserts/selects/updates run against a real on-disk DB. */
function database(path,initialize=true,clock={value:1000},extraSchema=''){
 const db=new DatabaseSync(path);db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
 if(initialize)db.exec((schema+'\n'+extraSchema).replace(/^do \$guard\$.*$/gm,'').replace(/^create schema .*;$/gm,'').replace(/^revoke .*;$/gm,'').replace(/^alter table .* enable row level security;$/gm,'').replaceAll('vetit_payments.','').replaceAll('vetit_stock.','').replaceAll('public.',''));
 let queue=Promise.resolve(),failCommit=false,disconnectAfterCommit=false;
 const pool={async connect(){
  let release;const prior=queue;queue=new Promise(r=>{release=r;});await prior;
  return {async query(sql,params=[]){
   if(sql==='begin isolation level read committed'){db.exec('BEGIN IMMEDIATE');return {rows:[]};}
   if(sql==='commit'){
    if(failCommit){failCommit=false;throw Error('injected precommit failure');}
    db.exec('COMMIT');
    if(disconnectAfterCommit){disconnectAfterCommit=false;throw Error('injected lost commit acknowledgement');}
    return {rows:[]};
   }
   if(sql==='rollback'){db.exec('ROLLBACK');return {rows:[]};}
   if(sql==='select current_database() as database_name, host(inet_server_addr()) as host')return {rows:[{database_name:clock.databaseName??'vetit_payment_inbox_scratch',host:clock.databaseHost??'127.0.0.1'}]};
   if(sql==='select current_database() as database_name')return {rows:[{database_name:clock.databaseName??'vetit_payment_inbox_scratch'}]};
   if(sql.includes('extract(epoch from clock_timestamp())'))return {rows:[{now_ms:clock.value}]};
   const sqlite=sql.replaceAll('vetit_payments.','').replaceAll('vetit_stock.','').replaceAll('public.','').replace(/ for update(?: skip locked)?/gi,'').replaceAll('clock_timestamp()','CURRENT_TIMESTAMP');
   const stmt=db.prepare(sqlite),bindings=Object.fromEntries(params.map((v,i)=>['$'+(i+1),v]));
   return {rows:params.length?stmt.all(bindings):stmt.all()};
  },release(){release();}};
 }};
 return {db,pool,clock,advance(ms){clock.value+=ms;},fail(){failCommit=true;},loseAck(){disconnectAfterCommit=true;},close(){db.close();}};
}
function temp(t){
 const dir=mkdtempSync(join(tmpdir(),'vetit-inbox-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return join(dir,'test.db');
}
const adapter=db=>createPostgresTestPaymentInbox({...config,pool:db.pool});
const accept=(inbox,delivery=fixture(),cfg=webhook)=>acceptRazorpayTestEvent({configuration:cfg,delivery,inbox});
const count=(db,table)=>db.prepare('select count(*) n from '+table).get().n;
const candidate={decision:'capture_candidate',providerPaymentId:paymentId,providerOrderId,amountMinor:150000,currency:'INR'};

test('file-backed canonical record and all delivery ID aliases persist after close/reopen',async t=>{
 const path=temp(t);let d=database(path),inbox=adapter(d);
 assert.equal((await accept(inbox)).state,'stored');
 assert.equal((await accept(inbox,fixture('evt_alias'))).state,'duplicate');
 assert.equal(count(d.db,'events'),1);assert.equal(count(d.db,'deliveries'),2);
 assert.ok(!JSON.stringify(d.db.prepare('select * from events').all()).includes('not-stored@example.invalid'));d.close();
 d=database(path,false);inbox=adapter(d);
 assert.equal((await accept(inbox)).state,'duplicate');
 assert.equal((await accept(inbox,fixture('evt_alias'))).state,'duplicate');
 await assert.rejects(accept(inbox,fixture('evt_alias',999)));
 assert.equal(count(d.db,'events'),1);assert.equal(count(d.db,'deliveries'),2);d.close();
});
test('distinct signed body with reused ID rolls back canonical insert; different event ID can be recorded',async t=>{
 const d=database(temp(t)),inbox=adapter(d);
 await accept(inbox);
 await assert.rejects(accept(inbox,fixture('evt_1',123)));
 assert.equal(count(d.db,'events'),1);assert.equal(count(d.db,'deliveries'),1);
 assert.equal((await accept(inbox,fixture('evt_2',123))).state,'stored');
 assert.equal(count(d.db,'events'),2);d.close();
});
test('commit failure returns no acknowledgement; transaction rolls back; lost commit ack deduplicates retry',async t=>{
 const path=temp(t),d=database(path),inbox=adapter(d);
 d.fail();await assert.rejects(accept(inbox));assert.equal(count(d.db,'events'),0);assert.equal(count(d.db,'deliveries'),0);
 d.loseAck();await assert.rejects(accept(inbox));assert.equal(count(d.db,'events'),1);
 assert.equal((await accept(inbox)).state,'duplicate');d.close();
});
test('Test-only configuration, account scope and foreign-key constraints reject unintended input',async t=>{
 const d=database(temp(t)),inbox=adapter(d);
 for(const opts of [{enabled:false},{databaseMode:'production'},{environment:'live'}])assert.throws(()=>createPostgresTestPaymentInbox({...config,pool:d.pool,...opts}));
 await assert.rejects(accept(inbox,fixture('evt_other',150000,'acc_Other'),{...webhook,accountId:'acc_Other'}));
 assert.equal(count(d.db,'events'),0);
 assert.throws(()=>d.db.prepare("insert into deliveries values('razorpay','test',?,'evt_x',?)").run(accountId,'0'.repeat(64)));
 d.close();
});
test('only one claim per canonical event; stale lease cannot finish or retry after reassignment',async t=>{
 const d=database(temp(t)),inbox=adapter(d);
 await Promise.all([accept(inbox),accept(inbox),accept(inbox,fixture('evt_alias'))]);
 const claims=await Promise.all([inbox.claim(),inbox.claim()]);
 const old=claims.find(Boolean);assert.equal(claims.filter(Boolean).length,1);assert.equal(old.attempt,1);
 d.advance(60_001);
 const next=await inbox.claim();assert.equal(next.attempt,2);assert.notEqual(next.token,old.token);
 await assert.rejects(inbox.finish(old,candidate));await assert.rejects(inbox.retry(old));
 assert.deepEqual(await inbox.finish(next,candidate),{state:'assessed',decision:'capture_candidate'});
 assert.equal(await inbox.claim(),null);
 assert.deepEqual({...d.db.prepare('select work_state,decision,attempt_count from events').get()},{work_state:'assessed',decision:'capture_candidate',attempt_count:2});
 d.close();
});
test('retry delays, caps attempts and makes final failure visible without automatic reprocessing',async t=>{
 const d=database(temp(t)),inbox=adapter(d);await accept(inbox);
 for(let attempt=1;attempt<=8;attempt++){
  const job=await inbox.claim();assert.equal(job.attempt,attempt);
  const result=await inbox.retry(job);assert.equal(result.state,attempt===8?'exhausted':'pending');
  assert.equal(await inbox.claim(),null);d.advance(300_001);
 }
 assert.equal(await inbox.claim(),null);assert.equal(d.db.prepare('select work_state from events').get().work_state,'exhausted');d.close();
});
test('abandoned final lease is exhausted after expiry, even without a surviving worker',async t=>{
 const d=database(temp(t)),inbox=adapter(d);await accept(inbox);
 for(let attempt=1;attempt<=8;attempt++){assert.equal((await inbox.claim()).attempt,attempt);d.advance(60_001);}
 assert.equal(await inbox.claim(),null);assert.equal(d.db.prepare('select work_state from events').get().work_state,'exhausted');d.close();
});
test('decisions match the recorded payment and only known reasons can be persisted',async t=>{
 const d=database(temp(t)),inbox=adapter(d);await accept(inbox);const claim=await inbox.claim();
 for(const result of [{...candidate,amountMinor:1},{...candidate,providerPaymentId:'pay_Other'},{decision:'manual_review',reason:'private untrusted provider message'},{decision:'refund_candidate',providerPaymentId:paymentId,providerRefundId:'rfnd_Other',amountMinor:150000,currency:'INR'}])await assert.rejects(inbox.finish(claim,result));
 assert.equal(d.db.prepare('select work_state from events').get().work_state,'leased');
 assert.deepEqual(await inbox.finish(claim,{decision:'manual_review',reason:'provider_mismatch'}),{state:'assessed',decision:'manual_review'});
 d.close();
});
test('existing verified event worker can assess a durable claim without any order writes',async t=>{
 const d=database(temp(t)),inbox=adapter(d);await accept(inbox);const claim=await inbox.claim();
 const decision=await assessRecordedRazorpayEvent({event:claim.event,nowMs:d.clock.value,
  readOrder:async key=>{assert.deepEqual(key,{...scope,providerOrderId});return {...scope,providerOrderId,marketCode:'IN',currency:'INR',totalMinor:150000,paymentState:'pending',orderState:'pending',reservationState:'active',reservationExpiresAtMs:5000};},
  lookup:{payment:async id=>{assert.equal(id,paymentId);return {...scope,id,orderId:providerOrderId,currency:'INR',amountMinor:150000,amountRefundedMinor:0,status:'captured',captured:true};}}});
 assert.deepEqual(decision,candidate);await inbox.finish(claim,decision);
 assert.equal(d.db.prepare('select decision from events').get().decision,'capture_candidate');
 assert.deepEqual(d.db.prepare("select name from sqlite_master where type='table' order by name").all().map(x=>x.name),['deliveries','events']);d.close();
});

test('single-job runner records a retry on transient lookup failure, then assesses exactly once',async t=>{
 const {runOnePaymentInboxAssessment}=await import('../src/lib/payments/payment-inbox-runner.server.js');
 const d=database(temp(t)),inbox=adapter(d);await accept(inbox);
 assert.deepEqual(await runOnePaymentInboxAssessment({inbox,readOrder:async()=>{throw Error('transient unavailable');}}),{state:'pending'});
 assert.deepEqual(await runOnePaymentInboxAssessment({inbox,readOrder:async()=>null}),{state:'idle'});
 d.advance(2001);
 assert.deepEqual(await runOnePaymentInboxAssessment({inbox,readOrder:async()=>null}),{state:'assessed',decision:'manual_review'});
 assert.deepEqual(await runOnePaymentInboxAssessment({inbox,readOrder:async()=>null}),{state:'idle'});
 d.close();
});

const {createTestCheckoutBinding}=await import('../src/lib/payments/payment-checkout-binding.server.js');
const bindingSchema=readFileSync(new URL('../docs/offline/payment-checkout-bindings.sql',import.meta.url),'utf8');
const holdAttempt='11111111-1111-1111-1111-111111111111',buyerId='22222222-2222-2222-2222-222222222222';
const snapshot={state:'payable_reviewed',marketCode:'IN',currency:'INR',holdAttempt,buyerId,holdState:'active',
 checkoutDigest:'a'.repeat(64),subtotalMinor:140000,deliveryMinor:8000,taxMinor:2000,totalMinor:150000,expiresAtMs:5000};
const providerOrder={...scope,id:providerOrderId,status:'created',currency:'INR',amountMinor:150000,paidMinor:0,dueMinor:150000,attempts:0,receipt:'vt_'+holdAttempt.replaceAll('-','')};
const verifiedPayment={...scope,id:paymentId,orderId:providerOrderId,currency:'INR',amountMinor:150000,amountRefundedMinor:0,status:'captured',captured:true};
function bindingFixture(t){
 const path=temp(t),d=database(path,true,{value:1000},bindingSchema),inbox=adapter(d);
 let current={...snapshot},payment={...verifiedPayment},lookups=0;
 const opts={...config,pool:d.pool,readLockedCheckout:async(client,key)=>{assert.ok(client.query);return key.holdAttempt===current.holdAttempt&&key.buyerId===current.buyerId?current:null;},
  lookup:{payment:async id=>{assert.equal(id,paymentId);lookups++;return payment;}}};
 const ledger=createTestCheckoutBinding(opts);
 const bind=(overrides={})=>ledger.bind({holdAttempt,buyerId,providerOrder,...overrides});
 async function assess(){
  await accept(inbox);const claim=await inbox.claim();
  const result=await assessRecordedRazorpayEvent({event:claim.event,readOrder:ledger.readOrder,lookup:opts.lookup,nowMs:d.clock.value});
  await inbox.finish(claim,result);return {digest:claim.event.bodyDigest,result};
 }
 t.after(()=>d.close());
 return {d,path,inbox,ledger,opts,bind,assess,setCheckout:v=>{current={...snapshot,...v};},setPayment:v=>{payment={...verifiedPayment,...v};},lookups:()=>lookups};
}
test('binding is Test-only, requires a reviewed payable checkout, checks exact buyer and all final charges',async t=>{
 const f=bindingFixture(t);
 for(const opts of [{enabled:false},{environment:'live'},{databaseMode:'production'},{readLockedCheckout:null}])assert.throws(()=>createTestCheckoutBinding({...f.opts,...opts}));
 for(const changes of [{state:'quote_only'},{deliveryMinor:null},{taxMinor:null},{totalMinor:140000},{holdState:'released'},{expiresAtMs:1000},{checkoutDigest:'not-a-digest'}]){
  f.setCheckout(changes);await assert.rejects(f.bind());
 }
 f.setCheckout({});
 await assert.rejects(f.bind({buyerId:'33333333-3333-3333-3333-333333333333'}));
 for(const changes of [{amountMinor:140000},{accountId:'acc_Other'},{environment:'live'},{status:'paid'},{receipt:'vt_'+'f'.repeat(32)},{paidMinor:1},{attempts:1},{dueMinor:1}])await assert.rejects(f.bind({providerOrder:{...providerOrder,...changes}}));
 assert.equal(count(f.d.db,'checkout_bindings'),0);
 assert.equal((await f.bind()).state,'bound');assert.equal((await f.bind()).state,'already_bound');
 assert.equal(count(f.d.db,'checkout_bindings'),1);
});
test('an expired locked payable reader gives late payment assessment recovery context, not an inbox failure',async t=>{
 const {PayableCheckoutError}=await import('../src/lib/commerce/payable-checkout.server.js');
 const f=bindingFixture(t);await f.bind();
 const ledger=createTestCheckoutBinding({...f.opts,readLockedCheckout:async()=>{throw new PayableCheckoutError('hold_unavailable');}});
 await accept(f.inbox);const claim=await f.inbox.claim();
 const decision=await assessRecordedRazorpayEvent({event:claim.event,readOrder:ledger.readOrder,lookup:f.opts.lookup,nowMs:6000});
 assert.deepEqual(decision,{decision:'manual_review',reason:'order_or_reservation_unavailable'});
 await f.inbox.finish(claim,decision);assert.equal(count(f.d.db,'capture_evidence'),0);
 const broken=createTestCheckoutBinding({...f.opts,readLockedCheckout:async()=>{throw Error('database unavailable');}});
 await assert.rejects(broken.readOrder({...scope,providerOrderId}),/database unavailable/);
});
test('a hold cannot be rebound to another provider order or changed checkout snapshot',async t=>{
 const f=bindingFixture(t);await f.bind();
 await assert.rejects(f.bind({providerOrder:{...providerOrder,id:'order_Another'}}));
 f.setCheckout({checkoutDigest:'b'.repeat(64)});await assert.rejects(f.bind());
 assert.equal(count(f.d.db,'checkout_bindings'),1);
 const r=await f.ledger.readOrder({...scope,providerOrderId});assert.equal(r.reservationState,'unavailable');
 assert.equal(await f.ledger.readOrder({...scope,accountId:'acc_Other',providerOrderId}),null);
});
test('durable inbox and binding record one capture evidence row, never an order; duplicate retries converge',async t=>{
 const f=bindingFixture(t);await f.bind();
 const {digest,result}=await f.assess();assert.equal(result.decision,'capture_candidate');
 assert.equal(count(f.d.db,'capture_evidence'),0);
 const states=await Promise.all([f.ledger.recordCapture(digest),f.ledger.recordCapture(digest)]);
 assert.deepEqual(states.map(r=>r.state).sort(),['already_recorded','capture_recorded_pending_order']);
 assert.equal(count(f.d.db,'capture_evidence'),1);
 assert.equal(f.d.db.prepare('select amount_minor from capture_evidence').get().amount_minor,150000);
 assert.equal((await f.ledger.readOrder({...scope,providerOrderId})).capturedPaymentId,paymentId);
 assert.equal(f.d.db.prepare("select count(*) n from sqlite_master where type='table' and name in ('orders','inventory_levels')").get().n,0);
 assert.ok(f.lookups()>=3);
});
test('a candidate does not apply after hold expires, checkout changes, or provider reports a refund',async t=>{
 const f=bindingFixture(t);await f.bind();const {digest}=await f.assess();
 f.setCheckout({checkoutDigest:'b'.repeat(64)});assert.equal((await f.ledger.recordCapture(digest)).state,'manual_review');
 f.setCheckout({});f.setPayment({amountRefundedMinor:1});assert.equal((await f.ledger.recordCapture(digest)).reason,'payment_already_refunded');
 f.setPayment({amountMinor:149999});assert.equal((await f.ledger.recordCapture(digest)).reason,'provider_mismatch');
 f.setPayment({});f.d.advance(4000);assert.equal((await f.ledger.recordCapture(digest)).reason,'order_or_reservation_unavailable');
 assert.equal(count(f.d.db,'capture_evidence'),0);
});
test('pending, unknown, or manual-review events cannot become capture evidence',async t=>{
 const f=bindingFixture(t);await f.bind();await accept(f.inbox);const bodyDigest=f.d.db.prepare("select body_digest from events").get().body_digest;
 assert.equal((await f.ledger.recordCapture(bodyDigest)).reason,'not_assessed_capture');
 assert.equal((await f.ledger.recordCapture('0'.repeat(64))).reason,'not_assessed_capture');
 await f.inbox.finish(await f.inbox.claim(),{decision:'manual_review',reason:'provider_mismatch'});
 assert.equal((await f.ledger.recordCapture(bodyDigest)).reason,'not_assessed_capture');
 assert.equal(f.lookups(),0);assert.equal(count(f.d.db,'capture_evidence'),0);
});
test('capture evidence rollback and lost commit acknowledgement can be safely retried',async t=>{
 const f=bindingFixture(t);await f.bind();const {digest}=await f.assess();
 // Fail the recording transaction, not its preceding read transaction.
 let action='fail';
 const ledger=createTestCheckoutBinding({...f.opts,lookup:{payment:async()=>{if(action==='fail')f.d.fail();if(action==='lost')f.d.loseAck();return verifiedPayment;}}});
 await assert.rejects(ledger.recordCapture(digest));assert.equal(count(f.d.db,'capture_evidence'),0);
 action='lost';await assert.rejects(ledger.recordCapture(digest));assert.equal(count(f.d.db,'capture_evidence'),1);
 action='none';assert.equal((await ledger.recordCapture(digest)).state,'already_recorded');
});

test('even an enabled adapter rejects a pool targeting the wrong database name',async t=>{
 const f=bindingFixture(t);f.d.clock.databaseName='unexpected_database';
 await assert.rejects(f.bind());assert.equal(count(f.d.db,'checkout_bindings'),0);
});
test('SQL constraints enforce exact binding amount and prevent unbound or duplicate capture identifiers',async t=>{
 const f=bindingFixture(t);await f.bind();const {digest}=await f.assess();await f.ledger.recordCapture(digest);
 const insert=f.d.db.prepare('insert into capture_evidence values(?,?,?,?,?,?,?,?)');
 assert.throws(()=>insert.run('razorpay','test',accountId,'order_Unbound','pay_Other',digest,150000,1000));
 const other='33333333-3333-3333-3333-333333333333';
 f.setCheckout({holdAttempt:other});await f.bind({holdAttempt:other,providerOrder:{...providerOrder,id:'order_Other',receipt:'vt_'+other.replaceAll('-','')}});
 assert.throws(()=>insert.run('razorpay','test',accountId,'order_Other','pay_Other',digest,1,1000));
 assert.throws(()=>insert.run('razorpay','test',accountId,'order_Other',paymentId,digest,150000,1000));
 assert.equal(count(f.d.db,'capture_evidence'),1);
});

test('calculated server checkout binds to an actual inbox candidate and rejects a changed charge quote',async t=>{
 const {preparePayableChargeRequest,finalizePayableCheckout}=await import('../src/lib/commerce/payable-checkout.server.js');
 const f=bindingFixture(t);
 const addressId='44444444-4444-4444-4444-444444444444',revision='2026-12-22T10:00:00.123456Z';
 const sku='55555555-5555-5555-5555-555555555555',seller='66666666-6666-6666-6666-666666666666';
 const input={environment:'test',secret:Buffer.alloc(32,7),nowMs:f.d.clock.value,buyerId,selection:{id:addressId,revision},
  hold:{attempt:holdAttempt,buyer:buyerId,expiresAtMs:6000,releasedAt:null,consumedOrderId:null,acceptedQuote:{
   [sku]:{listing:'77777777-7777-7777-7777-777777777777',variant:'88888888-8888-8888-8888-888888888888',seller,qty:2,unitPaise:70000}}},
  address:{id:addressId,ownerId:buyerId,updatedAt:revision,countryCode:'IN',recipientName:'Synthetic Buyer',
   addressLine1:'Synthetic Test Street',city:'Chennai',stateRegion:'Tamil Nadu',postalCode:'600001'}};
 const request=preparePayableChargeRequest(input);
 const quote={state:'charges_reviewed',environment:'test',marketCode:'IN',currency:'INR',requestDigest:request.requestDigest,
  quoteId:'synthetic-charge-1',policyVersion:'test-policy',expiresAtMs:5000,
  delivery:[{sellerId:seller,serviceable:true,amountBasis:'all_in',amountMinor:8000}],
  tax:[{inventoryId:sku,treatment:'additional',additionalTaxMinor:2000}]};
 let currentQuote=quote;
 const ledger=createTestCheckoutBinding({...f.opts,readLockedCheckout:async(client,key)=>{
  assert.ok(client.query);assert.deepEqual(key,{holdAttempt,buyerId});
  return finalizePayableCheckout({...input,nowMs:f.d.clock.value},currentQuote);
 }});
 await ledger.bind({holdAttempt,buyerId,providerOrder});
 const stored=f.d.db.prepare('select subtotal_minor,delivery_minor,tax_minor,total_minor,hold_expires_ms from checkout_bindings').get();
 assert.deepEqual({...stored},{subtotal_minor:140000,delivery_minor:8000,tax_minor:2000,total_minor:150000,hold_expires_ms:5000});
 await accept(f.inbox);const claim=await f.inbox.claim();
 const decision=await assessRecordedRazorpayEvent({event:claim.event,readOrder:ledger.readOrder,lookup:f.opts.lookup,nowMs:f.d.clock.value});
 assert.equal(decision.decision,'capture_candidate');await f.inbox.finish(claim,decision);
 // Identical final amount but a new delivery/tax split must invalidate the binding.
 currentQuote={...quote,delivery:[{...quote.delivery[0],amountMinor:7000}],tax:[{...quote.tax[0],additionalTaxMinor:3000}]};
 assert.equal((await ledger.recordCapture(claim.event.bodyDigest)).reason,'order_or_reservation_unavailable');
 assert.equal(count(f.d.db,'capture_evidence'),0);
 currentQuote=quote;assert.equal((await ledger.recordCapture(claim.event.bodyDigest)).state,'capture_recorded_pending_order');
 assert.equal(count(f.d.db,'capture_evidence'),1);
});

// Minimal synthetic commerce baseline for the SQLite dialect rehearsal only.
// Schema columns and status names match the repository's commerce baseline;
// production policies/functions/constraints are not simulated by this fixture.
const orderSchema=readFileSync(new URL('../docs/offline/payment-order-receipts.sql',import.meta.url),'utf8');
const refundSchema=readFileSync(new URL('../docs/offline/payment-refund-ledger.sql',import.meta.url),'utf8');
const cancelSchema=readFileSync(new URL('../docs/offline/payment-cancellation-ledger.sql',import.meta.url),'utf8');
const returnSchema=readFileSync(new URL('../docs/offline/payment-return-ledger.sql',import.meta.url),'utf8');
const commerceFixture=`
-- Minimal synthetic projection of the isolated unconfirmed capture table.
-- PostgreSQL trigger, lock and signed-event insert guards run in real CI.
create table unconfirmed_capture_observations(provider text not null,environment text not null,account_id text not null,
 provider_order_id text not null,hold_attempt text not null,payment_id text not null,amount_minor integer not null,
 primary key(account_id,provider_order_id),unique(account_id,payment_id),unique(account_id,provider_order_id,amount_minor));
create table orders(id text primary key,customer_profile_id text not null,market_code text not null,order_status text not null,
 currency_code text not null,subtotal_minor integer not null,delivery_minor integer not null,tax_minor integer not null,total_minor integer not null,
 delivery_address_snapshot text not null,updated_at text,check(total_minor=subtotal_minor+delivery_minor+tax_minor));
create table authoritative_holds(attempt text primary key,buyer text not null,accepted_quote text not null,expires_at text not null,
 released_at text,consumed_order_id text unique references orders(id),check(released_at is null or consumed_order_id is null));
create table inventory_levels(id text primary key,business_id text not null,product_variant_id text not null,stock_location text,
 quantity_on_hand integer not null,quantity_reserved integer not null,updated_at text,
 check(quantity_on_hand>=0 and quantity_reserved>=0 and quantity_reserved<=quantity_on_hand));
create table order_items(id text primary key,order_id text not null references orders(id),listing_id text not null,business_id text not null,
 product_variant_id text not null,title_snapshot text not null,seller_sku_snapshot text not null,quantity integer not null,unit_price_minor integer not null,currency_code text not null);
create table inventory_movements(id text primary key,inventory_level_id text not null references inventory_levels(id),
 product_variant_id text not null,actor_profile_id text not null,related_order_item_id text not null references order_items(id),quantity_change integer not null,reason text not null);
create table payments(id text primary key,order_id text not null references orders(id),customer_profile_id text not null,
 provider text not null,provider_payment_reference text not null,status text not null,amount_minor integer not null,currency_code text not null,
 updated_at text,unique(provider,provider_payment_reference));
create table fulfilments(id text primary key,order_id text not null references orders(id),business_id text not null,status text not null,carrier text,tracking_reference text,shipped_at text,delivered_at text,updated_at text,unique(order_id,business_id));
create table fulfilment_items(id text primary key,fulfilment_id text not null references fulfilments(id) on delete cascade,order_item_id text not null references order_items(id),quantity_shipped integer not null check(quantity_shipped>0),unique(fulfilment_id,order_item_id));
create table fulfilment_events(id text primary key,fulfilment_id text not null references fulfilments(id),actor_profile_id text not null,previous_status text not null,new_status text not null);
`;
const uid=n=>String(n).padStart(8,'0')+'-0000-0000-0000-000000000000';
async function paidOrderFixture(t,{capture=true}={}){
 const {createPaidTestOrder}=await import('../src/lib/payments/paid-test-order.server.js');
 const {preparePayableChargeRequest,finalizePayableCheckout}=await import('../src/lib/commerce/payable-checkout.server.js');
 const d=database(temp(t),true,{value:1000},bindingSchema+'\n'+commerceFixture+'\n'+orderSchema+'\n'+refundSchema+'\n'+cancelSchema+'\n'+returnSchema),inbox=adapter(d);
 t.after(()=>d.close());
 const revision='2026-12-22T10:00:00.123456Z',addressId=uid(1);
 const input={environment:'test',secret:Buffer.alloc(32,7),buyerId,nowMs:d.clock.value,selection:{id:addressId,revision},
  hold:{attempt:holdAttempt,buyer:buyerId,expiresAtMs:6000,releasedAt:null,consumedOrderId:null,acceptedQuote:{
   [uid(10)]:{listing:uid(20),variant:uid(30),seller:uid(40),qty:2,unitPaise:50000},
   [uid(11)]:{listing:uid(21),variant:uid(31),seller:uid(41),qty:1,unitPaise:40000}}},
  address:{id:addressId,ownerId:buyerId,updatedAt:revision,countryCode:'IN',recipientName:'Synthetic Buyer',addressLine1:'Synthetic Test Street',
   city:'Chennai',stateRegion:'Tamil Nadu',postalCode:'600001'}};
 const request=preparePayableChargeRequest(input);
 const charges={state:'charges_reviewed',environment:'test',marketCode:'IN',currency:'INR',requestDigest:request.requestDigest,
  quoteId:'synthetic-charge-1',policyVersion:'test-policy',expiresAtMs:5000,
  delivery:request.sellerIds.map(sellerId=>({sellerId,serviceable:true,amountBasis:'all_in',amountMinor:4000})),
  tax:request.lines.map(l=>({inventoryId:l.inventoryId,treatment:'additional',additionalTaxMinor:1000}))};
 d.db.prepare('insert into authoritative_holds values(?,?,?,?,null,null)').run(holdAttempt,buyerId,JSON.stringify(input.hold.acceptedQuote),new Date(input.hold.expiresAtMs).toISOString());
 for(const l of request.lines)d.db.prepare('insert into inventory_levels values(?,?,?,null,10,?,null)').run(l.inventoryId,l.sellerId,l.variantId,l.quantity);
 let current={address:input.address,selection:input.selection,charges},provider={...verifiedPayment},
  catalogue=request.lines.map(l=>({...l,title:'Synthetic product',sellerSku:'SKU-'+l.inventoryId,eligible:true})),lookupAction=null;
 const lookup={payment:async id=>{assert.equal(id,paymentId);lookupAction?.();return provider;}};
 const binding=createTestCheckoutBinding({...config,pool:d.pool,lookup,readLockedCheckout:async()=>finalizePayableCheckout({...input,nowMs:d.clock.value},charges)});
 await binding.bind({holdAttempt,buyerId,providerOrder});
 if(capture){
  await accept(inbox);const claim=await inbox.claim();
  const result=await assessRecordedRazorpayEvent({event:claim.event,readOrder:binding.readOrder,lookup,nowMs:d.clock.value});
  assert.equal(result.decision,'capture_candidate');await inbox.finish(claim,result);
  assert.equal((await binding.recordCapture(claim.event.bodyDigest)).state,'capture_recorded_pending_order');
 }
 const opts={...config,pool:d.pool,secret:input.secret,lookup,
  readLockedReview:async(client,key)=>{assert.ok(client.query);assert.deepEqual(key,{holdAttempt,buyerId});return current;},
  readLockedCatalogue:async(client,lines)=>{assert.ok(client.query);assert.deepEqual(lines,request.lines);return catalogue;}};
 return {d,inbox,order:createPaidTestOrder(opts),opts,request,charges,input,
  setProvider:v=>{provider={...verifiedPayment,...v};},setReview:v=>{current={address:input.address,selection:input.selection,charges,...v};},
  setCatalogue:v=>{catalogue=v;},onLookup:v=>{lookupAction=v;}};
}
function noOrder(d){
 for(const table of ['orders','order_items','payments','fulfilments','fulfilment_items','inventory_movements','order_receipts'])assert.equal(count(d.db,table),0,table);
 assert.equal(d.db.prepare('select consumed_order_id from authoritative_holds').get().consumed_order_id,null);
}
test('one verified capture yields one complete Test order, stock decrement, ledger and fulfilment per seller',async t=>{
 const f=await paidOrderFixture(t);
 const results=await Promise.all([f.order.confirm(providerOrderId),f.order.confirm(providerOrderId)]);
 assert.deepEqual(results.map(r=>r.state).sort(),['already_confirmed','confirmed_test_order']);
 assert.equal(results[0].orderId,results[1].orderId);
 const order=f.d.db.prepare('select * from orders').get();
 assert.equal(order.id,results[0].orderId);assert.equal(order.order_status,'confirmed');assert.equal(order.total_minor,150000);
 assert.equal(order.subtotal_minor,140000);assert.equal(order.delivery_minor,8000);assert.equal(order.tax_minor,2000);
 assert.equal(JSON.parse(order.delivery_address_snapshot).revision,f.input.selection.revision);
 assert.equal(count(f.d.db,'order_items'),2);assert.equal(count(f.d.db,'inventory_movements'),2);
 assert.equal(count(f.d.db,'fulfilments'),2);assert.equal(count(f.d.db,'fulfilment_items'),2);assert.equal(count(f.d.db,'payments'),1);assert.equal(count(f.d.db,'order_receipts'),1);
 assert.equal(f.d.db.prepare('select amount_minor from payments').get().amount_minor,150000);
 assert.deepEqual(f.d.db.prepare('select quantity_on_hand,quantity_reserved from inventory_levels order by id').all().map(x=>({...x})),
  [{quantity_on_hand:8,quantity_reserved:0},{quantity_on_hand:9,quantity_reserved:0}]);
 assert.equal(f.d.db.prepare('select consumed_order_id from authoritative_holds').get().consumed_order_id,order.id);
 f.d.advance(10000);assert.equal((await f.order.confirm(providerOrderId)).orderId,order.id);
});
test('no recorded payment evidence means no order or stock mutation',async t=>{
 const f=await paidOrderFixture(t,{capture:false});
 assert.equal((await f.order.confirm(providerOrderId)).reason,'capture_not_recorded');noOrder(f.d);
});
test('expired charge/hold, released hold, changed address or provider refund fail closed',async t=>{
 const f=await paidOrderFixture(t);
 f.setProvider({amountRefundedMinor:1});assert.equal((await f.order.confirm(providerOrderId)).reason,'provider_payment_changed');
 f.setProvider({amountMinor:149999});assert.equal((await f.order.confirm(providerOrderId)).reason,'provider_payment_changed');f.setProvider({});
 f.setReview({address:{...f.input.address,addressLine1:'Changed Test Street'}});
 assert.equal((await f.order.confirm(providerOrderId)).reason,'checkout_unavailable');f.setReview({});
 f.d.db.prepare('update authoritative_holds set released_at=?').run('released');
 assert.equal((await f.order.confirm(providerOrderId)).reason,'hold_unavailable');
 f.d.db.exec('update authoritative_holds set released_at=null');
 f.d.advance(4000);assert.equal((await f.order.confirm(providerOrderId)).reason,'checkout_unavailable');noOrder(f.d);
});
test('catalogue change and a second-line stock failure never leave partial order or decrement first line',async t=>{
 const f=await paidOrderFixture(t);
 f.setCatalogue([]);assert.equal((await f.order.confirm(providerOrderId)).reason,'catalogue_changed');
 f.setCatalogue(f.request.lines.map(l=>({...l,title:'Product',sellerSku:'SKU',eligible:true})));
 f.d.db.prepare('update inventory_levels set quantity_reserved=0 where id=?').run(uid(11));
 await assert.rejects(f.order.confirm(providerOrderId));noOrder(f.d);
 assert.deepEqual({...f.d.db.prepare('select quantity_on_hand,quantity_reserved from inventory_levels where id=?').get(uid(10))},{quantity_on_hand:10,quantity_reserved:2});
 // Rehearsal restores only synthetic stock to exercise transaction retry.
 f.d.db.prepare('update inventory_levels set quantity_reserved=1 where id=?').run(uid(11));
 assert.equal((await f.order.confirm(providerOrderId)).state,'confirmed_test_order');
});
test('commit failure rolls back all commerce writes; lost acknowledgement returns same order on retry',async t=>{
 const f=await paidOrderFixture(t);f.onLookup(()=>f.d.fail());
 await assert.rejects(f.order.confirm(providerOrderId));noOrder(f.d);
 f.onLookup(()=>f.d.loseAck());await assert.rejects(f.order.confirm(providerOrderId));
 assert.equal(count(f.d.db,'orders'),1);const orderId=f.d.db.prepare('select id from orders').get().id;
 f.onLookup(()=>{throw Error('committed retry must not call provider again');});
 assert.deepEqual(await f.order.confirm(providerOrderId),{state:'already_confirmed',orderId});assert.equal(count(f.d.db,'payments'),1);
});
test('order adapter rejects production configuration and wrong database even if enabled',async t=>{
 const {createPaidTestOrder}=await import('../src/lib/payments/paid-test-order.server.js');const f=await paidOrderFixture(t);
 for(const opts of [{enabled:false},{environment:'live'},{databaseMode:'production'},{readLockedCatalogue:null}])assert.throws(()=>createPaidTestOrder({...f.opts,...opts}));
 f.d.clock.databaseName='wrong_database';await assert.rejects(f.order.confirm(providerOrderId));noOrder(f.d);
});

const {createTestRefundLedger}=await import('../src/lib/payments/test-refund-ledger.server.js');
function refundDelivery(refundId,amount,eventId='evt_'+refundId,status='processed'){
 const rawBody=Buffer.from(JSON.stringify({entity:'event',account_id:accountId,event:'refund.'+status,created_at:1797840000,
  payload:{refund:{entity:{entity:'refund',id:refundId,payment_id:paymentId,amount,currency:'INR',status:status==='created'?'pending':status}}}}));
 return {rawBody,eventId,signature:createHmac('sha256',secret).update(rawBody).digest('hex')};
}
async function refundFixture(t,{confirmed=true,capture=true}={}){
 const f=await paidOrderFixture(t,{capture});
 if(confirmed)assert.equal((await f.order.confirm(providerOrderId)).state,'confirmed_test_order');
 let payment={...verifiedPayment},refunds=new Map(),action=null;
 const lookup={payment:async id=>{assert.equal(id,paymentId);action?.();return payment;},
  refund:async (pay,id)=>{assert.equal(pay,paymentId);return refunds.get(id);}};
 const opts={...config,pool:f.d.pool,lookup},ledger=createTestRefundLedger(opts);
 const reserve=(requestId,amountMinor,reason=confirmed?'price_adjustment':'payment_recovery')=>ledger.reserve({providerOrderId,requestId,amountMinor,reason});
 const setRefund=(id,amountMinor,changes={})=>refunds.set(id,{...scope,id,paymentId,currency:'INR',amountMinor,status:'processed',...changes});
 async function assess(id,amount,eventId,status='processed'){
  await accept(f.inbox,refundDelivery(id,amount,eventId,status));const claim=await f.inbox.claim();
  const result=await assessRecordedRazorpayEvent({event:claim.event,readRefund:ledger.readRefund,lookup,nowMs:f.d.clock.value});
  await f.inbox.finish(claim,result);return {digest:claim.event.bodyDigest,result};
 }
 async function bind(requestId,refundId,amount){
  setRefund(refundId,amount);return ledger.bindProviderRefund({requestId,providerRefundId:refundId});
 }
 return {...f,ledger,opts,reserve,setRefund,assess,bind,setRefundPayment:v=>{payment={...verifiedPayment,...v};},onRefundPayment:v=>{action=v;}};
}
test('refund budget reserves pending amounts and rejects over-allocation or conflicting request replay',async t=>{
 const f=await refundFixture(t);
 assert.equal((await f.reserve(uid(70),100000)).state,'reserved');
 assert.equal((await f.reserve(uid(70),100000)).state,'already_reserved');
 await assert.rejects(f.reserve(uid(70),99999));
 const states=await Promise.all([f.reserve(uid(71),50000),f.reserve(uid(72),50000)]);
 assert.deepEqual(states.map(x=>x.state).sort(),['manual_review','reserved']);
 assert.equal(count(f.d.db,'refund_requests'),2);
 assert.equal(f.d.db.prepare('select sum(amount_minor) n from refund_requests').get().n,150000);
 assert.equal((await f.reserve(uid(73),1)).reason,'refund_budget_unavailable');
});
test('unknown, mismatched or reused provider refund ID cannot attach to another request',async t=>{
 const f=await refundFixture(t);
 await f.reserve(uid(70),50000);await f.reserve(uid(71),50000);
 f.setRefund('rfnd_One',49999);
 assert.equal((await f.ledger.bindProviderRefund({requestId:uid(70),providerRefundId:'rfnd_One'})).reason,'provider_refund_mismatch');
 f.setRefund('rfnd_One',50000,{accountId:'acc_Other'});
 assert.equal((await f.ledger.bindProviderRefund({requestId:uid(70),providerRefundId:'rfnd_One'})).reason,'provider_refund_mismatch');
 assert.equal((await f.bind(uid(70),'rfnd_One',50000)).state,'bound');
 assert.equal((await f.bind(uid(70),'rfnd_One',50000)).state,'already_bound');
 assert.equal((await f.bind(uid(71),'rfnd_One',50000)).reason,'refund_identifier_conflict');
 assert.equal((await f.bind(uid(99),'rfnd_Unknown',50000)).reason,'unknown_refund_request');
 assert.equal(await f.ledger.readRefund({...scope,accountId:'acc_Other',paymentId,providerRefundId:'rfnd_One'}),null);
});
test('partial then full refund ledger applies verified events once, leaves order and stock unchanged',async t=>{
 const f=await refundFixture(t);
 await f.reserve(uid(70),50000);await f.reserve(uid(71),100000);
 await f.bind(uid(70),'rfnd_One',50000);await f.bind(uid(71),'rfnd_Two',100000);
 const first=await f.assess('rfnd_One',50000);
 assert.equal(first.result.decision,'refund_candidate');f.setRefundPayment({amountRefundedMinor:50000});
 const a=await f.ledger.recordRefund(first.digest);
 assert.deepEqual(a,{state:'partial_refund_recorded',refundedMinor:50000,reconciliationRequired:false});
 assert.equal((await f.ledger.recordRefund(first.digest)).state,'already_recorded');
 assert.equal(f.d.db.prepare('select status from payments').get().status,'captured');
 const second=await f.assess('rfnd_Two',100000);
 assert.equal(second.result.decision,'refund_candidate');f.setRefundPayment({amountRefundedMinor:150000,status:'refunded'});
 const results=await Promise.all([f.ledger.recordRefund(second.digest),f.ledger.recordRefund(second.digest)]);
 assert.deepEqual(results.map(r=>r.state).sort(),['already_recorded','full_refund_recorded']);
 assert.equal(f.d.db.prepare('select status from payments').get().status,'refunded');
 assert.equal(f.d.db.prepare('select order_status from orders').get().order_status,'confirmed');
 assert.deepEqual(f.d.db.prepare('select status from fulfilments order by id').all().map(x=>x.status),['pending','pending']);
 assert.deepEqual(f.d.db.prepare('select quantity_on_hand from inventory_levels order by id').all().map(r=>r.quantity_on_hand),[8,9]);
 assert.equal(count(f.d.db,'inventory_movements'),2);
});
test('unknown/non-processed events or insufficient provider aggregate stay unrecorded',async t=>{
 const f=await refundFixture(t);
 const unknown=await f.assess('rfnd_Unknown',10000);
 assert.equal(unknown.result.reason,'unknown_refund');
 assert.equal((await f.ledger.recordRefund(unknown.digest)).reason,'not_assessed_refund');
 await f.reserve(uid(70),50000);await f.bind(uid(70),'rfnd_One',50000);
 const created=await f.assess('rfnd_One',50000,'evt_created','created');
 assert.equal(created.result.decision,'observe_only');assert.equal((await f.ledger.recordRefund(created.digest)).reason,'not_assessed_refund');
 const processed=await f.assess('rfnd_One',50000,'evt_processed');
 f.setRefundPayment({amountRefundedMinor:49999});
 assert.equal((await f.ledger.recordRefund(processed.digest)).reason,'provider_refund_total_mismatch');
 f.setRefundPayment({amountRefundedMinor:50000});f.setRefund('rfnd_One',50000,{status:'failed'});
 assert.equal((await f.ledger.recordRefund(processed.digest)).reason,'provider_mismatch');
 assert.equal(f.d.db.prepare('select state from refund_requests').get().state,'pending');
 f.setRefund('rfnd_One',50000);f.setRefundPayment({amountRefundedMinor:80000});
 assert.equal((await f.ledger.recordRefund(processed.digest)).reconciliationRequired,true);
 assert.equal(f.d.db.prepare('select provider_refunded_minor from refund_requests').get().provider_refunded_minor,80000);
});
test('full payment recovery reservation blocks order confirmation and records refund without inventing stock return',async t=>{
 const f=await refundFixture(t,{confirmed:false});
 assert.equal((await f.reserve(uid(70),50000)).reason,'refund_reason_or_order_state');
 assert.equal((await f.reserve(uid(70),150000,'customer_cancellation')).reason,'refund_reason_or_order_state');
 assert.equal((await f.reserve(uid(70),150000)).state,'reserved');
 assert.equal((await f.order.confirm(providerOrderId)).reason,'refund_recovery_reserved');
 await f.bind(uid(70),'rfnd_Recovery',150000);
 const event=await f.assess('rfnd_Recovery',150000);f.setRefundPayment({amountRefundedMinor:150000,status:'refunded'});
 assert.equal((await f.ledger.recordRefund(event.digest)).state,'full_refund_recorded');
 noOrder(f.d);
 assert.deepEqual(f.d.db.prepare('select quantity_reserved from inventory_levels order by id').all().map(x=>x.quantity_reserved),[2,1]);
 assert.equal((await f.order.confirm(providerOrderId)).reason,'refund_recovery_reserved');
});
test('full refund ledger and payment row rollback together; retry after lost acknowledgement is idempotent',async t=>{
 const f=await refundFixture(t);await f.reserve(uid(70),150000);await f.bind(uid(70),'rfnd_Full',150000);
 const event=await f.assess('rfnd_Full',150000);f.setRefundPayment({amountRefundedMinor:150000,status:'refunded'});
 f.onRefundPayment(()=>f.d.fail());await assert.rejects(f.ledger.recordRefund(event.digest));
 assert.equal(f.d.db.prepare('select state from refund_requests').get().state,'pending');
 assert.equal(f.d.db.prepare('select status from payments').get().status,'captured');
 f.onRefundPayment(()=>f.d.loseAck());await assert.rejects(f.ledger.recordRefund(event.digest));
 assert.equal(f.d.db.prepare('select state from refund_requests').get().state,'processed');
 assert.equal(f.d.db.prepare('select status from payments').get().status,'refunded');
 f.onRefundPayment(null);assert.equal((await f.ledger.recordRefund(event.digest)).state,'already_recorded');
});
test('refund adapter rejects live/wrong database and requires durable capture evidence',async t=>{
 const f=await refundFixture(t,{confirmed:false,capture:false});
 for(const changes of [{enabled:false},{environment:'live'},{databaseMode:'production'},{lookup:null}])assert.throws(()=>createTestRefundLedger({...f.opts,...changes}));
 assert.equal((await f.reserve(uid(70),150000)).reason,'capture_not_recorded');
 f.d.clock.databaseName='incorrect';await assert.rejects(f.reserve(uid(70),150000));f.d.clock.databaseName='vetit_payment_inbox_scratch';
 f.d.clock.databaseHost='10.0.0.1';await assert.rejects(f.reserve(uid(70),150000));assert.equal(count(f.d.db,'refund_requests'),0);
});

const {createTestCancellation}=await import('../src/lib/payments/test-cancellation.server.js');
async function cancellationFixture(t){
 const f=await refundFixture(t);
 const opts={...config,pool:f.d.pool},cancel=createTestCancellation(opts);
 const requestId=uid(80),actorId=uid(90);
 const freeze=(changes={})=>cancel.freeze({providerOrderId,requestId,actorId,...changes});
 const restore=(changes={})=>cancel.restore({providerOrderId,requestId,...changes});
 async function refund(){
  assert.equal((await f.reserve(requestId,150000,'customer_cancellation')).state,'reserved');
  await f.bind(requestId,'rfnd_Cancel',150000);
  const event=await f.assess('rfnd_Cancel',150000);
  f.setRefundPayment({amountRefundedMinor:150000,status:'refunded'});
  assert.equal((await f.ledger.recordRefund(event.digest)).state,'full_refund_recorded');
 }
 return {...f,cancel,opts,requestId,actorId,freeze,restore,refund};
}
const stockState=d=>d.db.prepare('select quantity_on_hand,quantity_reserved from inventory_levels order by id').all().map(r=>({...r}));
test('approved unshipped cancellation freezes all sellers and waits for verified full refund before restoring stock exactly once',async t=>{
 const f=await cancellationFixture(t);
 assert.equal((await f.reserve(f.requestId,150000,'customer_cancellation')).reason,'approved_cancellation_required');
 assert.equal((await f.restore()).reason,'no_approved_cancellation');
 const states=await Promise.all([f.freeze(),f.freeze()]);
 assert.deepEqual(states.map(r=>r.state).sort(),['already_frozen','cancelled_awaiting_refund']);
 assert.equal(f.d.db.prepare('select order_status from orders').get().order_status,'cancelled');
 assert.equal(f.d.db.prepare('select status from payments').get().status,'captured');
 assert.deepEqual(f.d.db.prepare('select status from fulfilments').all().map(x=>x.status),['cancelled','cancelled']);
 assert.equal(count(f.d.db,'fulfilment_events'),2);assert.equal(count(f.d.db,'inventory_movements'),2);
 assert.equal((await f.restore()).reason,'full_cancellation_refund_required');
 assert.equal((await f.reserve(uid(81),150000,'customer_cancellation')).reason,'approved_cancellation_required');
 assert.equal((await f.reserve(f.requestId,100000,'customer_cancellation')).reason,'approved_cancellation_required');
 assert.equal((await f.reserve(uid(81),150000,'return_approved')).reason,'approved_cancellation_required');
 assert.deepEqual(stockState(f.d),[{quantity_on_hand:8,quantity_reserved:0},{quantity_on_hand:9,quantity_reserved:0}]);
 await f.refund();
 const restored=await Promise.all([f.restore(),f.restore()]);
 assert.deepEqual(restored.map(r=>r.state).sort(),['already_restored','cancelled_refunded_stock_restored']);
 assert.deepEqual(stockState(f.d),[{quantity_on_hand:10,quantity_reserved:0},{quantity_on_hand:10,quantity_reserved:0}]);
 assert.equal(count(f.d.db,'inventory_movements'),4);assert.equal(count(f.d.db,'orders'),1);
 assert.equal(f.d.db.prepare('select status from payments').get().status,'refunded');
 assert.equal(f.d.db.prepare('select state from cancellation_requests').get().state,'restored');
 assert.equal((await f.freeze()).state,'already_restored');
});
test('any packed, shipped, delivered or previously cancelled seller fulfilment requires manual handling',async t=>{
 const f=await cancellationFixture(t);
 for(const status of ['packed','shipped','delivered','cancelled']){
  f.d.db.prepare('update fulfilments set status=? where business_id=?').run(status,uid(41));
  assert.equal((await f.freeze()).reason,'not_unshipped_cancellable');
  assert.equal(count(f.d.db,'cancellation_requests'),0);
 }
 f.d.db.prepare("update fulfilments set status='pending',tracking_reference='existing' where business_id=?").run(uid(41));
 assert.equal((await f.freeze()).reason,'not_unshipped_cancellable');
 assert.equal(f.d.db.prepare('select order_status from orders').get().order_status,'confirmed');
 assert.equal(count(f.d.db,'fulfilment_events'),0);assert.equal(count(f.d.db,'inventory_movements'),2);
});
test('unmatched original inventory movement, missing fulfilment or existing refund prevents freeze',async t=>{
 const f=await cancellationFixture(t);
 const movement=f.d.db.prepare('select id,quantity_change from inventory_movements order by inventory_level_id').get();
 f.d.db.prepare('update inventory_movements set quantity_change=-99 where id=?').run(movement.id);
 assert.equal((await f.freeze()).reason,'order_stock_mismatch');
 f.d.db.prepare('update inventory_movements set quantity_change=? where id=?').run(movement.quantity_change,movement.id);
 f.d.db.prepare('delete from fulfilments where business_id=?').run(uid(41));
 assert.equal((await f.freeze()).reason,'order_stock_mismatch');
 await f.reserve(uid(81),1000,'price_adjustment');
 assert.equal((await f.freeze()).reason,'not_unshipped_cancellable');
 assert.equal(count(f.d.db,'cancellation_requests'),0);
});
test('restoration failure on second seller rolls back first seller and does not release unrelated stock reservations',async t=>{
 const f=await cancellationFixture(t);await f.freeze();await f.refund();
 f.d.db.prepare('update inventory_levels set quantity_on_hand=10000000 where id=?').run(uid(11));
 f.d.db.prepare('update inventory_levels set quantity_reserved=3 where id=?').run(uid(10));
 await assert.rejects(f.restore());
 assert.deepEqual(stockState(f.d),[{quantity_on_hand:8,quantity_reserved:3},{quantity_on_hand:10000000,quantity_reserved:0}]);
 assert.equal(count(f.d.db,'inventory_movements'),2);assert.equal(f.d.db.prepare('select state from cancellation_requests').get().state,'awaiting_refund');
 f.d.db.prepare('update inventory_levels set quantity_on_hand=9 where id=?').run(uid(11));
 assert.equal((await f.restore()).state,'cancelled_refunded_stock_restored');
 assert.deepEqual(stockState(f.d),[{quantity_on_hand:10,quantity_reserved:3},{quantity_on_hand:10,quantity_reserved:0}]);
});
test('ambiguous commits cannot create another cancellation, refund or stock movement',async t=>{
 const f=await cancellationFixture(t);f.d.fail();await assert.rejects(f.freeze());
 assert.equal(f.d.db.prepare('select order_status from orders').get().order_status,'confirmed');assert.equal(count(f.d.db,'fulfilment_events'),0);
 f.d.loseAck();await assert.rejects(f.freeze());assert.equal((await f.freeze()).state,'already_frozen');
 await assert.rejects(f.freeze({requestId:uid(81)}));
 await assert.rejects(f.freeze({actorId:uid(91)}));
 await f.refund();
 f.d.loseAck();await assert.rejects(f.restore());assert.equal((await f.restore()).state,'already_restored');
 await assert.rejects(f.restore({requestId:uid(81)}));
 assert.equal(count(f.d.db,'inventory_movements'),4);assert.equal(count(f.d.db,'fulfilment_events'),2);
});
test('cancellation refuses live and wrong database configuration',async t=>{
 const f=await cancellationFixture(t);
 for(const opts of [{enabled:false},{environment:'live'},{databaseMode:'production'}])assert.throws(()=>createTestCancellation({...f.opts,...opts}));
 f.d.clock.databaseName='not_scratch';await assert.rejects(f.freeze());assert.equal(count(f.d.db,'cancellation_requests'),0);
});

const {createTestProductReturn}=await import('../src/lib/payments/test-product-return.server.js');
async function returnFixture(t){
 const f=await refundFixture(t);
 const line=f.d.db.prepare('select * from order_items where business_id=?').get(uid(40));
 const fulfilment=f.d.db.prepare('select id from fulfilments where business_id=?').get(uid(40));
 f.d.db.prepare("update fulfilments set status='delivered',shipped_at='shipped',delivered_at='delivered' where id=?").run(fulfilment.id);
 assert.equal(f.d.db.prepare('select quantity_shipped from fulfilment_items where fulfilment_id=? and order_item_id=?').get(fulfilment.id,line.id).quantity_shipped,line.quantity);
 let policy={classification:'sealed_nonregulated_goods',restockAllowed:true,revision:'synthetic-policy-v1'};
 const opts={...config,pool:f.d.pool,readLockedRestockPolicy:async(client,key)=>{assert.ok(client.query);assert.equal(key.orderItemId,line.id);return policy;}};
 const returns=createTestProductReturn(opts),key={providerOrderId,orderItemId:line.id,requestId:uid(80)};
 const approve=(changes={})=>returns.approve({...key,actorId:uid(90),quantity:1,refundMinor:50000,...changes});
 const inspect=(changes={})=>returns.inspect({...key,actorId:uid(92),inspectionId:uid(93),receivedQuantity:1,disposition:'restock',policyRevision:'synthetic-policy-v1',...changes});
 const complete=(changes={})=>returns.complete({...key,...changes});
 async function refund(requestId=key.requestId,refundId='rfnd_Return',amount=50000,aggregate=amount){
  assert.equal((await f.reserve(requestId,amount,'return_approved')).state,'reserved');
  await f.bind(requestId,refundId,amount);const event=await f.assess(refundId,amount);
  f.setRefundPayment({amountRefundedMinor:aggregate});assert.equal((await f.ledger.recordRefund(event.digest)).state,'partial_refund_recorded');
 }
 return {...f,returns,key,line,fulfilment,opts,approve,inspect,complete,refund,setPolicy:p=>{policy=p;}};
}
test('delivered item return requires exact approval, inspection and verified refund before stock restoration',async t=>{
 const f=await returnFixture(t);
 assert.equal((await f.reserve(f.key.requestId,50000,'return_approved')).reason,'inspected_return_required');
 assert.equal((await f.approve()).state,'return_approved');
 assert.equal((await f.approve()).state,'already_approved');
 assert.equal((await f.reserve(f.key.requestId,50000,'return_approved')).reason,'inspected_return_required');
 assert.equal((await f.complete()).reason,'inspection_and_refund_required');
 assert.equal((await f.inspect()).state,'return_inspected');
 assert.equal((await f.inspect()).state,'already_inspected');
 assert.equal((await f.complete()).reason,'inspection_and_refund_required');
 await f.refund();
 const results=await Promise.all([f.complete(),f.complete()]);
 assert.deepEqual(results.map(r=>r.state).sort(),['already_completed','returned_stock_restored']);
 assert.deepEqual(stockState(f.d),[{quantity_on_hand:9,quantity_reserved:0},{quantity_on_hand:9,quantity_reserved:0}]);
 assert.equal(count(f.d.db,'inventory_movements'),3);
 assert.equal(f.d.db.prepare('select status from payments').get().status,'captured');
 assert.equal(f.d.db.prepare('select status from fulfilments where id=?').get(f.fulfilment.id).status,'delivered');
});
test('return quantity is bounded by delivered allocations and approved monetary commitments',async t=>{
 const f=await returnFixture(t);
 assert.equal((await f.approve({quantity:3,refundMinor:1})).reason,'return_quantity_or_amount_unavailable');
 assert.equal((await f.approve({refundMinor:50001})).reason,'return_quantity_or_amount_unavailable');
 await f.approve();await assert.rejects(f.approve({refundMinor:1}));
 const states=await Promise.all([f.approve({requestId:uid(81)}),f.approve({requestId:uid(82)})]);
 assert.deepEqual(states.map(r=>r.state).sort(),['manual_review','return_approved']);
 assert.equal((await f.reserve(uid(83),50001,'price_adjustment')).reason,'refund_budget_unavailable');
 assert.equal((await f.reserve(f.key.requestId,1,'price_adjustment')).reason,'inspected_return_required');
});
test('missing delivery evidence and another seller allocation cannot authorize return',async t=>{
 const f=await returnFixture(t);
 f.d.db.prepare("update fulfilments set status='shipped' where id=?").run(f.fulfilment.id);
 assert.equal((await f.approve()).reason,'delivered_item_unavailable');
 f.d.db.prepare("update fulfilments set status='delivered',delivered_at=null where id=?").run(f.fulfilment.id);
 assert.equal((await f.approve()).reason,'delivered_item_unavailable');
 f.d.db.prepare("update fulfilments set delivered_at='delivered' where id=?").run(f.fulfilment.id);
 const other=f.d.db.prepare('select id from fulfilments where business_id=?').get(uid(41));
 f.d.db.prepare('update fulfilment_items set fulfilment_id=? where order_item_id=?').run(other.id,f.line.id);
 assert.equal((await f.approve()).reason,'delivered_item_unavailable');
 assert.equal(count(f.d.db,'return_requests'),0);
});
test('regulated, damaged or unknown-condition products cannot be automatically restocked',async t=>{
 const f=await returnFixture(t);await f.approve();
 for(const classification of ['live_animal','regulated_medicine','damaged','unknown']){
  f.setPolicy({classification,restockAllowed:true,revision:'synthetic-policy-v1'});
  assert.equal((await f.inspect()).reason,'restock_not_approved');
 }
 assert.equal((await f.inspect({receivedQuantity:2})).reason,'inspection_quantity_mismatch');
 assert.equal((await f.inspect({disposition:'no_restock'})).state,'return_inspected');
 await f.refund();assert.equal((await f.complete()).state,'returned_no_restock');
 assert.deepEqual(stockState(f.d),[{quantity_on_hand:8,quantity_reserved:0},{quantity_on_hand:9,quantity_reserved:0}]);
 assert.equal(count(f.d.db,'inventory_movements'),2);
});
test('partial returns on same line restore only inspected quantities and preserve unrelated reservations',async t=>{
 const f=await returnFixture(t);await f.approve();await f.inspect();await f.refund();await f.complete();
 const requestId=uid(81);
 assert.equal((await f.approve({requestId})).state,'return_approved');
 assert.equal((await f.inspect({requestId,inspectionId:uid(94)})).state,'return_inspected');
 await f.refund(requestId,'rfnd_Second',50000,100000);
 f.d.db.prepare('update inventory_levels set quantity_reserved=2 where id=?').run(uid(10));
 assert.equal((await f.complete({requestId})).state,'returned_stock_restored');
 assert.deepEqual(stockState(f.d),[{quantity_on_hand:10,quantity_reserved:2},{quantity_on_hand:9,quantity_reserved:0}]);
 assert.equal((await f.approve({requestId:uid(82)})).reason,'return_quantity_or_amount_unavailable');
});
test('changed restock policy and commit interruption prevent incorrect inventory reversal',async t=>{
 const f=await returnFixture(t);await f.approve();await f.inspect();await f.refund();
 f.setPolicy({classification:'sealed_nonregulated_goods',restockAllowed:false,revision:'synthetic-policy-v2'});
 assert.equal((await f.complete()).reason,'restock_not_approved');
 f.setPolicy({classification:'sealed_nonregulated_goods',restockAllowed:true,revision:'synthetic-policy-v1'});
 f.d.fail();await assert.rejects(f.complete());assert.equal(count(f.d.db,'inventory_movements'),2);
 assert.equal(f.d.db.prepare('select state from return_requests').get().state,'inspected');
 f.d.loseAck();await assert.rejects(f.complete());assert.equal((await f.complete()).state,'already_completed');assert.equal(count(f.d.db,'inventory_movements'),3);
});

test('paid order allocates exact quantities to each seller fulfilment; allocation failure rolls back all writes',async t=>{
 const f=await paidOrderFixture(t);
 f.d.db.exec("create trigger synthetic_allocation_failure before insert on fulfilment_items when new.quantity_shipped=1 begin select raise(abort,'allocation failure'); end;");
 await assert.rejects(f.order.confirm(providerOrderId));noOrder(f.d);
 assert.deepEqual(stockState(f.d),[{quantity_on_hand:10,quantity_reserved:2},{quantity_on_hand:10,quantity_reserved:1}]);
 f.d.db.exec('drop trigger synthetic_allocation_failure');
 await f.order.confirm(providerOrderId);
 const rows=f.d.db.prepare('select f.business_id seller,oi.business_id item_seller,fi.quantity_shipped allocated,oi.quantity quantity from fulfilment_items fi join fulfilments f on f.id=fi.fulfilment_id join order_items oi on oi.id=fi.order_item_id order by f.business_id').all();
 assert.equal(rows.length,2);assert.ok(rows.every(r=>r.seller===r.item_seller&&r.allocated===r.quantity));
 assert.deepEqual(rows.map(r=>r.allocated),[2,1]);
});

test('unconfirmed captured checkout shares the refund ledger but permits only one full recovery refund',async t=>{
 const f=await refundFixture(t,{confirmed:false,capture:false});
 // Synthetic local projection only; the real combined rehearsal verifies
 // observation and capture provenance, never creates an unconfirmed binding.
 f.d.db.exec('delete from checkout_bindings');
 f.d.db.prepare('insert into unconfirmed_capture_observations values(?,?,?,?,?,?,?)')
  .run('razorpay','test',accountId,providerOrderId,holdAttempt,paymentId,150000);
 const id=uid(92),other=uid(93),refundId='rfnd_Unconfirmed';
 assert.equal((await f.reserve(id,149999)).reason,'refund_reason_or_order_state');
 assert.equal((await f.reserve(id,150000,'price_adjustment')).reason,'refund_reason_or_order_state');
 assert.deepEqual((await Promise.all([f.reserve(id,150000),f.reserve(id,150000)])).map(x=>x.state).sort(),['already_reserved','reserved']);
 assert.equal((await f.reserve(other,150000)).reason,'refund_budget_unavailable');
 const row=f.d.db.prepare('select capture_kind,amount_minor,reason,state from refund_requests').get();
 assert.deepEqual({...row},{capture_kind:'unconfirmed',amount_minor:150000,reason:'payment_recovery',state:'reserved'});
 assert.equal((await f.bind(id,refundId,149999)).reason,'provider_refund_mismatch');
 assert.equal((await f.bind(id,refundId,150000)).state,'bound');
 const e=await f.assess(refundId,150000,'evt_unconfirmed_refund');
 assert.equal(e.result.decision,'refund_candidate');
 f.setRefundPayment({amountRefundedMinor:150000,status:'captured'});
 assert.equal((await f.ledger.recordRefund(e.digest)).reason,'provider_refund_total_mismatch');
 f.setRefundPayment({amountRefundedMinor:150000,status:'refunded'});
 assert.deepEqual(await f.ledger.recordRefund(e.digest),{state:'full_refund_recorded',refundedMinor:150000,reconciliationRequired:false});
 assert.equal((await f.ledger.recordRefund(e.digest)).state,'already_recorded');
 noOrder(f.d);
 assert.equal(count(f.d.db,'capture_evidence'),0);
 assert.equal(f.d.db.prepare('select released_at from authoritative_holds').get().released_at,null);
});
