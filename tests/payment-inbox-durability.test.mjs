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
function database(path,initialize=true,clock={value:1000}){
 const db=new DatabaseSync(path);db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
 if(initialize)db.exec(schema.replace(/^do \$guard\$.*$/gm,'').replace(/^create schema .*;$/gm,'').replace(/^revoke .*;$/gm,'').replace(/^alter table .* enable row level security;$/gm,'').replaceAll('vetit_payments.',''));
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
   if(sql.includes('extract(epoch from clock_timestamp())'))return {rows:[{now_ms:clock.value}]};
   const sqlite=sql.replaceAll('vetit_payments.','').replace(/ for update(?: skip locked)?/gi,'');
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
