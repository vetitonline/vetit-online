import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createTestProductReturn,routineReturnMarketDay} from '../src/lib/payments/test-product-return.server.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),key={providerOrderId:'order_Synthetic',orderItemId:id(1),requestId:id(2)};
const cfg={enabled:true,databaseMode:'disposable-test',environment:'test',accountId:'acc_Synthetic',readLockedRestockPolicy:async()=>null};
test('India budget day changes at exact local midnight, independent of runtime timezone',()=>{
 assert.equal(routineReturnMarketDay(Date.parse('2026-12-31T18:29:59.999Z')),'2026-12-31');
 assert.equal(routineReturnMarketDay(Date.parse('2026-12-31T18:30:00.000Z')),'2027-01-01');
 assert.equal(routineReturnMarketDay(Date.parse('2026-12-30T23:59:59.999Z')),'2026-12-31');
 for(const t of [null,-1,NaN,Infinity,1.5,'0',Number.MAX_SAFE_INTEGER])assert.throws(()=>routineReturnMarketDay(t),/not confirmed/);
});
test('capacity opt-in and server-only evidence fail closed without opening a connection',async()=>{
 let connects=0;const pool={connect:async()=>{connects++;throw Error('unexpected');}};
 const disabled=createTestProductReturn({...cfg,pool,readLockedAutomationEvidence:async()=>null});
 assert.deepEqual(await disabled.holdRoutineCapacity(key),{state:'manual_review',reason:'routine_capacity_disabled'});
 const noEvidence=createTestProductReturn({...cfg,pool,capacityMode:'synthetic-rehearsal'});
 assert.deepEqual(await noEvidence.holdRoutineCapacity(key),{state:'manual_review',reason:'automation_evidence_unavailable'});
 const active=createTestProductReturn({...cfg,pool,capacityMode:'synthetic-rehearsal',readLockedAutomationEvidence:async()=>null});
 for(const invalid of [{...key,amountMinor:1},{...key,inspectionId:id(3)},{...key,day:'2026-12-31'},{...key,providerOrderId:'production'},null])await assert.rejects(()=>active.holdRoutineCapacity(invalid),/not confirmed/);
 for(const bad of [{enabled:false},{environment:'live'},{databaseMode:'hosted'},{accountId:'bad'}])assert.throws(()=>createTestProductReturn({...cfg,pool,...bad}),/not confirmed/);
 assert.equal(connects,0);
});
test('wrong database or remote server is rejected inside transaction before any evidence or capacity read',async()=>{
 for(const db of [{database_name:'vetit_payment_inbox_scratch',host:'10.0.0.2'},{database_name:'vetit_online',host:'127.0.0.1'}]){
  const queries=[];let released=false,evidence=0;
  const pool={connect:async()=>({query:async sql=>{queries.push(sql);return {rows:sql.startsWith('select current_database')?[db]:[]};},release:bad=>{released=bad;}})};
  const active=createTestProductReturn({...cfg,pool,capacityMode:'synthetic-rehearsal',readLockedAutomationEvidence:async()=>{evidence++;}});
  await assert.rejects(()=>active.holdRoutineCapacity(key),/not confirmed/);
  assert.deepEqual(queries,['begin isolation level read committed','select current_database() as database_name, host(inet_server_addr()) as host','rollback']);assert.equal(released,true);assert.equal(evidence,0);
 }
});
test('SQL guards atomic scoped cap advance, duplicate identities, immutable evidence and no money or stock mutation',()=>{
 const sql=readFileSync(new URL('../docs/offline/payment-return-capacity-budget.sql',import.meta.url),'utf8');
 assert.match(sql,/current_database\(\) <> 'vetit_payment_inbox_scratch'/);
 assert.match(sql,/host\(inet_server_addr\(\)\) is distinct from '127.0.0.1'/);
 assert.match(sql,/held_minor between 0 and limit_minor/);
 assert.match(sql,/set held_minor=l.held_minor\+new.amount_minor/);
 assert.match(sql,/l.held_minor<=l.limit_minor-new.amount_minor/);
 for(const field of ['provider_order_id','order_item_id','inspection_id'])assert.ok(sql.includes('unique(provider,environment,account_id,'+field+')'));
 assert.match(sql,/routine_return_capacity_guard after insert/);assert.match(sql,/pg_trigger_depth\(\)=2/);assert.match(sql,/new.held_minor>old.held_minor/);
 assert.match(sql,/from public,anon,authenticated,service_role/);
 assert.doesNotMatch(sql,/insert into vetit_payments\.(?:return_requests|refund_requests)|update public\.(?:orders|payments|inventory_levels)|delete from public\./);
 const adapter=readFileSync(new URL('../src/lib/payments/test-product-return.server.js',import.meta.url),'utf8');
 const section=adapter.slice(adapter.indexOf('async function holdRoutineCapacity'),adapter.indexOf('// Approved item quantity'));
 assert.match(section,/routine_return_daily_limits.*for update/);
 assert.match(section,/await planLocked\(client,s,x,checkedAt\)/);
 assert.match(section,/used!==Number\(budget.held_minor\)/);
 assert.match(section,/executionApproved:false/);
 assert.doesNotMatch(section,/lookup\.|refund_requests.*insert|inventory_levels.*update/);
});
