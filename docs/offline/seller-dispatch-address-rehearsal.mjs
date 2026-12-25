import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
const fixtures=['seller-dispatch-address-baseline.sql','../../supabase/test-project/seller-dispatch-address.proposal.sql'].map(name=>readFileSync(new URL(name,import.meta.url),'utf8'));
for(const sql of fixtures)assert.ok(sql.includes("current_database() <> 'vetit_payment_inbox_scratch'")&&sql.includes("host(inet_server_addr()) is distinct from '127.0.0.1'"));
if(process.argv[2]==='--check-fixtures'){console.log('Dispatch proposal fixture guards verified.');}
else await run();
async function run(){
 const password=process.env.VETIT_PAYMENT_SCRATCH_PASSWORD;if(!password)throw Error('Dedicated local password required');
 const {default:pg}=await import('pg');
 const pool=new pg.Pool({host:'127.0.0.1',port:53672,user:'vetit_test',database:'vetit_payment_inbox_scratch',password,max:2,statement_timeout:8000,connectionTimeoutMillis:3000});
 const q=(sql,params=[])=>pool.query(sql,params);
 const row=async(sql,params=[])=>(await q(sql,params)).rows[0];
 const [a,b,c,buyer,manager,catalogue,inactive,bizA,bizB,order,itemA,itemB,parcelA,parcelB,bad,empty]=Array.from({length:16},randomUUID);
 const address={recipientName:'Synthetic Recipient',addressLine1:'Test Street',addressLine2:null,locality:'Synthetic locality',city:'Chennai',stateRegion:'Tamil Nadu',postalCode:'600001',countryCode:'IN'};
 const snapshot={...address,id:randomUUID(),phone:'PRIVATE_PHONE',latitude:12.3,longitude:77.7,revision:'PRIVATE_REVISION'};
 async function as(role,uid,fn){
  const client=await pool.connect();try{
   await client.query('begin');assert.ok(['anon','authenticated','vetit_dispatch_address_reader'].includes(role));
   await client.query('set local role '+role);await client.query("select set_config('request.jwt.claim.sub',$1,true)",[uid??'']);
   return await fn(client);
  }finally{try{await client.query('rollback');}finally{client.release();}}
 }
 const rpc=(uid,id,role='authenticated')=>as(role,uid,async client=>(await client.query('select public.vetit_seller_dispatch_address($1) result',[id])).rows[0].result);
 const missing={state:'not_found'};
 try{
  const db=await row("select current_database() name,host(inet_server_addr()) host");
  assert.deepEqual(db,{name:'vetit_payment_inbox_scratch',host:'127.0.0.1'});
  assert.equal((await row("select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p','v','m','f','S')")).n,0);
  for(const sql of fixtures)await q(sql);
  for(const biz of [bizA,bizB])await q("insert into public.businesses values($1,true,null,'verified')",[biz]);
  for(const [biz,u,role,status] of [[bizA,a,'owner','active'],[bizA,manager,'fulfillment_manager','active'],[bizA,catalogue,'catalog_manager','active'],[bizA,inactive,'admin','inactive'],[bizB,b,'admin','active']])
   await q('insert into public.business_memberships values($1,$2,$3,$4)',[biz,u,role,status]);
  await q("insert into public.orders values($1,$2,'confirmed','IN','INR',$3)",[order,buyer,snapshot]);
  for(const [id,biz] of [[itemA,bizA],[itemB,bizB]])await q('insert into public.order_items values($1,$2,$3,2)',[id,order,biz]);
  for(const [id,biz] of [[parcelA,bizA],[parcelB,bizB],[bad,bizA],[empty,bizA]])await q("insert into public.fulfilments values($1,$2,$3,'packed')",[id,order,biz]);
  for(const [parcel,item] of [[parcelA,itemA],[parcelB,itemB],[bad,itemB]])await q('insert into public.fulfilment_items values($1,$2,$3,1)',[randomUUID(),parcel,item]);
  const expected={state:'available',fulfilmentId:parcelA,address};
  assert.deepEqual(await rpc(a,parcelA),expected);assert.deepEqual(await rpc(manager,parcelA),expected);
  assert.deepEqual(await rpc(b,parcelB),{...expected,fulfilmentId:parcelB});
  for(const [uid,id] of [[a,parcelB],[b,parcelA],[c,parcelA],[buyer,parcelA],[catalogue,parcelA],[inactive,parcelA],[null,parcelA],[a,bad],[a,empty],[a,randomUUID()]])
   assert.deepEqual(await rpc(uid,id),missing);
  await assert.rejects(rpc(a,parcelA,'anon'),e=>e.code==='42501');
  for(const status of ['shipped','delivered','cancelled']){
   await q('update public.fulfilments set status=$2 where id=$1',[parcelA,status]);assert.deepEqual(await rpc(a,parcelA),missing);
  }
  await q("update public.fulfilments set status='pending' where id=$1",[parcelA]);
  for(const status of ['pending','cancelled','refunded','fulfilled']){
   await q('update public.orders set order_status=$2 where id=$1',[order,status]);assert.deepEqual(await rpc(a,parcelA),missing);
  }
  await q("update public.orders set order_status='processing' where id=$1",[order]);
  assert.deepEqual(await rpc(a,parcelA),expected);
  await q("update public.businesses set verification_status='suspended' where id=$1",[bizA]);assert.deepEqual(await rpc(a,parcelA),missing);
  await q("update public.businesses set verification_status='verified' where id=$1",[bizA]);
  await q("update public.business_memberships set membership_status='inactive' where profile_id=$1",[a]);assert.deepEqual(await rpc(a,parcelA),missing);
  await q("update public.business_memberships set membership_status='active' where profile_id=$1",[a]);
  for(const change of [{postalCode:'12345'},{countryCode:'GB'},{recipientName:42},{addressLine1:'bad\nline'},{city:' '},{addressLine2:[]}]) {
   await q('update public.orders set delivery_address_snapshot=$2 where id=$1',[order,{...snapshot,...change}]);assert.deepEqual(await rpc(a,parcelA),missing);
  }
  await q('update public.orders set delivery_address_snapshot=$2 where id=$1',[order,snapshot]);
  assert.deepEqual(await rpc(a,parcelA),expected);
  assert.deepEqual(await as('authenticated',a,async client=>(await client.query('select delivery_address_snapshot from public.orders')).rows),[]);
  await assert.rejects(as('vetit_dispatch_address_reader',a,client=>client.query('select customer_profile_id from public.orders')),e=>e.code==='42501');
  await assert.rejects(as('vetit_dispatch_address_reader',a,client=>client.query("update public.orders set order_status='cancelled'")),e=>e.code==='42501');
  const privileges=await row("select rolcanlogin,rolbypassrls,rolsuper,rolcreaterole,pg_has_role('authenticated','vetit_dispatch_address_reader','MEMBER') member from pg_roles where rolname='vetit_dispatch_address_reader'");
  assert.deepEqual(privileges,{rolcanlogin:false,rolbypassrls:false,rolsuper:false,rolcreaterole:false,member:false});
  console.log('PostgreSQL dispatch address: per-parcel membership, allocation, lifecycle, exact snapshot and least privilege passed.');
 }finally{await pool.end();}
}
