// Only a new local disposable database, as for stock-race.mjs. Requires pg 8;
// the SQL fixture checks the database name before creating tables.
// --check-fixture requires only Node; it never connects to a database.
import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';
import { readFileSync } from 'node:fs';

const settings={host:'127.0.0.1',port:53672,user:'vetit_test',
  database:'vetit_stock_scratch',password:process.env.VETIT_SCRATCH_PASSWORD,
  statement_timeout:8000,connectionTimeoutMillis:3000};
// Expand only this repository's fixed sibling fixture files; no external or
// absolute paths. pg submits the expanded SQL as a single atomic fixture.
function fixture(name){
  if(!/^[a-z-]+(?:\.test)?\.sql$/.test(name))throw Error('Unexpected fixture path');
  return readFileSync(new URL(name,import.meta.url),'utf8')
    .replace(/^\\set ON_ERROR_STOP on$/gm,'')
    .replace(/^\\ir ([a-z.-]+\.sql)$/gm,(_match,child)=>fixture(child));
}

const sql=fixture('authoritative-orders.test.sql');
// This dependency-free check verifies the real expanded fixture before any
// connection or pg import. It does not claim to execute or validate SQL.
assert(!/^\s*\\/m.test(sql),'Unexpanded psql directive');
for(const declaration of ['create schema vetit_stock;', 'create function vetit_stock.resolve_inventory(',
  'create function vetit_stock.reserve_authoritative(', 'create function vetit_stock.confirm_authoritative(']){
  assert.equal(sql.split(declaration).length-1,1,`Expected exactly one ${declaration}`);
}
const guardIndex=sql.indexOf("if current_database()<>'vetit_stock_scratch'");
assert(guardIndex>=0 && guardIndex<sql.indexOf('create schema vetit_stock;'),
  'Scratch database guard must precede schema creation');
const args=process.argv.slice(2);
if(args.length===1 && args[0]==='--check-fixture'){
  console.log('Expanded authoritative order fixture checked (no SQL executed)');
}else if(args.length){
  throw Error('Usage: node docs/offline/authoritative-order-race.mjs [--check-fixture]');
}else{
  await run();
}
async function run(){
  if(!settings.password)throw Error('Set a disposable scratch password');
  const {default:pg}=await import('pg');
  const a=new pg.Client(settings),b=new pg.Client(settings);
  const buyer=uuid(),otherBuyer=uuid(),seller=uuid(),listing=uuid(),variant=uuid(),sku=uuid();
  const confirm='select vetit_stock.confirm_authoritative($1,$2) as id';
  const release='select vetit_stock.release_authoritative($1,$2)';
  const reserve='select vetit_stock.reserve_authoritative($1,$2,$3)';
  const quote={[sku]:{listing,variant,seller,qty:1,unitPaise:2500}};
  async function verifyBlocked(){
    const deadline=Date.now()+4000;
    while(!(await a.query('select pg_backend_pid()=any(pg_blocking_pids($1)) as blocked',[b.processID])).rows[0].blocked){
      if(Date.now()>deadline)throw Error('Expected racing request to block on the first transaction');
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
    await a.query(sql);
    await a.query('insert into public.profiles values($1),($2)',[buyer,otherBuyer]);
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
    // Two buyers compete for the only remaining unit. A losing reservation
    // must not leave behind an attempt or increase the reserved quantity.
    const fourth=[uuid(),buyer], competing=[uuid(),otherBuyer];
    await a.query('begin');
    await a.query(reserve,[...fourth,quote]);
    const outOfStock=b.query(reserve,[...competing,quote]).then(result=>({result}),error=>({error}));
    await verifyBlocked();
    await a.query('commit');
    assert.equal((await outOfStock).error?.message,'Stock unavailable');
    assert.equal((await a.query('select count(*)::int as count from vetit_stock.authoritative_holds where attempt=$1',[competing[0]])).rows[0].count,0);
    assert.deepEqual(await state(),{on_hand:1,reserved:1,orders:2,movements:2});

    // If the first confirmation rolls back after writing its order, a
    // waiting retry must consume the original hold exactly once.
    await a.query('begin');
    const rolledBack=await a.query(confirm,fourth);
    const retry=b.query(confirm,fourth).then(result=>({result}),error=>({error}));
    await verifyBlocked();
    await a.query('rollback');
    const recovered=await retry;
    assert.ifError(recovered.error);
    assert.notEqual(recovered.result.rows[0].id,rolledBack.rows[0].id);
    assert.equal((await a.query('select count(*)::int as count from public.orders where id=$1',[rolledBack.rows[0].id])).rows[0].count,0);
    assert.deepEqual(await state(),{on_hand:0,reserved:0,orders:3,movements:3});
    assert.deepEqual((await a.query(confirm,fourth)).rows,recovered.result.rows);
    assert.equal((await a.query('select count(*)::int as count from public.orders where customer_profile_id=$1',[otherBuyer])).rows[0].count,0);
    console.log('Authoritative order concurrency, duplicate confirmation, cancellation, last-unit competition and rollback retry passed');
  }finally{
    await Promise.allSettled([a.end(),b.end()]);
  }
}
