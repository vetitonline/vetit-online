// Actual PostgreSQL privilege and owner-isolation rehearsal; no remote DB.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
const fixtures=['payment-buyer-status-baseline.sql','payment-buyer-status.sql'].map(name=>readFileSync(new URL(name,import.meta.url),'utf8'));
for(const sql of fixtures)assert.ok(sql.includes("current_database() <> 'vetit_payment_inbox_scratch'"));
const args=process.argv.slice(2);
if(args.length===1&&args[0]==='--check-fixtures')console.log('Payment status fixture guards checked.');
else if(args.length)throw Error('Invalid arguments');
else await run();
async function run(){
 const password=process.env.VETIT_PAYMENT_SCRATCH_PASSWORD;if(!password)throw Error('Dedicated local password required');
 const {default:pg}=await import('pg');
 const pool=new pg.Pool({host:'127.0.0.1',port:53672,user:'vetit_test',database:'vetit_payment_inbox_scratch',password,max:2,statement_timeout:8000,connectionTimeoutMillis:3000});
 const q=(sql,params=[])=>pool.query(sql,params);
 const row=async(sql,params=[])=>(await q(sql,params)).rows[0];
 const a=randomUUID(),b=randomUUID(),order=randomUUID(),foreign=randomUUID(),empty=randomUUID(),bad=randomUUID(),dual=randomUUID();
 const addPayment=(owner,orderId,status='captured',amount=10000,currency='INR',booking=null)=>q(
  'insert into public.payments values($1,$2,$3,$4,$5,$6,$7,$8,$9)',[randomUUID(),orderId,booking,owner,'synthetic','PRIVATE_REFERENCE',status,amount,currency]);
 async function as(role,uid,fn){
  const c=await pool.connect();try{
   await c.query('begin');
   assert.ok(['anon','authenticated','vetit_payment_projection_reader'].includes(role));
   await c.query('set local role '+role);
   await c.query("select set_config('request.jwt.claim.sub',$1,true)",[uid??'']);
   return await fn(c);
  }finally{try{await c.query('rollback');}finally{c.release();}}
 }
 const rpc=(role,uid,id)=>as(role,uid,async c=>(await c.query('select public.vetit_buyer_payment_status($1) as result',[id])).rows[0].result);
 const denies=(role,uid,sql)=>assert.rejects(as(role,uid,c=>c.query(sql)),e=>e.code==='42501');
 try{
  const i=await row("select current_database() name,host(inet_server_addr()) address,current_setting('server_version_num')::int version");
  assert.equal(i.name,'vetit_payment_inbox_scratch');assert.equal(i.address,'127.0.0.1');assert.ok(i.version>=150000);
  const existing=await row("select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p','v','m','f','S')");
  assert.equal(existing.n,0,'Fresh database required; no reset');
  for(const sql of fixtures)await q(sql);
  for(const [id,owner] of [[order,a],[foreign,b],[empty,a],[bad,a],[dual,a]])await q('insert into public.orders(id,customer_profile_id,total_minor,currency_code) values($1,$2,10000,$3)',[id,owner,'INR']);
  await addPayment(a,order);await addPayment(b,foreign,'refunded');
  await addPayment(b,empty); // inconsistent cross-customer row must not leak
  await addPayment(a,bad,'captured',9999);await addPayment(a,dual,'captured',10000,'INR',randomUUID());
  const expected={state:'recorded',orderId:order,status:'captured'};
  assert.deepEqual(await rpc('authenticated',a,order),expected);
  assert.deepEqual(await rpc('authenticated',a,foreign),{state:'not_found'});
  assert.deepEqual(await rpc('authenticated',a,randomUUID()),{state:'not_found'});
  assert.deepEqual(await rpc('authenticated',null,order),{state:'not_found'});
  assert.deepEqual(await rpc('authenticated',b,foreign),{state:'recorded',orderId:foreign,status:'refunded'});
  assert.deepEqual(await rpc('authenticated',a,empty),{state:'not_recorded',orderId:empty});
  for(const id of [bad,dual])assert.deepEqual(await rpc('authenticated',a,id),{state:'review_required',orderId:id});
  for(const state of ['pending','authorized','failed','cancelled','refunded','captured']){
   await q('update public.payments set status=$1 where order_id=$2',[state,order]);
   assert.deepEqual(await rpc('authenticated',a,order),{state:'recorded',orderId:order,status:state});
  }
  await q("update public.payments set currency_code='USD' where order_id=$1",[order]);
  assert.deepEqual(await rpc('authenticated',a,order),{state:'review_required',orderId:order});
  await q("update public.payments set currency_code='INR' where order_id=$1",[order]);
  await addPayment(a,order,'failed');
  assert.deepEqual(await rpc('authenticated',a,order),{state:'review_required',orderId:order});
  await denies('anon',a,"select public.vetit_buyer_payment_status('"+order+"')");
  await denies('authenticated',a,'select status from public.payments');
  await denies('authenticated',a,"update public.payments set status='refunded'");
  await denies('vetit_payment_projection_reader',a,'select provider_payment_reference from public.payments');
  await denies('vetit_payment_projection_reader',a,'select delivery_address_snapshot from public.orders');
  await denies('vetit_payment_projection_reader',a,"update public.payments set status='refunded'");
  const seen=await as('vetit_payment_projection_reader',a,async c=>(await c.query('select distinct customer_profile_id from public.payments')).rows);
  assert.deepEqual(seen,[{customer_profile_id:a}]);
  const attrs=await row("select rolcanlogin,rolbypassrls,rolsuper,rolcreaterole from pg_roles where rolname='vetit_payment_projection_reader'");
  assert.deepEqual(attrs,{rolcanlogin:false,rolbypassrls:false,rolsuper:false,rolcreaterole:false});
  const privileges=await row("select has_schema_privilege('vetit_payment_projection_reader','public','CREATE') as cancreate,pg_has_role('authenticated','vetit_payment_projection_reader','MEMBER') as member");
  assert.deepEqual(privileges,{cancreate:false,member:false});
  console.log('PostgreSQL buyer payment status: owner isolation, ambiguous records, anonymous denial and least-privilege projection passed.');
 }finally{await pool.end();}
}
