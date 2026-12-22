import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createPostgresTestCatalogueQuota} from '../../src/lib/ai/catalogue-quota-postgres.server.js';
const sql=readFileSync(new URL('./ai-catalogue-quota.sql',import.meta.url),'utf8');
assert.ok(sql.includes("current_database() <> 'vetit_payment_inbox_scratch'"));
const args=process.argv.slice(2);
if(args.length===1&&args[0]==='--check-fixture')console.log('AI quota fixture guard checked.');
else if(args.length)throw Error('Invalid arguments');
else await run();
async function run(){
 const password=process.env.VETIT_PAYMENT_SCRATCH_PASSWORD;if(!password)throw Error('Disposable local password required');
 const {default:pg}=await import('pg');
 const pool=new pg.Pool({host:'127.0.0.1',port:53672,user:'vetit_test',database:'vetit_payment_inbox_scratch',password,max:8,statement_timeout:8000,connectionTimeoutMillis:3000});
 const q=(sql,params=[])=>pool.query(sql,params);
 // Simulate the restricted server connection; return only a committed receipt.
 const restricted={query:async(sql,params=[])=>{const c=await pool.connect();try{
   await c.query('begin');await c.query('set local role vetit_ai_quota_executor');
   const r=await c.query(sql,params);await c.query('commit');return r;
 }catch(e){await c.query('rollback');throw e;}finally{c.release();}}};
 const gate=createPostgresTestCatalogueQuota({pool:restricted,enabled:true,databaseMode:'disposable-test'});
 const claim=userId=>gate({userId,signal:new AbortController().signal});
 const a=randomUUID(),b=randomUUID(),c=randomUUID();
 try{
  const {rows:[i]}=await q("select current_database() name, host(inet_server_addr()) address,current_setting('server_version_num')::int version");
  assert.equal(i.name,'vetit_payment_inbox_scratch');assert.equal(i.address,'127.0.0.1');assert.ok(i.version>=150000);
  const {rows:[existing]}=await q("select to_regnamespace('vetit_ai') as existing");
  assert.equal(existing.existing,null,'Fresh DB required; no reset');
  await q(sql);
  assert.equal(await claim(a),false);
  await q('update vetit_ai.policy set enabled=true,user_limit=2,total_limit=5');
  const first=await Promise.all(Array.from({length:9},()=>claim(a)));
  assert.equal(first.filter(Boolean).length,2);
  const second=await Promise.all([claim(a),claim(b),claim(c),claim(b),claim(c),claim(c),claim(b)]);
  assert.equal(second.filter(Boolean).length,3);
  assert.equal(await claim(randomUUID()),false);
  const {rows:[total]}=await q('select sum(used)::int n from vetit_ai.daily_total');
  const {rows:users}=await q('select user_id,used from vetit_ai.daily_user');
  assert.equal(total.n,5);assert.equal(users.reduce((sum,r)=>sum+r.used,0),5);assert.ok(users.every(r=>r.used<=2));
  await assert.rejects(restricted.query('select * from vetit_ai.daily_user'),e=>e.code==='42501');
  await assert.rejects(restricted.query('update vetit_ai.policy set total_limit=10000'),e=>e.code==='42501');
  await q('create role vetit_ai_untrusted nologin noinherit nobypassrls');
  const {rows:[priv]}=await q("select has_function_privilege('vetit_ai_untrusted','vetit_ai.reserve_catalogue_request(uuid)','EXECUTE') as public_execute,pg_has_role('vetit_ai_quota_executor','vetit_ai_quota_owner','MEMBER') as owner_member");
  assert.deepEqual(priv,{public_execute:false,owner_member:false});
  await q('update vetit_ai.policy set enabled=false');
  assert.equal(await claim(randomUUID()),false);
  console.log('PostgreSQL AI quota: concurrent individual and aggregate limits, disabled mode and restricted executor passed.');
 }finally{await pool.end();}
}
