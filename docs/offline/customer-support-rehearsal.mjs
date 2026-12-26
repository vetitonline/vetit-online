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
   await c.query('begin');assert.ok(['anon','authenticated','vetit_support_writer','vetit_support_staff','vetit_support_customer'].includes(role));await c.query('set local role '+role);
   await c.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[uid??'',JSON.stringify({app_metadata:{vetit_admin:admin},user_metadata:{vetit_admin:true}})]);
   const result=await fn(c);await c.query(commit?'commit':'rollback');return result;
  }catch(e){await c.query('rollback');throw e;}finally{c.release();}
 }
 const submit=(uid,client=nonce,topic='order',message=note)=>as('authenticated',uid,false,async c=>(await c.query('select public.vetit_submit_support_case($1,$2,$3) r',[client,topic,message])).rows[0].r,true);
 const history=(uid,admin=false)=>as('authenticated',uid,admin,async c=>(await c.query('select public.vetit_my_support_cases() r')).rows[0].r);
 const queue=(uid,admin=false,at=null,id=null,view='active')=>as('authenticated',uid,admin,async c=>(await c.query('select public.vetit_admin_support_queue($1,$2,$3) r',[at,id,view])).rows[0].r);
 const staffNote='Synthetic staff update only',customerNote='Synthetic customer follow-up only';
 const follow=(uid,caseId,expected=1,message=customerNote,admin=false)=>as('authenticated',uid,admin,async c=>(await c.query('select public.vetit_followup_support_case($1,$2,$3) r',[caseId,expected,message])).rows[0].r,true);
 const update=(uid,admin,caseId,previous=null,status='acknowledged',message=staffNote)=>as('authenticated',uid,admin,async c=>(await c.query('select public.vetit_staff_update_support_case($1,$2,$3,$4) r',[caseId,previous,status,message])).rows[0].r,true);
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
  assert.deepEqual(await history(a),{state:'available',accountId:a,rows:[{...projected,caseVersion:0,caseStatus:'received',latestUpdate:null}]});
  assert.deepEqual(await history(b),{state:'available',accountId:b,rows:[]});
  assert.deepEqual(await history(staff,true),{state:'available',accountId:staff,rows:[]});
  assert.deepEqual(await queue(a),{state:'restricted'});assert.deepEqual(await queue(null,true),{state:'restricted'});
  const initial=await queue(staff,true);
  assert.deepEqual(initial,{state:'available',more:false,rows:[{caseId:first.caseId,accountId:a,topic:'order',message:note,createdAt:first.createdAt,caseStatus:'received',latestUpdate:null}]});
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
  assert.deepEqual(await queue(staff,true,null,null,'other'),{state:'invalid_request'});
  assert.deepEqual(await queue(staff,true,null,null,'resolved'),{state:'available',rows:[],more:false});
  assert.deepEqual(await update(a,false,first.caseId),{state:'restricted'});
  assert.deepEqual(await update(a,true,first.caseId),{state:'restricted'});
  assert.deepEqual(await update(null,true,first.caseId),{state:'restricted'});
  assert.deepEqual(await update(staff,true,randomUUID()),{state:'not_found'});
  assert.deepEqual(await update(staff,true,first.caseId,null,'resolved'),{state:'invalid_transition'});
  assert.deepEqual(await update(staff,true,first.caseId,null,'refund'),{state:'invalid_request'});
  assert.deepEqual(await update(staff,true,first.caseId,null,'acknowledged','short'),{state:'invalid_request'});
  const [ack,ackRetry]=await Promise.all([update(staff,true,first.caseId),update(staff,true,first.caseId)]);
  assert.equal(ack.state,'updated');assert.equal(ack.caseStatus,'acknowledged');assert.equal(ack.previousEventId,null);assert.deepEqual(ack,ackRetry);
  assert.equal(ack.latestUpdate.message,staffNote);
  assert.deepEqual(await update(b,true,first.caseId),{state:'stale'});
  assert.deepEqual(await update(staff,true,first.caseId,null,'escalated'),{state:'stale'});
  const acknowledged=(await history(a)).rows.find(r=>r.caseId===first.caseId);
  assert.deepEqual(acknowledged,{...projected,caseVersion:1,caseStatus:'acknowledged',latestUpdate:{updatedAt:ack.latestUpdate.updatedAt,message:staffNote}});
  assert.doesNotMatch(JSON.stringify(acknowledged),new RegExp(staff+'|'+ack.latestUpdate.eventId));
  assert.equal((await history(b)).rows[0].caseStatus,'received');
  const showing=(await queue(staff,true)).rows.find(r=>r.caseId===first.caseId);
  assert.equal(showing.caseStatus,'acknowledged');assert.deepEqual(showing.latestUpdate,ack.latestUpdate);
  const [escalated,escRetry]=await Promise.all([update(staff,true,first.caseId,ack.latestUpdate.eventId,'escalated'),update(staff,true,first.caseId,ack.latestUpdate.eventId,'escalated')]);
  assert.equal(escalated.state,'updated');assert.equal(escalated.caseStatus,'escalated');assert.deepEqual(escalated,escRetry);
  assert.deepEqual(await update(staff,true,first.caseId,ack.latestUpdate.eventId,'resolved'),{state:'stale'});
  assert.deepEqual(await update(staff,true,first.caseId,escalated.latestUpdate.eventId,'acknowledged'),{state:'invalid_transition'});
  const resolved=await update(staff,true,first.caseId,escalated.latestUpdate.eventId,'resolved','Synthetic completed review only');
  assert.equal(resolved.state,'updated');assert.equal(resolved.caseStatus,'resolved');
  assert.deepEqual(await update(staff,true,first.caseId,resolved.latestUpdate.eventId,'escalated'),{state:'invalid_transition'});
  assert.deepEqual(await update(staff,true,first.caseId,escalated.latestUpdate.eventId,'resolved','Synthetic completed review only'),resolved);
  assert.deepEqual(await submit(a),first);
  assert.equal((await history(a)).rows.find(r=>r.caseId===first.caseId).caseStatus,'resolved');
  assert.equal((await queue(staff,true)).rows.some(r=>r.caseId===first.caseId),false);
  const closed=await queue(staff,true,null,null,'resolved');assert.equal(closed.rows.length,1);assert.equal(closed.rows[0].caseId,first.caseId);assert.deepEqual(closed.rows[0].latestUpdate,resolved.latestUpdate);
  assert.equal(closed.rows[0].caseStatus,'resolved');
  assert.equal((await row('select count(*)::int n from vetit_support_intake.case_events')).n,3);
  assert.deepEqual(await follow(null,first.caseId,3),{state:'restricted'});
  assert.deepEqual(await follow(b,first.caseId,3),{state:'not_found'});
  assert.deepEqual(await follow(staff,first.caseId,3,customerNote,true),{state:'not_found'});
  assert.deepEqual(await follow(a,first.caseId,0),{state:'invalid_request'});
  assert.deepEqual(await follow(a,first.caseId,3,'short'),{state:'invalid_request'});
  assert.deepEqual(await follow(a,first.caseId,2),{state:'stale'});
  const [reopened,reopenRetry]=await Promise.all([follow(a,first.caseId,3),follow(a,first.caseId,3)]);
  assert.equal(reopened.state,'updated');assert.equal(reopened.caseStatus,'reopened');assert.equal(reopened.caseVersion,4);assert.deepEqual(reopened,reopenRetry);
  assert.deepEqual(await follow(a,first.caseId,3,customerNote+' changed'),{state:'stale'});
  assert.deepEqual(await follow(a,first.caseId,4),{state:'invalid_transition'});
  assert.equal((await queue(staff,true,null,null,'resolved')).rows.some(r=>r.caseId===first.caseId),false);
  const activeReopened=(await queue(staff,true)).rows.find(r=>r.caseId===first.caseId);
  assert.equal(activeReopened.caseStatus,'reopened');assert.equal(activeReopened.latestUpdate.message,customerNote);
  assert.deepEqual(await update(staff,true,first.caseId,resolved.latestUpdate.eventId,'acknowledged'),{state:'stale'});
  assert.deepEqual(await update(staff,true,first.caseId,activeReopened.latestUpdate.eventId,'resolved'),{state:'invalid_transition'});
  const newAck=await update(staff,true,first.caseId,activeReopened.latestUpdate.eventId,'acknowledged');
  assert.equal(newAck.caseStatus,'acknowledged');
  const [reply,replyRetry]=await Promise.all([follow(a,first.caseId,5),follow(a,first.caseId,5)]);
  assert.equal(reply.caseStatus,'customer_replied');assert.equal(reply.caseVersion,6);assert.deepEqual(reply,replyRetry);
  const replyRow=(await history(a)).rows.find(r=>r.caseId===first.caseId);
  assert.deepEqual(replyRow,{...projected,caseVersion:6,caseStatus:'customer_replied',latestUpdate:reply.latestUpdate});
  assert.equal((await history(b)).rows[0].caseStatus,'received');
  let version=6;
  for(let i=0;i<3;i++){
   const current=(await queue(staff,true)).rows.find(r=>r.caseId===first.caseId);
   assert.equal((await update(staff,true,first.caseId,current.latestUpdate.eventId,'acknowledged')).state,'updated');
   version++;
   const next=await follow(a,first.caseId,version);assert.equal(next.state,'updated');version++;
  }
  const current=(await queue(staff,true)).rows.find(r=>r.caseId===first.caseId);
  assert.equal((await update(staff,true,first.caseId,current.latestUpdate.eventId,'acknowledged')).state,'updated');version++;
  assert.deepEqual(await follow(a,first.caseId,version),{state:'limited'});
  assert.equal((await history(a)).rows.find(r=>r.caseId===first.caseId).caseVersion,version);
  await assert.rejects(as('anon',a,false,c=>c.query('select public.vetit_followup_support_case($1,3,$2)',[first.caseId,customerNote])),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_customer',a,false,c=>c.query('select actor_id from vetit_support_intake.case_events')),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_customer',a,false,c=>c.query("insert into vetit_support_intake.case_events(case_id,generation,status,actor_id,message) values($1,1,'acknowledged',$2,$3)",[first.caseId,a,customerNote])),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_customer',b,false,c=>c.query("insert into vetit_support_intake.case_events(case_id,generation,status,actor_id,message) values($1,1,'acknowledged',$2,$3)",[first.caseId,b,customerNote])),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_customer',a,false,c=>c.query('delete from vetit_support_intake.case_events')),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_customer',a,false,c=>c.query("update public.synthetic_transactions set state='cancelled'")),e=>e.code==='42501');
  assert.deepEqual(await row("select rolcanlogin,rolbypassrls,rolsuper,pg_has_role('authenticated','vetit_support_customer','MEMBER') member from pg_roles where rolname='vetit_support_customer'"),{rolcanlogin:false,rolbypassrls:false,rolsuper:false,member:false});
  await assert.rejects(as('anon',a,false,c=>c.query("select public.vetit_staff_update_support_case($1,null,'acknowledged',$2)",[first.caseId,staffNote])),e=>e.code==='42501');
  await assert.rejects(as('authenticated',a,false,c=>c.query('select * from vetit_support_intake.case_events')),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_writer',a,false,c=>c.query('select actor_id from vetit_support_intake.case_events')),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_writer',a,false,c=>c.query("insert into vetit_support_intake.case_events(case_id,generation,status,actor_id,message) values($1,1,'acknowledged',$2,$3)",[bcase.caseId,a,staffNote])),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_staff',b,true,c=>c.query("insert into vetit_support_intake.case_events(case_id,generation,status,actor_id,message) values($1,1,'acknowledged',$2,$3)",[bcase.caseId,b,staffNote])),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_staff',staff,true,c=>c.query("insert into vetit_support_intake.case_events(case_id,generation,status,actor_id,message) values($1,1,'resolved',$2,$3)",[bcase.caseId,staff,staffNote])),e=>e.code==='23514');
  await assert.rejects(as('vetit_support_staff',staff,true,c=>c.query("insert into vetit_support_intake.case_events(case_id,generation,previous_event_id,previous_status,status,actor_id,message) values($1,2,$2,'acknowledged','resolved',$3,$4)",[bcase.caseId,ack.latestUpdate.eventId,staff,staffNote])),e=>e.code==='23503');
  await assert.rejects(as('vetit_support_staff',staff,true,c=>c.query("update vetit_support_intake.case_events set message='test modification'")),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_staff',staff,true,c=>c.query('delete from vetit_support_intake.case_events')),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_staff',staff,true,c=>c.query('select email from auth.users')),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_staff',staff,true,c=>c.query("update public.synthetic_transactions set state='cancelled'")),e=>e.code==='42501');
  await assert.rejects(as('vetit_support_staff',staff,true,c=>c.query("update vetit_support_intake.cases set message='test modification'")),e=>e.code==='42501');
  assert.deepEqual(await row("select rolcanlogin,rolbypassrls,rolsuper,pg_has_role('authenticated','vetit_support_staff','MEMBER') member from pg_roles where rolname='vetit_support_staff'"),{rolcanlogin:false,rolbypassrls:false,rolsuper:false,member:false});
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
  // Explicitly synthetic historical fixtures in this disposable database only.
  // Same timestamp intentionally exercises the UUID keyset tie-breaker.
  for(let i=0;i<24;i++)await q("insert into vetit_support_intake.cases(account_id,client_request_id,topic,message,created_at) values($1,$2,'other',$3,'2020-01-01T00:00:00Z')",[a,randomUUID(),note]);
  const listCases=(uid,admin=false,at=null,id=null)=>as('authenticated',uid,admin,async c=>(await c.query('select public.vetit_my_support_case_page($1,$2) r',[at,id])).rows[0].r);
  const thread=(uid,admin,caseId,before=null,staffView=false)=>as('authenticated',uid,admin,async c=>(await c.query(staffView?'select public.vetit_admin_support_case_thread($1,$2) r':'select public.vetit_my_support_case_thread($1,$2) r',[caseId,before])).rows[0].r);
  const firstPage=await listCases(a);assert.equal(firstPage.state,'available');assert.equal(firstPage.accountId,a);assert.equal(firstPage.rows.length,20);assert.equal(firstPage.more,true);
  const cursor=firstPage.rows.at(-1),olderCases=await listCases(a,false,cursor.createdAt,cursor.caseId);
  assert.equal(olderCases.rows.length,9);assert.equal(olderCases.more,false);
  assert.equal(new Set([...firstPage.rows,...olderCases.rows].map(x=>x.caseId)).size,29);
  assert.doesNotMatch(JSON.stringify(firstPage),/message|clientRequestId|actorId/);
  assert.equal((await listCases(b)).rows.length,1);
  assert.deepEqual(await listCases(staff,true),{state:'available',accountId:staff,rows:[],more:false});
  assert.deepEqual(await listCases(a,false,cursor.createdAt,null),{state:'invalid_request'});
  const oldId=olderCases.rows.at(-1).caseId;
  assert.deepEqual(await thread(a,false,oldId),{state:'available',accountId:a,caseId:oldId,topic:'other',createdAt:olderCases.rows.at(-1).createdAt,caseVersion:0,caseStatus:'received',initialMessage:note,events:[],more:false});
  // Build a long, valid immutable conversation as the disposable fixture
  // owner; quota tests above use real authenticated RPC calls.
  let previous=null,prevStatus=null;
  for(let generation=1;generation<=23;generation++){
   const status=generation%2===1?'acknowledged':'customer_replied';
   const added=await row('insert into vetit_support_intake.case_events(case_id,generation,previous_event_id,previous_status,status,actor_id,message) values($1,$2,$3,$4,$5,$6,$7) returning event_id',[oldId,generation,previous,prevStatus,status,generation%2===1?staff:a,'Synthetic conversation '+generation]);
   previous=added.event_id;prevStatus=status;
  }
  const conversation=await thread(a,false,oldId);assert.equal(conversation.caseVersion,23);assert.equal(conversation.caseStatus,'acknowledged');assert.equal(conversation.events.length,20);assert.equal(conversation.events[0].version,23);assert.equal(conversation.events.at(-1).version,4);assert.equal(conversation.more,true);
  assert.equal(conversation.initialMessage,note);assert.equal(conversation.events[0].message,'Synthetic conversation 23');
  const olderThread=await thread(a,false,oldId,4);assert.deepEqual(olderThread.events.map(x=>x.version),[3,2,1]);assert.equal(olderThread.more,false);
  assert.doesNotMatch(JSON.stringify(conversation),new RegExp(staff+'|'+previous+'|actorId|eventId|clientRequestId'));
  assert.deepEqual(await thread(b,false,oldId),{state:'not_found'});
  assert.deepEqual(await thread(staff,true,oldId),{state:'not_found'});
  assert.deepEqual(await thread(a,false,oldId,null,true),{state:'restricted'});
  assert.deepEqual(await thread(staff,true,oldId,null,true),conversation);
  assert.deepEqual(await thread(a,false,oldId,1),{state:'invalid_request'});
  assert.deepEqual(await thread(a,false,oldId,24),{state:'invalid_request'});
  await assert.rejects(as('anon',a,false,c=>c.query('select public.vetit_my_support_case_page()')),e=>e.code==='42501');
  await assert.rejects(as('authenticated',a,false,c=>c.query('select vetit_support_intake.read_case_thread($1,null,true)',[oldId])),e=>e.code==='42501');
  // A second customer with unused follow-up quota proves that an older
  // case can be reopened via the existing mutation and exact thread, without
  // depending on the recent-20 endpoint or exposing another owner's data.
  for(let i=0;i<21;i++)await q("insert into vetit_support_intake.cases(account_id,client_request_id,topic,message,created_at) values($1,$2,'order',$3,'2020-01-01T00:00:00Z')",[b,randomUUID(),note]);
  const bfirst=await listCases(b),bend=bfirst.rows.at(-1),btail=await listCases(b,false,bend.createdAt,bend.caseId);
  assert.equal(bfirst.rows.length,20);assert.equal(btail.rows.length,2);
  const historical=btail.rows.at(-1).caseId;
  assert.equal((await history(b)).rows.some(r=>r.caseId===historical),false);
  const oldAck=await update(staff,true,historical),oldResolved=await update(staff,true,historical,oldAck.latestUpdate.eventId,'resolved');
  const oldBefore=await thread(b,false,historical);assert.equal(oldBefore.caseVersion,2);assert.equal(oldBefore.caseStatus,'resolved');
  assert.deepEqual(await follow(a,historical,2),{state:'not_found'});
  const [oldReopen,oldRetry]=await Promise.all([follow(b,historical,2),follow(b,historical,2)]);
  assert.equal(oldReopen.caseVersion,3);assert.equal(oldReopen.caseStatus,'reopened');assert.deepEqual(oldReopen,oldRetry);
  const oldAfter=await thread(b,false,historical);assert.equal(oldAfter.caseVersion,3);
  assert.deepEqual(oldAfter.events[0],{version:3,status:'reopened',message:oldReopen.latestUpdate.message,createdAt:oldReopen.latestUpdate.updatedAt});
  assert.deepEqual(await thread(a,false,historical),{state:'not_found'});
  assert.deepEqual(await update(staff,true,historical,oldResolved.latestUpdate.eventId,'escalated'),{state:'stale'});
  assert.equal((await history(b)).rows.some(r=>r.caseId===historical),false);
  let activePage=await queue(staff,true),activeOld=activePage.rows.find(r=>r.caseId===historical);
  while(!activeOld&&activePage.more){const end=activePage.rows.at(-1);activePage=await queue(staff,true,end.createdAt,end.caseId);activeOld=activePage.rows.find(r=>r.caseId===historical);}
  assert.equal(activeOld?.caseStatus,'reopened');
  const readAck=await update(staff,true,historical,activeOld.latestUpdate.eventId,'acknowledged');assert.equal(readAck.state,'updated');
  const historicalReply=await follow(b,historical,4,'Synthetic historical reply');assert.equal(historicalReply.caseStatus,'customer_replied');assert.equal(historicalReply.caseVersion,5);
  assert.deepEqual((await thread(b,false,historical)).events[0],{version:5,status:'customer_replied',message:historicalReply.latestUpdate.message,createdAt:historicalReply.latestUpdate.updatedAt});
  assert.equal((await row('select state from public.synthetic_transactions where id=$1',[transaction])).state,'paid');
  console.log('Support intake: concurrent idempotency, owner isolation, verified administrator queue, bounded submission/pagination, immutable concurrent staff/customer transitions, reopened active queue, follow-up quota, owner-only status, older case pagination, complete private conversation, exact historical follow-up and reopening, and no Auth/commerce access passed.');
 }finally{await pool.end();}
}
