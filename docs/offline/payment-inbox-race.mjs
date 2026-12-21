// The real PostgreSQL harness is intentionally not run by normal tests.
// Only a fresh local disposable database with this exact database name is allowed.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import {createPostgresTestPaymentInbox} from '../../src/lib/payments/payment-inbox-postgres.server.js';
import {acceptRazorpayTestEvent} from '../../src/lib/payments/webhook-intake.server.js';

const sql=readFileSync(new URL('./payment-event-inbox.sql',import.meta.url),'utf8');
const guard=sql.indexOf("current_database() <> 'vetit_payment_inbox_scratch'");
assert.ok(guard>=0&&guard<sql.indexOf('create schema vetit_payments;'));
assert.match(sql,/primary key\(provider,environment,account_id,body_digest\)/);
assert.match(sql,/primary key\(provider,environment,account_id,event_id\)/);
assert.match(sql,/references vetit_payments.events\(provider,environment,account_id,body_digest\)/);
const args=process.argv.slice(2);
if(args.length===1&&args[0]==='--check-fixture')console.log('Payment inbox fixture guard and constraints checked (no SQL executed)');
else if(args.length)throw Error('Usage: node docs/offline/payment-inbox-race.mjs [--check-fixture]');
else await run();
async function run(){
 const password=process.env.VETIT_PAYMENT_SCRATCH_PASSWORD;
 if(!password)throw Error('Set the dedicated disposable local password');
 const {default:pg}=await import('pg');
 const pool=new pg.Pool({host:'127.0.0.1',port:53672,user:'vetit_test',database:'vetit_payment_inbox_scratch',password,max:5,connectionTimeoutMillis:3000,statement_timeout:8000});
 const accountId='acc_LocalRehearsal',secret='synthetic-test-fixture-secret';
 const inbox=createPostgresTestPaymentInbox({pool,enabled:true,databaseMode:'disposable-test',environment:'test',accountId});
 const delivery=(eventId,amount)=>{const rawBody=Buffer.from(JSON.stringify({entity:'event',account_id:accountId,event:'payment.captured',created_at:1,payload:{payment:{entity:{entity:'payment',id:'pay_Local',order_id:'order_Local',status:'captured',captured:true,amount,currency:'INR'}}}}));return{rawBody,eventId,signature:createHmac('sha256',secret).update(rawBody).digest('hex')};};
 const accept=(eventId,amount)=>acceptRazorpayTestEvent({configuration:{environment:'test',accountId,secret},delivery:delivery(eventId,amount),inbox});
 let locker;
 try{
  const {rows:[identity]}=await pool.query('select current_database() as name, inet_server_addr()::text as address');
  assert.equal(identity.name,'vetit_payment_inbox_scratch');assert.equal(identity.address,'127.0.0.1');
  const {rows:[existing]}=await pool.query("select to_regnamespace('vetit_payments') as existing");
  if(existing.existing!==null)throw Error('Fresh disposable scratch database required; no reset performed');
  await pool.query(sql);
  const batch=await Promise.all([accept('evt_a',100),accept('evt_a',100),accept('evt_alias',100)]);
  assert.deepEqual(batch.map(x=>x.state).sort(),['duplicate','duplicate','stored']);
  await assert.rejects(accept('evt_alias',200));
  const {rows:[counts]}=await pool.query('select (select count(*)::int from vetit_payments.events) as events,(select count(*)::int from vetit_payments.deliveries) as deliveries');
  assert.deepEqual(counts,{events:1,deliveries:2});
  await accept('evt_b',300);
  locker=await pool.connect();await locker.query('begin');
  const {rows:[locked]}=await locker.query('select body_digest from vetit_payments.events order by received_at_ms,body_digest limit 1 for update');
  const claimed=await inbox.claim();assert.ok(claimed);assert.notEqual(claimed.event.bodyDigest,locked.body_digest);
  await locker.query('rollback');locker.release();locker=null;
  const second=await inbox.claim();assert.equal(second.event.bodyDigest,locked.body_digest);
  assert.equal(await inbox.claim(),null);
  for(const job of [claimed,second])await inbox.finish(job,{decision:'manual_review',reason:'unknown_order'});
  assert.equal(await inbox.claim(),null);
  console.log('PostgreSQL durable inbox deduplication, alias rollback, SKIP LOCKED and assessment rehearsal passed.');
 }finally{if(locker){try{await locker.query('rollback');}finally{locker.release(true);}}await pool.end();}
}
