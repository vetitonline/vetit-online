import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
const fixtures=['customer-cancellation-baseline.sql','../../supabase/test-project/customer-order-cancellation.proposal.sql'].map(p=>readFileSync(new URL(p,import.meta.url),'utf8'));
for(const sql of fixtures)assert.ok(sql.includes("current_database()<>'vetit_payment_inbox_scratch'")&&sql.includes("host(inet_server_addr()) is distinct from '127.0.0.1'"));
if(process.argv[2]==='--check-fixtures')console.log('Cancellation intake fixture guards checked.');
else await run();
async function run(){
 const password=process.env.VETIT_PAYMENT_SCRATCH_PASSWORD;if(!password)throw Error('Dedicated local password required');
 const {default:pg}=await import('pg');
 const pool=new pg.Pool({host:'127.0.0.1',port:53672,user:'vetit_test',database:'vetit_payment_inbox_scratch',password,max:4,statement_timeout:8000,connectionTimeoutMillis:3000});
 const q=(sql,args=[])=>pool.query(sql,args),row=async(sql,args=[])=>(await q(sql,args)).rows[0];
 const a=randomUUID(),b=randomUUID(),staff=randomUUID();
 async function as(role,uid,admin,fn,commit=false){
  const c=await pool.connect();try{
   await c.query('begin');assert.ok(['anon','authenticated','vetit_cancel_intake_reader'].includes(role));await c.query('set local role '+role);
   await c.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[uid??'',JSON.stringify({app_metadata:{vetit_admin:admin},user_metadata:{vetit_admin:true}})]);
   const result=await fn(c);await c.query(commit?'commit':'rollback');return result;
  }catch(e){await c.query('rollback');throw e;}finally{c.release();}
 }
 const status=(uid,id,admin=false)=>as('authenticated',uid,admin,async c=>(await c.query('select public.vetit_buyer_cancellation_status($1) r',[id])).rows[0].r);
 const submit=(uid,id,reason='changed_mind',admin=false)=>as('authenticated',uid,admin,async c=>(await c.query('select public.vetit_request_order_cancellation($1,$2) r',[id,reason])).rows[0].r,true);
 const review=(uid,admin,id,req,disposition)=>as('authenticated',uid,admin,async c=>(await c.query('select public.vetit_admin_review_cancellation($1,$2,$3) r',[req,id,disposition])).rows[0].r,true);
 const queue=(uid,admin=false,afterAt=null,afterId=null)=>as('authenticated',uid,admin,async c=>(await c.query('select public.vetit_admin_cancellation_queue($1,$2) r',[afterAt,afterId])).rows[0].r);
 async function seed(owner,orderState='confirmed',parcelState='packed',market='IN',stamped=false){
  const id=randomUUID();await q('insert into public.orders values($1,$2,$3,$4,$5,$6)',[id,owner,orderState,market,market==='IN'?'INR':'GBP',{phone:'PRIVATE_PHONE'}]);
  if(parcelState)await q('insert into public.fulfilments values($1,$2,$3,$4,null)',[randomUUID(),id,parcelState,stamped?new Date():null]);
  return id;
 }
 try{
  assert.deepEqual(await row("select current_database() name,host(inet_server_addr()) host"),{name:'vetit_payment_inbox_scratch',host:'127.0.0.1'});
  assert.equal((await row("select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p','v','m','f','S')")).n,0);
  for(const sql of fixtures)await q(sql);
  const eligible=await seed(a),foreign=await seed(b);
  assert.deepEqual(await status(a,eligible),{state:'eligible',orderId:eligible});
  for(const id of [foreign,randomUUID()])assert.deepEqual(await status(a,id),{state:'not_found'});
  assert.deepEqual(await submit(b,eligible),{state:'not_found'});
  assert.deepEqual(await submit(staff,eligible,'other',true),{state:'not_found'});
  assert.deepEqual(await submit(null,eligible),{state:'not_found'});
  assert.deepEqual(await submit(a,eligible,'PRIVATE_TEXT'),{state:'invalid_request'});
  for(const [state,parcel,market,stamp] of [['pending','packed','IN',false],['cancelled','pending','IN',false],['confirmed','shipped','IN',false],['confirmed','delivered','IN',false],['confirmed',null,'IN',false],['confirmed','packed','GB',false],['confirmed','packed','IN',true]]){
   const id=await seed(a,state,parcel,market,stamp);assert.deepEqual(await submit(a,id),{state:'not_eligible',orderId:id});
  }
  const [first,retry]=await Promise.all([submit(a,eligible,'changed_mind'),submit(a,eligible,'other')]);
  assert.equal(first.state,'requested');assert.deepEqual(first,retry);assert.equal((await row('select count(*)::int n from vetit_customer_care.cancellation_intakes')).n,1);
  assert.deepEqual(await status(a,eligible),first);
  assert.equal((await row('select order_status from public.orders where id=$1',[eligible])).order_status,'confirmed');
  assert.equal((await row('select status from public.fulfilments where order_id=$1',[eligible])).status,'packed');
  assert.deepEqual(await queue(a),{state:'restricted'});assert.deepEqual(await queue(null,true),{state:'restricted'});
  const firstPage=await queue(staff,true);assert.equal(firstPage.rows.length,1);assert.equal(firstPage.rows[0].eligibleNow,true);
  assert.doesNotMatch(JSON.stringify(firstPage),/PRIVATE_PHONE|customer_profile_id/);
  assert.deepEqual(await review(a,false,eligible,first.requestId,'refer_for_validation'),{state:'restricted'});
  assert.deepEqual(await review(a,true,eligible,first.requestId,'refer_for_validation'),{state:'not_found'});
  assert.deepEqual(await review(staff,true,foreign,first.requestId,'refer_for_validation'),{state:'not_found'});
  assert.deepEqual(await review(staff,true,eligible,first.requestId,'approve_refund'),{state:'invalid_request'});
  const [reviewed,reviewRetry]=await Promise.all([review(staff,true,eligible,first.requestId,'refer_for_validation'),review(staff,true,eligible,first.requestId,'refer_for_validation')]);
  assert.equal(reviewed.state,'reviewed');assert.deepEqual(reviewed,reviewRetry);assert.equal(reviewed.review.disposition,'refer_for_validation');
  assert.deepEqual(await review(staff,true,eligible,first.requestId,'support_review'),{state:'conflict'});
  assert.deepEqual(await status(a,eligible),{...first,review:reviewed.review});assert.deepEqual(await status(b,eligible),{state:'not_found'});
  assert.deepEqual((await queue(staff,true)).rows[0].review,reviewed.review);assert.doesNotMatch(JSON.stringify(await queue(staff,true)),new RegExp(staff));
  assert.equal((await row('select order_status from public.orders where id=$1',[eligible])).order_status,'confirmed');
  assert.equal((await row('select status from public.fulfilments where order_id=$1',[eligible])).status,'packed');
  await q("update public.fulfilments set status='shipped',shipped_at=now() where order_id=$1",[eligible]);
  assert.deepEqual(await status(a,eligible),{...first,review:reviewed.review});assert.deepEqual(await submit(a,eligible,'delivery_concern'),{...first,review:reviewed.review});
  assert.equal((await queue(staff,true)).rows[0].eligibleNow,false);
  for(let i=0;i<26;i++){
   const id=await seed(a),request=await submit(a,id);assert.equal(request.state,'requested');
   if(i===0){
    await q("update public.fulfilments set status='shipped',shipped_at=now() where order_id=$1",[id]);
    assert.deepEqual(await review(staff,true,id,request.requestId,'refer_for_validation'),{state:'not_eligible'});
    const support=await review(staff,true,id,request.requestId,'support_review');assert.equal(support.state,'reviewed');assert.equal(support.review.disposition,'support_review');assert.deepEqual((await status(a,id)).review,support.review);
   }
  }
  const page=await queue(staff,true);assert.equal(page.rows.length,25);assert.equal(page.more,true);
  const last=page.rows.at(-1),second=await queue(staff,true,last.requestedAt,last.requestId);assert.equal(second.rows.length,2);assert.equal(second.more,false);
  assert.equal(new Set([...page.rows,...second.rows].map(x=>x.requestId)).size,27);
  await assert.rejects(as('anon',a,false,c=>c.query('select public.vetit_buyer_cancellation_status($1)',[eligible])),e=>e.code==='42501');
  await assert.rejects(as('authenticated',a,false,c=>c.query('select * from vetit_customer_care.cancellation_intakes')),e=>e.code==='42501');
  await assert.rejects(as('vetit_cancel_intake_reader',a,false,c=>c.query("update public.orders set order_status='cancelled'")),e=>e.code==='42501');
  await assert.rejects(as('vetit_cancel_intake_reader',a,false,c=>c.query("update vetit_customer_care.cancellation_intakes set reason='other'")),e=>e.code==='42501');
  await assert.rejects(as('vetit_cancel_intake_reader',a,false,c=>c.query('select delivery_address_snapshot from public.orders')),e=>e.code==='42501');
  await assert.rejects(as('authenticated',a,false,c=>c.query('select * from vetit_customer_care.cancellation_reviews')),e=>e.code==='42501');
  await assert.rejects(as('vetit_cancel_intake_reader',a,false,c=>c.query('select reviewer_profile_id from vetit_customer_care.cancellation_reviews')),e=>e.code==='42501');
  await assert.rejects(as('vetit_cancel_intake_reader',staff,true,c=>c.query("update vetit_customer_care.cancellation_reviews set disposition='support_review'")),e=>e.code==='42501');
  assert.equal((await row('select count(*)::int n from vetit_customer_care.cancellation_reviews')).n,2);
  const role=await row("select rolcanlogin,rolbypassrls,rolsuper,pg_has_role('authenticated','vetit_cancel_intake_reader','MEMBER') member from pg_roles where rolname='vetit_cancel_intake_reader'");
  assert.deepEqual(role,{rolcanlogin:false,rolbypassrls:false,rolsuper:false,member:false});
  console.log('PostgreSQL customer cancellation intake: owner/staff isolation, race, immutable request, shipment-change evidence, independent immutable staff triage, buyer projection and bounded queue passed.');
 }finally{await pool.end();}
}
