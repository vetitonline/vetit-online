import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
const fixtures=['account-deletion-baseline.sql','../../supabase/test-project/account-deletion-intake.proposal.sql'].map(p=>readFileSync(new URL(p,import.meta.url),'utf8'));
for(const sql of fixtures)assert.ok(sql.includes("current_database()<>'vetit_payment_inbox_scratch'")&&sql.includes("host(inet_server_addr()) is distinct from '127.0.0.1'"));
if(process.argv[2]==='--check-fixtures')console.log('Account deletion intake fixture guards checked.');
else await run();
async function run(){
 const password=process.env.VETIT_PAYMENT_SCRATCH_PASSWORD;if(!password)throw Error('Dedicated local password required');
 const {default:pg}=await import('pg');const pool=new pg.Pool({host:'127.0.0.1',port:53672,user:'vetit_test',database:'vetit_payment_inbox_scratch',password,max:4,statement_timeout:8000,connectionTimeoutMillis:3000});
 const q=(sql,args=[])=>pool.query(sql,args),row=async(sql,args=[])=>(await q(sql,args)).rows[0];
 const a=randomUUID(),b=randomUUID(),staff=randomUUID();
 async function as(role,uid,admin,fn,commit=false){
  const c=await pool.connect();try{
   await c.query('begin');assert.ok(['anon','authenticated','vetit_privacy_intake_writer'].includes(role));await c.query('set local role '+role);
   await c.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[uid??'',JSON.stringify({app_metadata:{vetit_admin:admin},user_metadata:{vetit_admin:true}})]);
   const result=await fn(c);await c.query(commit?'commit':'rollback');return result;
  }catch(e){await c.query('rollback');throw e;}finally{c.release();}
 }
 const status=(uid,admin=false)=>as('authenticated',uid,admin,async c=>(await c.query('select public.vetit_my_deletion_request_status() r')).rows[0].r);
 const submit=(uid,confirmation='REQUEST DELETION',admin=false,previous=null)=>as('authenticated',uid,admin,async c=>(await c.query('select public.vetit_request_account_deletion($1,$2) r',[confirmation,previous])).rows[0].r,true);
 const withdraw=(uid,id,confirmation='WITHDRAW REQUEST',admin=false)=>as('authenticated',uid,admin,async c=>(await c.query('select public.vetit_withdraw_account_deletion($1,$2) r',[id,confirmation])).rows[0].r,true);
 const queue=(uid,admin=false,afterAt=null,afterId=null)=>as('authenticated',uid,admin,async c=>(await c.query('select public.vetit_admin_deletion_request_queue($1,$2) r',[afterAt,afterId])).rows[0].r);
 try{
  assert.deepEqual(await row("select current_database() name,host(inet_server_addr()) host"),{name:'vetit_payment_inbox_scratch',host:'127.0.0.1'});
  assert.equal((await row("select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p','v','m','f','S')")).n,0);
  for(const fixture of fixtures)await q(fixture);
  for(const actor of [a,b,staff])await q('insert into auth.users values($1,$2)',[actor,'private-synthetic@example.invalid']);
  const transaction=randomUUID();await q('insert into public.synthetic_transactions values($1,$2,$3)',[transaction,a,'paid']);
  assert.deepEqual(await status(a),{state:'not_requested',accountId:a});
  assert.deepEqual(await status(null),{state:'restricted'});
  assert.deepEqual(await submit(null),{state:'restricted'});
  assert.deepEqual(await submit(a,'DELETE'),{state:'invalid_request'});
  assert.deepEqual(await submit(a,null),{state:'invalid_request'});
  const [first,retry]=await Promise.all([submit(a),submit(a)]);
  assert.equal(first.state,'requested');assert.equal(first.accountId,a);assert.deepEqual(first,retry);assert.deepEqual(await status(a),first);
  assert.deepEqual(await status(b),{state:'not_requested',accountId:b});
  assert.deepEqual(await status(staff,true),{state:'not_requested',accountId:staff});
  assert.equal((await row('select count(*)::int n from vetit_privacy_intake.deletion_requests')).n,1);
  assert.deepEqual(await queue(a),{state:'restricted'});assert.deepEqual(await queue(null,true),{state:'restricted'});
  const initial=await queue(staff,true);assert.deepEqual(initial,{state:'available',more:false,rows:[{accountId:a,requestId:first.requestId,requestedAt:first.requestedAt}]});
  assert.doesNotMatch(JSON.stringify(initial),/private-synthetic|email|confirmation/);
  assert.deepEqual(await queue(staff,true,first.requestedAt,null),{state:'invalid_request'});
  assert.deepEqual(await withdraw(b,first.requestId),{state:'stale'});
  assert.deepEqual(await withdraw(staff,first.requestId,'WITHDRAW REQUEST',true),{state:'stale'});
  assert.deepEqual(await withdraw(a,first.requestId,'DELETE'),{state:'invalid_request'});
  assert.deepEqual(await withdraw(a,null),{state:'invalid_request'});
  const [withdrawn,withdrawRetry]=await Promise.all([withdraw(a,first.requestId),withdraw(a,first.requestId)]);
  assert.equal(withdrawn.state,'withdrawn');assert.equal(withdrawn.requestId,first.requestId);assert.equal(withdrawn.requestedAt,first.requestedAt);
  assert.deepEqual(withdrawn,withdrawRetry);assert.deepEqual(await status(a),withdrawn);
  assert.deepEqual(await queue(staff,true),{state:'available',rows:[],more:false});
  assert.deepEqual(await submit(a),{state:'stale'});
  const [renewed,renewRetry]=await Promise.all([submit(a,'REQUEST DELETION',false,first.requestId),submit(a,'REQUEST DELETION',false,first.requestId)]);
  assert.equal(renewed.state,'requested');assert.notEqual(renewed.requestId,first.requestId);assert.deepEqual(renewed,renewRetry);
  assert.deepEqual(await withdraw(a,first.requestId),{state:'stale'});assert.deepEqual(await submit(a),{state:'stale'});
  assert.deepEqual(await status(a),renewed);
  assert.deepEqual(await queue(staff,true),{state:'available',more:false,rows:[{accountId:a,requestId:renewed.requestId,requestedAt:renewed.requestedAt}]});
  await assert.rejects(as('vetit_privacy_intake_writer',a,false,c=>c.query('insert into vetit_privacy_intake.deletion_requests(account_id,generation,previous_request_id) values($1,3,$2)',[a,renewed.requestId])),e=>e.code==='23503');
  await assert.rejects(as('vetit_privacy_intake_writer',b,false,c=>c.query('insert into vetit_privacy_intake.deletion_withdrawals(account_id,request_id) values($1,$2)',[a,renewed.requestId])),e=>e.code==='42501');
  await assert.rejects(as('anon',a,false,c=>c.query("select public.vetit_withdraw_account_deletion($1,'WITHDRAW REQUEST')",[renewed.requestId])),e=>e.code==='42501');
  await assert.rejects(as('vetit_privacy_intake_writer',a,false,c=>c.query('update vetit_privacy_intake.deletion_withdrawals set withdrawn_at=now()')),e=>e.code==='42501');
  await assert.rejects(as('vetit_privacy_intake_writer',a,false,c=>c.query('delete from vetit_privacy_intake.deletion_withdrawals')),e=>e.code==='42501');
  for(let i=0;i<26;i++){const id=randomUUID();await q('insert into auth.users values($1,$2)',[id,'private-synthetic@example.invalid']);assert.equal((await submit(id)).state,'requested');}
  const page=await queue(staff,true);assert.equal(page.rows.length,25);assert.equal(page.more,true);
  const last=page.rows.at(-1),second=await queue(staff,true,last.requestedAt,last.requestId);assert.equal(second.rows.length,2);assert.equal(second.more,false);assert.equal(new Set([...page.rows,...second.rows].map(r=>r.requestId)).size,27);
  await assert.rejects(as('anon',a,false,c=>c.query('select public.vetit_my_deletion_request_status()')),e=>e.code==='42501');
  await assert.rejects(as('anon',a,false,c=>c.query("select public.vetit_request_account_deletion('REQUEST DELETION')")),e=>e.code==='42501');
  await assert.rejects(as('authenticated',a,false,c=>c.query('select * from vetit_privacy_intake.deletion_requests')),e=>e.code==='42501');
  await assert.rejects(as('vetit_privacy_intake_writer',a,false,c=>c.query('insert into vetit_privacy_intake.deletion_requests(account_id,generation) values($1,1)',[b])),e=>e.code==='42501');
  await assert.rejects(as('vetit_privacy_intake_writer',staff,true,c=>c.query('update vetit_privacy_intake.deletion_requests set requested_at=now()')),e=>e.code==='42501');
  await assert.rejects(as('vetit_privacy_intake_writer',staff,true,c=>c.query('delete from vetit_privacy_intake.deletion_requests')),e=>e.code==='42501');
  await assert.rejects(as('vetit_privacy_intake_writer',staff,true,c=>c.query('delete from auth.users')),e=>e.code==='42501');
  await assert.rejects(as('vetit_privacy_intake_writer',staff,true,c=>c.query('select email from auth.users')),e=>e.code==='42501');
  await assert.rejects(as('vetit_privacy_intake_writer',staff,true,c=>c.query("update public.synthetic_transactions set state='cancelled'")),e=>e.code==='42501');
  assert.equal((await row('select count(*)::int n from vetit_privacy_intake.deletion_requests')).n,28);
  assert.equal((await row('select count(*)::int n from vetit_privacy_intake.deletion_withdrawals')).n,1);
  assert.equal((await row('select count(*)::int n from auth.users')).n,29);
  assert.equal((await row('select state from public.synthetic_transactions where id=$1',[transaction])).state,'paid');
  const role=await row("select rolcanlogin,rolbypassrls,rolsuper,pg_has_role('authenticated','vetit_privacy_intake_writer','MEMBER') member from pg_roles where rolname='vetit_privacy_intake_writer'");
  assert.deepEqual(role,{rolcanlogin:false,rolbypassrls:false,rolsuper:false,member:false});
  console.log('Account deletion intake: owner isolation, immutable concurrent receipt/withdrawal/renewal, stale action denial, bounded pending staff queue, no Auth/transaction access or mutation passed.');
 }finally{await pool.end();}
}
