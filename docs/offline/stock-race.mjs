// Requires pg 8 and a disposable, empty local PostgreSQL database.
// Run with node stock-race.mjs from this directory. No remote URL accepted.
import {testOrders} from './order-transaction.test.mjs';
import {testCatalogueStock} from './catalogue-stock.test.mjs';
import pg from 'pg';
import {randomUUID as uuid} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const settings={host:'127.0.0.1',port:53672,user:'vetit_test',
 database:'vetit_stock_scratch',password:process.env.VETIT_SCRATCH_PASSWORD,
 statement_timeout:8000,connectionTimeoutMillis:3000};
if(!settings.password)throw Error('Set a disposable scratch password');
const a=new pg.Client(settings), b=new pg.Client(settings);
try {
 await a.connect();
 await b.connect();
 const sql=file=>readFileSync(new URL(file,import.meta.url),'utf8');
 await a.query(sql('stock-holds.sql'));
 await a.query(sql('stock-holds.test.sql'));
 const reserve='select vetit_stock.reserve($1,$2,$3)';
 const finish='select vetit_stock.finish($1,$2,true)';
 for(const outcome of ['commit','rollback','duplicate']){
  const sku=uuid(),attempt=[uuid(),uuid(),{[sku]:1}];
  const competing=outcome==='duplicate'?attempt:[uuid(),uuid(),{[sku]:1}];
  await a.query('insert into vetit_stock.inventory values ($1,1)',[sku]);
  await a.query('begin');
  const original=await a.query(reserve,attempt);
  const waiting=b.query(reserve,competing).then(result=>({result}),error=>({error}));
  // Confirm overlap at the database, without depending on machine speed.
  const until=Date.now()+4000;
  while(!(await a.query('select pg_backend_pid()=any(pg_blocking_pids($1)) as blocked',[b.processID])).rows[0].blocked){
   if(Date.now()>until)throw Error('Expected competing statement to block');
   await new Promise(resolve=>setTimeout(resolve,10));
  }
  await a.query(outcome==='rollback'?'rollback':'commit');
  const response=await waiting;
  if(outcome==='commit')assert.equal(response.error?.message,'Stock unavailable');
  else {
   assert.ifError(response.error);
   if(outcome==='duplicate')assert.deepEqual(response.result.rows,original.rows);
  }
  const winner=(outcome==='rollback'?competing:attempt).slice(0,2);
  await Promise.all([a.query(finish,winner),b.query(finish,winner)]);
  assert.equal((await a.query('select on_hand from vetit_stock.inventory where sku=$1',[sku])).rows[0].on_hand,0);
  console.log(outcome,'passed');
 }
 await a.query(sql('order-transaction.sql'));
 await a.query(sql('buyer-checkout.test.sql'));
 await testOrders(a,b);
 await testCatalogueStock(a);
} finally {await Promise.allSettled([a.end(),b.end()]);}
