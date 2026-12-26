import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
const fixtures=['commercial-pricing-drafts-baseline.sql','../../supabase/test-project/commercial-pricing-drafts.proposal.sql'].map(name=>readFileSync(new URL(name,import.meta.url),'utf8'));
for(const sql of fixtures)assert.ok(sql.includes("current_database() <> 'vetit_payment_inbox_scratch'")&&sql.includes("host(inet_server_addr()) is distinct from '127.0.0.1'"));
if(process.argv[2]==='--check-fixtures')console.log('Commercial pricing draft fixture guards verified.');
else await run();
async function run(){
 const password=process.env.VETIT_PAYMENT_SCRATCH_PASSWORD;if(!password)throw Error('Dedicated local password required');
 const {default:pg}=await import('pg');
 const pool=new pg.Pool({host:'127.0.0.1',port:53672,user:'vetit_test',database:'vetit_payment_inbox_scratch',password,max:3,statement_timeout:8000,connectionTimeoutMillis:3000});
 const q=(sql,p=[])=>pool.query(sql,p),one=async(sql,p=[]) => (await q(sql,p)).rows[0];
 const [admin,second,buyer]=Array.from({length:3},randomUUID),trueClaim={app_metadata:{vetit_admin:true}},falseClaim={user_metadata:{vetit_admin:true}};
 async function as(role,uid,claims,fn,commit=false){
  assert.ok(['anon','authenticated','vetit_pricing_drafter'].includes(role));const c=await pool.connect();
  try{await c.query('begin');await c.query('set local role '+role);await c.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[uid??'',JSON.stringify(claims)]);const r=await fn(c);await c.query(commit?'commit':'rollback');return r;}
  catch(e){await c.query('rollback');throw e;}finally{c.release();}
 }
 const rpc=(uid,claim,name,args=[],role='authenticated',commit=false)=>as(role,uid,claim,async c=>(await c.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') result',args)).rows[0].result,commit);
 const list=(uid=admin,claim=trueClaim,cursor=null)=>rpc(uid,claim,'vetit_admin_pricing_drafts',[cursor]);
 const save=(uid,claim,args)=>rpc(uid,claim,'vetit_admin_save_pricing_draft',args,'authenticated',true);
 const exact=(uid,claim,id)=>rpc(uid,claim,'vetit_admin_pricing_draft',[id]);
 const draft=(id,version,days=90)=>[id,version,days,350,600,null,29900,null];
 const snapshot=async()=>Promise.all(['orders','payments','seller_payouts'].map(t=>q('select * from public.'+t+' order by id').then(x=>x.rows)));
 try{
  assert.deepEqual(await one("select current_database() name,host(inet_server_addr()) host"),{name:'vetit_payment_inbox_scratch',host:'127.0.0.1'});
  assert.equal((await one("select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p','v','m','f','S')")).n,0);
  for(const sql of fixtures)await q(sql);
  for(const table of ['orders','payments','seller_payouts'])await q('insert into public.'+table+' values($1,$2)',[randomUUID(),12345]);
  const before=await snapshot(),firstId=randomUUID(),command=draft(firstId,0);
  assert.equal((await list()).currentRevision,0);
  assert.deepEqual(await list(buyer,falseClaim),{state:'restricted'});
  assert.deepEqual(await save(buyer,falseClaim,command),{state:'restricted'});
  assert.deepEqual(await save(null,trueClaim,command),{state:'restricted'});
  await assert.rejects(rpc(admin,trueClaim,'vetit_admin_pricing_drafts',[null],'anon'),e=>e.code==='42501');
  for(const bad of [draft(randomUUID(),0,0),[randomUUID(),0,90,2001,null,null,null,null],[randomUUID(),0,90,null,null,null,-1,null],[randomUUID(),null,90,null,null,null,null,null]])assert.equal((await save(admin,trueClaim,bad)).state,'invalid_request');
  const [a,b]=await Promise.all([save(admin,trueClaim,command),save(admin,trueClaim,command)]);
  assert.equal(a.state,'saved');assert.deepEqual(a,b);assert.deepEqual(a.item,{scope:'draft_only',market:'IN',currency:'INR',requestId:firstId,revision:1,savedBy:admin,savedAt:a.item.savedAt,launchDays:90,essentialsBps:350,accessoriesBps:600,nonclinicalServicesBps:null,subscriptionMinor:29900,advertisingMinor:null});
  assert.deepEqual((await exact(admin,trueClaim,firstId)).item,a.item);
  assert.deepEqual(await exact(buyer,falseClaim,firstId),{state:'restricted'});
  assert.equal((await save(second,trueClaim,command)).state,'conflict');
  assert.equal((await save(admin,trueClaim,draft(firstId,0,91))).state,'conflict');
  const competing=await Promise.all([save(admin,trueClaim,draft(randomUUID(),1,60)),save(second,trueClaim,draft(randomUUID(),1,120))]);assert.deepEqual(competing.map(r=>r.state).sort(),['conflict','saved']);
  for(let v=2;v<23;v++)assert.equal((await save(admin,trueClaim,[randomUUID(),v,90,null,null,null,null,null])).state,'saved');
  const page=await list();assert.equal(page.currentRevision,23);assert.equal(page.rows.length,20);assert.equal(page.more,true);
  const old=await list(admin,trueClaim,page.rows.at(-1).revision);assert.equal(old.rows.length,3);assert.equal(old.more,false);assert.deepEqual([...page.rows,...old.rows].map(r=>r.revision),Array.from({length:23},(_,i)=>23-i));
  assert.deepEqual((await exact(admin,trueClaim,firstId)).item,a.item);
  assert.equal((await list(admin,trueClaim,0)).state,'invalid_request');
  for(const [role,sql] of [['authenticated','select * from vetit_pricing_plan.revisions'],['vetit_pricing_drafter','select * from public.payments'],['vetit_pricing_drafter','update public.orders set total_minor=0'],['vetit_pricing_drafter','select * from public.seller_payouts'],['vetit_pricing_drafter','delete from vetit_pricing_plan.revisions'],['vetit_pricing_drafter','update vetit_pricing_plan.revisions set essentials_bps=100']])await assert.rejects(as(role,admin,trueClaim,c=>c.query(sql)),e=>e.code==='42501');
  await assert.rejects(as('vetit_pricing_drafter',admin,trueClaim,c=>c.query('insert into vetit_pricing_plan.revisions(revision,request_id,actor_id,proposed_launch_days) values(24,$1,$2,90)',[randomUUID(),second])),e=>e.code==='42501');
  assert.deepEqual(await one("select rolcanlogin,rolbypassrls,rolsuper,rolcreaterole,pg_has_role('authenticated','vetit_pricing_drafter','MEMBER') member from pg_roles where rolname='vetit_pricing_drafter'"),{rolcanlogin:false,rolbypassrls:false,rolsuper:false,rolcreaterole:false,member:false});
  assert.deepEqual(await snapshot(),before);
  console.log('Commercial pricing drafts: trusted staff, optional exact rates, immutable revisions, competing writes, older pages and zero finance privileges passed.');
 }finally{await pool.end();}
}
