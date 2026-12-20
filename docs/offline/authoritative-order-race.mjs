// Only a new local disposable database, as for stock-race.mjs. Requires pg 8;
// the SQL fixture checks the database name before creating tables.
import pg from 'pg';
import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';
import { readFileSync } from 'node:fs';

const settings={host:'127.0.0.1',port:53672,user:'vetit_test',
  database:'vetit_stock_scratch',password:process.env.VETIT_SCRATCH_PASSWORD,
  statement_timeout:8000,connectionTimeoutMillis:3000};
if(!settings.password)throw Error('Set a disposable scratch password');
// Expand only this repository's fixed sibling fixture files; no external or
// absolute paths. pg submits the expanded SQL as a single atomic fixture.
function fixture(name){
  if(!/^[a-z-]+(?:\.test)?\.sql$/.test(name))throw Error('Unexpected fixture path');
  return readFileSync(new URL(name,import.meta.url),'utf8')
    .replace(/^\\set ON_ERROR_STOP on$/gm,'')
    .replace(/^\\ir ([a-z.-]+\.sql)$/gm,(_match,child)=>fixture(child));
}

const a=new pg.Client(settings),b=new pg.Client(settings);
const buyer=uuid(),seller=uuid(),listing=uuid(),variant=uuid(),sku=uuid();
const confirm='select vetit_stock.confirm_authoritative($1,$2) as id';
const release='select vetit_stock.release_authoritative($1,$2)';
const reserve='select vetit_stock.reserve_authoritative($1,$2,$3)';
const quote={[sku]:{listing,variant,seller,qty:1,unitPaise:2500}};
async function verifyBlocked(){
  const deadline=Date.now()+4000;
  while(!(await a.query('select pg_backend_pid()=any(pg_blocking_pids($1)) as blocked',[b.processID])).rows[0].blocked){
    if(Date.now()>deadline)throw Error('Expected racing request to block on the hold');
    await new Promise(resolve=>setTimeout(resolve,10));
  }
}
async function state(){
  return (await a.query(`
    select i.quantity_on_hand as on_hand,i.quantity_reserved as reserved,
      (select count(*)::int from public.orders where customer_profile_id=$1) as orders,
      (select count(*)::int from public.inventory_movements where inventory_level_id=$2) as movements
    from public.inventory_levels i where i.id=$2`,[buyer,sku])).rows[0];
}
try{
  await a.connect();
  await b.connect();
  await a.query(fixture('authoritative-orders.test.sql'));
  await a.query('insert into public.profiles values($1)',[buyer]);
  await a.query("insert into public.businesses values($1,true,null,'verified')",[seller]);
  await a.query("insert into public.listings values($1,$2,'Race test feed','product','published',null)",[listing,seller]);
  await a.query("insert into public.listing_markets values($1,'IN','available','approved')",[listing]);
  await a.query("insert into public.product_variants values($1,$2,true,'RACE')",[variant,listing]);
  await a.query('insert into public.inventory_levels values($1,$2,$3,null,3,0)',[sku,variant,seller]);
  await a.query("insert into public.listing_prices values($1,$2,'IN','INR','active',now(),null,2500)",[listing,variant]);

  // Two confirmations of one attempt create one order and one movement.
  const first=[uuid(),buyer];
  await a.query(reserve,[...first,quote]);
  await a.query('begin');
  const original=await a.query(confirm,first);
  const waiting=b.query(confirm,first).then(result=>({result}),error=>({error}));
  await verifyBlocked();
  await a.query('commit');
  const duplicate=await waiting;
  assert.ifError(duplicate.error);
  assert.deepEqual(duplicate.result.rows,original.rows);
  assert.deepEqual(await state(),{on_hand:2,reserved:0,orders:1,movements:1});

  // A cancellation loses to a confirmation that already owns the hold.
  const second=[uuid(),buyer];
  await a.query(reserve,[...second,quote]);
  await a.query('begin');
  await a.query(confirm,second);
  const cancelled=b.query(release,second).then(result=>({result}),error=>({error}));
  await verifyBlocked();
  await a.query('commit');
  assert.equal((await cancelled).error?.message,'Attempt already consumed');
  assert.deepEqual(await state(),{on_hand:1,reserved:0,orders:2,movements:2});

  // A confirmation loses to an explicit cancellation that owns the hold.
  const third=[uuid(),buyer];
  await a.query(reserve,[...third,quote]);
  await a.query('begin');
  await a.query(release,third);
  const confirmed=b.query(confirm,third).then(result=>({result}),error=>({error}));
  await verifyBlocked();
  await a.query('commit');
  assert.equal((await confirmed).error?.message,'Hold unavailable');
  assert.deepEqual(await state(),{on_hand:1,reserved:0,orders:2,movements:2});
  console.log('Authoritative order concurrency, duplicate confirmation and cancellation races passed');
}finally{
  await Promise.allSettled([a.end(),b.end()]);
}
