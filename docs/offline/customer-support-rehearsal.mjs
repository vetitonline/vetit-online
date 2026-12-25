import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
const fixtures=['account-deletion-baseline.sql','../../supabase/test-project/customer-support-intake.proposal.sql'].map(p=>readFileSync(new URL(p,import.meta.url),'utf8'));
for(const sql of fixtures)assert.ok(sql.includes("current_database()<>'vetit_payment_inbox_scratch'")&&sql.includes("host(inet_server_addr()) is distinct from '127.0.0.1'"));
if(process.argv[2]==='--check-fixtures')console.log('Support intake fixture guards checked.');
else await run();
async function run(){
 const password=process.env.VETIT_PAYMENT_SCRATCH_PASSWORD;if(!password)throw Error('Dedicated local password required');
 const {default:pg}=await import('pg');const pool=new pg.Pool({host:'127.0.0.1',port:53672,user:'vetit_test',database:'vetit_payment_inbox_scratch',password,max:5,statement_timeout:8000,connectionTimeoutMillis:3000});
 const q=(sql,args=[])=>pool.query(sql,args),row=async(sql,args=[])=>(await q(sql,args)).rows[0];
 const a=randomUUID(),b=randomUUID(),staff=randomUUID(),nonce=randomUUID(),note='Synthetic support description only';
 async function as(role,uid,admin,fn,commit=false){
  const c=await pool.connect();try{
   await c.query('begin');assert.ok(['anon','authenticated','vetit_support_writer'].includes(role));await c.query('set local role '+role);
   await c.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[uid??'',JSON.stringify({app_metadata:{vetit_admin:admin},user_metadata:{vetit_admin:true}})]);
   const result=await fn(c);await c.query(commit?'commit':'rollback');return result;
  }catch(e){await c.query('rollback');throw e;}finally{c.release();}
 }
 const submit=(uid,client=nonce,topic='order',message=note)=>as('authenticated',uid,false,async c=>(await c.query('select public.vetit_submit_support_case($1,$2,$3) r',[client,topic,message])).rows[0].r,true);
 const history=(uid,admin=false)=>as('authenticated',uid,admin,async c=>(await c.query('select public.vetit_my_support_cases() r')).rows[0].r);
 const queue=(uid,admin=false,at=null,id=null)=>as('authenticated',uid,admin,async c=>(await c.query('select public.vetit_admin_support_queue($1,$2) r',[at,id])).rows[0].r);
 try{
  assert.deepEqual(await row("select current_database() name,host(inet_server_addr()) host"),{name:'vetit_payment_inbox_scratch',host:'127.0.0.1'});
  assert.equal((await row("select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p','v','m','f','S')")).n,0);
  for(const fixture of fixtures)await q(fixture);
  for(const actor of [a,b,staff])await q('insert into auth.users values($1,$2)',[actor,'private-synthetic@example.invalid']);
  const transaction=randomUUID();await q('insert into public.synthetic_transactions values($1,$2,$3)',[transaction,a,'paid']);
  assert.deepEqual(await history(a),{state:'available',accountId:a,rows:[]});
  assert.deepEqual(await history(null),{state:'restricted'});
  assert.deepEqual(await submit(null),{state:'restricted'});
  for(const invalid of [[null,'order',note],[nonce,'bogus',note],[nonce,'order','short'],[nonce,'order','x'.repeat(501)],[nonce,'order','bad\nmessage value'],[nonce,'order',' '+note],[nonce,'order',null]])assert.deepEqual(await submit(a,...invalid),{state:'invalid_request'});
  const [first,retry]=await Promise.all([submit(a),submit(a)]);
  assert.equal(first.state,'received');assert.equal(first.accountId,a);assert.equal(first.clientRequestId,nonce);assert.deepEqual(first,retry);
  assert.deepEqual(await submit(a,nonce,'delivery',note),{state:'conflict'});
  assert.deepEqual(await submit(a,nonce,'order',note+' changed'),{state:'conflict'});
  const {state,accountId,...projected}=first;
  assert.deepEqual(await history(a),{state:'available',accountId:a,rows:[projected]});
  assert.deepEqual(await history(b),{state:'available',accountId:b,rows:[]});
  assert.deepEqual(await history(staff,true),{state:'available',accountId:staff,rows:[]});
  assert.deepEqual(await queue(a),{state:'restricted'});assert.deepEqual(await queue(null,true),{state:'restricted'});
  const initial=await queue(staff,true);
  assert.deepEqual(initial,{state:'available',more:false,rows:[{caseId:first.caseId,accountId:a,topic:'order',message:note,createdAt:first.createdAt}]});
  assert.doesNotMatch(JSON.stringify(initial),/private-synthetic|clientRequestId/);
  assert.deepEqual(await queue(staff,true,first.createdAt,null),{state:'invalid_request'});
  const bcase=await submit(b);assert.equal(bcase.state,'received');assert.notEqual(bcase.caseId,first.caseId);
  const burst=await Promise.all(Array.from({length:8},()=>submit(a,randomUUID(),'delivery',note)));
  assert.equal(burst.filter(x=>x.state==='received').length,4);assert.equal(burst.filter(x=>x.state==='limited').length,4);
  assert.deepEqual(await submit(a),first);assert.equal((await history(a)).rows.length,5);
  for(let i=0;i<22;i++){const person=randomUUID();await q('insert into auth.users values($1,$2)',[person,'private-synthetic@example.invalid']);assert.equal((await submit(person,randomUUID(),'other',note)).state,'received');}
  const page=await queue(staff,true);assert.equal(page.rows.length,25);assert.equal(page.more,true);
  const last=page.rows.at(-1),tail=await queue(staff,true,last.createdAt,last.caseId);assert.equal(tail.rows.length,3);assert.equal(tail.more,false);
  assert.equal(new Set([...page.rows,...tail.rows].map(x=>x.caseId)).size,28);
  await assert.rejects(as('anon',a,false,c=>c.query('select public.vetit_my_support_cases()')),e=>e.code==='42501');
  await assert.rejects(as('authenticated',a,false,c=>c.query('select * from vetit_support_intake.cases')),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_writer',a,false,c=>c.query('insert into vetit_support_intake.cases(account_id,client_request_id,topic,message) values($1,$2,$3,$4)',[b,randomUUID(),'order',note])),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_writer',staff,true,c=>c.query("update vetit_support_intake.cases set message='test modification'")),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_writer',staff,true,c=>c.query('delete from vetit_support_intake.cases')),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_writer',staff,true,c=>c.query('select email from auth.users')),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_writer',staff,true,c=>c.query("update public.synthetic_transactions set state='cancelled'")),e=>e.code==='42501');
  assert.equal((await row('select count(*)::int n from vetit_support_intake.cases')).n,28);
  assert.equal((await row('select count(*)::int n from auth.users')).n,25);
  assert.equal((await row('select state from public.synthetic_transactions where id=$1',[transaction])).state,'paid');
  assert.deepEqual(await row("select rolcanlogin,rolbypassrls,rolsuper,pg_has_role('authenticated','vetit_support_writer','MEMBER') member from pg_roles where rolname='vetit_support_writer'"),{rolcanlogin:false,rolbypassrls:false,rolsuper:false,member:false});
  console.log('Support intake: concurrent idempotency, owner isolation, verified administrator queue, bounded submission and pagination, immutable receipts and no Auth/commerce access passed.');
 }finally{await pool.end();}
}
