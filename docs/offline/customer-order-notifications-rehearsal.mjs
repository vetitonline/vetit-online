import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
const fixtures=['customer-order-notifications-baseline.sql','../../supabase/test-project/customer-order-notifications.proposal.sql'].map(name=>readFileSync(new URL(name,import.meta.url),'utf8'));
for(const sql of fixtures)assert.ok(sql.includes("current_database()<>'vetit_payment_inbox_scratch'")&&sql.includes("host(inet_server_addr()) is distinct from '127.0.0.1'"));
if(process.argv[2]==='--check-fixtures')console.log('Order inbox fixture guards verified.');
else await run();
async function run(){
 const password=process.env.VETIT_PAYMENT_SCRATCH_PASSWORD;if(!password)throw Error('Dedicated local password required');
 const {default:pg}=await import('pg');
 const pool=new pg.Pool({host:'127.0.0.1',port:53672,user:'vetit_test',database:'vetit_payment_inbox_scratch',password,max:3,statement_timeout:8000,connectionTimeoutMillis:3000});
 const q=(sql,params=[])=>pool.query(sql,params),row=async(sql,params=[])=>(await q(sql,params)).rows[0];
 const [buyer,other,seller,biz,order,foreignOrder,p1,p2,p3,p4,invalidEvent,foreignEvent]=Array.from({length:12},randomUUID);
 const at='2020-12-26T00:00:00.123456Z',eventAt='2020-12-26T00:01:00.123456Z';
 async function as(role,uid,fn,commit=false){
  assert.ok(['anon','authenticated','vetit_order_notifier'].includes(role));
  const c=await pool.connect();
  try{await c.query('begin');await c.query('set local role '+role);await c.query("select set_config('request.jwt.claim.sub',$1,true)",[uid??'']);const result=await fn(c);await c.query(commit?'commit':'rollback');return result;}
  catch(e){await c.query('rollback');throw e;}finally{c.release();}
 }
 const rpc=(uid,name,args=[],role='authenticated',commit=false)=>as(role,uid,async c=>(await c.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') result',args)).rows[0].result,commit);
 const list=(uid,args=[])=>rpc(uid,'vetit_my_order_notifications',args);
 const item=(uid,source,id)=>rpc(uid,'vetit_my_order_notification',[source,id]);
 const mark=(uid,source,id)=>rpc(uid,'vetit_mark_order_notification_read',[source,id],'authenticated',true);
 const missing={state:'not_found'},expected=new Set();
 try{
  assert.deepEqual(await row("select current_database() name,host(inet_server_addr()) host"),{name:'vetit_payment_inbox_scratch',host:'127.0.0.1'});
  assert.equal((await row("select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p','v','m','f','S')")).n,0);
  for(const sql of fixtures)await q(sql);
  for(const id of [order,...Array.from({length:22},randomUUID),foreignOrder]){
   await q("insert into public.orders values($1,$2,'pending',$3,'{\"private\":\"ADDRESS\"}',1000)",[id,id===foreignOrder?other:buyer,at]);
   if(id!==foreignOrder)expected.add('order:'+id);
  }
  for(const [id,parent,status] of [[p1,order,'delivered'],[p2,order,'cancelled'],[p3,order,'shipped'],[p4,foreignOrder,'packed']])await q("insert into public.fulfilments values($1,$2,$3,$4,'PRIVATE_CARRIER','PRIVATE_TRACKING')",[id,parent,biz,status]);
  const transitions=[[order,p1,'pending','packed'],[randomUUID(),p1,'packed','shipped'],[randomUUID(),p1,'shipped','delivered'],[randomUUID(),p2,'pending','packed'],[randomUUID(),p2,'packed','cancelled'],[invalidEvent,p3,'pending','delivered'],[foreignEvent,p4,'pending','packed']];
  for(const [id,parcel,prev,next] of transitions){
   await q('insert into public.fulfilment_events values($1,$2,$3,$4,$5,$6)',[id,parcel,seller,prev,next,id===order?at:eventAt]);
   if(id!==invalidEvent&&id!==foreignEvent)expected.add('parcel:'+id);
  }
  await q("insert into public.payments values($1,$2,'captured','PRIVATE_PAYMENT')",[randomUUID(),order]);
  const snapshot=async()=>Promise.all(['orders','fulfilments','fulfilment_events','payments'].map(t=>q('select * from public.'+t+' order by id').then(r=>r.rows)));
  const before=await snapshot(),rows=[];
  let page=await list(buyer);assert.equal(page.accountId,buyer);assert.equal(page.rows.length,20);assert.equal(page.more,true);
  for(let i=0;i<3;i++){
   rows.push(...page.rows);if(!page.more)break;
   const last=page.rows.at(-1);page=await list(buyer,[last.createdAt,last.source,last.referenceId]);
  }
  assert.equal(page.more,false);assert.equal(rows.length,expected.size);assert.deepEqual(new Set(rows.map(r=>r.source+':'+r.referenceId)),expected);
  assert.equal(new Set(rows.map(r=>r.source+':'+r.referenceId)).size,rows.length);
  for(const r of rows){assert.deepEqual(Object.keys(r).sort(),['createdAt','orderId','parcelId','readAt','referenceId','source','status']);assert.equal(r.readAt,null);}
  assert.equal((await item(buyer,'order',order)).item.status,'order_recorded');assert.equal((await item(buyer,'parcel',order)).item.status,'parcel_packed');
  assert.equal((await list(other)).rows.length,2);assert.deepEqual((await list(seller)).rows,[]);assert.equal((await list(null)).state,'restricted');
  for(const [actor,source,id] of [[buyer,'parcel',invalidEvent],[buyer,'parcel',foreignEvent],[buyer,'parcel',p3],[buyer,'order',foreignOrder],[other,'order',order],[seller,'parcel',order]]){
   assert.deepEqual(await item(actor,source,id),missing);assert.deepEqual(await mark(actor,source,id),missing);
  }
  assert.equal((await list(buyer,[at,null,order])).state,'invalid_request');assert.equal((await item(buyer,'invalid',order)).state,'invalid_request');
  await assert.rejects(rpc(buyer,'vetit_my_order_notifications',[],'anon'),e=>e.code==='42501');
  const older=rows.at(-1);const [a,b]=await Promise.all([mark(buyer,older.source,older.referenceId),mark(buyer,older.source,older.referenceId)]);
  assert.equal(a.state,'read');assert.ok(a.item.readAt);assert.deepEqual(a,b);assert.deepEqual((await item(buyer,older.source,older.referenceId)).item,a.item);
  const parcel=await mark(buyer,'parcel',order);assert.equal(parcel.state,'read');assert.ok(parcel.item.readAt);assert.deepEqual(await mark(buyer,'parcel',order),parcel);
  if(older.referenceId!==order)assert.equal((await item(buyer,'order',order)).item.readAt,null);
  const first=await list(buyer),last=first.rows.at(-1),second=await list(buyer,[last.createdAt,last.source,last.referenceId]);
  assert.equal(second.rows.find(r=>r.referenceId===older.referenceId&&r.source===older.source).readAt,a.item.readAt);
  for(const [role,sql] of [['authenticated','select * from vetit_order_notification.order_reads'],['authenticated','insert into vetit_order_notification.parcel_reads(event_id) values(gen_random_uuid())'],['vetit_order_notifier','select delivery_address_snapshot from public.orders'],['vetit_order_notifier','select tracking_reference from public.fulfilments'],['vetit_order_notifier','select * from public.payments'],['vetit_order_notifier',"update public.orders set order_status='cancelled'"],['vetit_order_notifier','delete from vetit_order_notification.order_reads'],['vetit_order_notifier','update vetit_order_notification.parcel_reads set read_at=now()']])await assert.rejects(as(role,buyer,c=>c.query(sql)),e=>e.code==='42501');
  await assert.rejects(as('vetit_order_notifier',buyer,c=>c.query('insert into vetit_order_notification.parcel_reads(event_id) values($1)',[foreignEvent])),e=>e.code==='42501');
  assert.deepEqual(await snapshot(),before);
  assert.deepEqual(await row("select rolcanlogin,rolbypassrls,rolsuper,rolcreaterole,pg_has_role('authenticated','vetit_order_notifier','MEMBER') member from pg_roles where rolname='vetit_order_notifier'"),{rolcanlogin:false,rolbypassrls:false,rolsuper:false,rolcreaterole:false,member:false});
  console.log('Order inbox: exact owner and ledger events, tie-safe paging, concurrent immutable read markers and no commerce/PII privileges passed.');
 }finally{await pool.end();}
}
