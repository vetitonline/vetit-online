import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createUnpaidHoldExpiryWorker as worker,createUnpaidHoldExpiryLoop as loop} from '../src/lib/commerce/checkout-hold-expiry.server.js';
const fixture=({target={name:'vetit_checkout_hold_scratch',local:true},unpaid=true,batches=[{released:2,has_more:false,fresh:true,enabled:false}],errorAt='',deferred}={})=>{
 const statements=[],released=[];let connections=0;
 const pool={async connect(){const i=connections++;const current=batches[Math.min(i,batches.length-1)];
  return {async query(sql){
   statements.push(sql);
   if(errorAt&&sql.startsWith(errorAt))throw Object.assign(Error('private diagnostics'),{code:'40001'});
   if(sql.includes('current_database'))return{rows:[target]};
   if(sql.includes("to_regclass('vetit_payments"))return{rows:[{unpaid}]};
   if(sql.includes('drain_unpaid_api_expiries')){if(deferred)await deferred;return{rows:[{released:current.released}]};}
   if(sql.includes('checkout_hold_api_gate'))return{rows:[current]};
   return{rows:[]};
  },release(destroy){released.push(destroy);}};
 }};
 return{pool,statements,released,connections:()=>connections};
};
const build=(f,options={})=>worker({pool:f.pool,enabled:true,environment:'test',databaseMode:'disposable-local',...options});
test('disabled and invalid configurations never contact a database',async()=>{
 const f=fixture();
 assert.deepEqual(await worker({pool:f.pool}).runCycle(),{state:'disabled',released:0,batches:[]});
 assert.throws(()=>build(f,{environment:'production'}));assert.throws(()=>build(f,{databaseMode:'hosted-test'}));assert.throws(()=>build(f,{maxBatches:5}));assert.equal(f.connections(),0);
});
test('wrong database or non-loopback server denied before any mutation',async()=>{
 for(const target of [{name:'postgres',local:true},{name:'vetit_checkout_hold_scratch',local:false}]){
  const f=fixture({target}),r=await build(f).runCycle();
  assert.equal(r.state,'attention_required');assert.equal(r.reason,'not_disposable_local_database');assert.equal(f.statements.length,1);assert.equal(r.released,0);
 }
});
test('worker drains existing expired holds while creation gate is closed, commits only bounded aggregate receipt',async()=>{
 const f=fixture(),r=await build(f).runCycle();
 assert.deepEqual(r,{state:'drained',released:2,batches:[{released:2,hasMore:false,gateEnabled:false,drainVerified:true}]});
 assert.ok(f.statements.indexOf('commit')>f.statements.findIndex(s=>s.includes('checkout_hold_api_gate')));
 assert.ok(f.statements.some(s=>s.includes("statement_timeout='5s'")));
 assert.ok(f.statements.some(s=>s.includes("lock_timeout='2s'")));
 assert.deepEqual(f.released,[false]);assert.doesNotMatch(f.statements.join(' '),/update vetit_stock.checkout_hold_api_gate/i);
});
test('backlog drains over separate atomic batches, and hard batch cap reports backlog',async()=>{
 const first={released:25,has_more:true,fresh:false,enabled:true},last={released:4,has_more:false,fresh:true,enabled:true};
 let f=fixture({batches:[first,last]}),r=await build(f).runCycle();
 assert.equal(r.state,'drained');assert.equal(r.released,29);assert.equal(f.connections(),2);
 f=fixture({batches:[first]});r=await build(f,{maxBatches:2}).runCycle();
 assert.equal(r.state,'bounded');assert.equal(r.released,50);assert.equal(r.reason,'expiry_backlog_remains');assert.equal(f.connections(),2);
});
test('payment binding table prevents all drains and returns a private reason',async()=>{
 const f=fixture({unpaid:false}),r=await build(f).runCycle();
 assert.equal(r.reason,'payment_aware_recovery_required');assert.equal(f.statements.some(s=>s.includes('drain_unpaid_api_expiries')),false);assert.ok(f.statements.includes('rollback'));
});
test('malformed or contradictory batch receipt rolls back and never claims released stock',async()=>{
 for(const b of [{released:26,has_more:false,fresh:true,enabled:true},{released:1,has_more:true,fresh:true,enabled:true},{released:1,has_more:false,fresh:false,enabled:true}]){
  const f=fixture({batches:[b]}),r=await build(f).runCycle();assert.equal(r.reason,'invalid_batch_receipt');assert.equal(r.released,0);assert.ok(f.statements.includes('rollback'));assert.equal(f.statements.includes('commit'),false);
 }
});
test('commit uncertainty is not replayed or counted and connection is discarded',async()=>{
 const f=fixture({errorAt:'commit'}),r=await build(f).runCycle();assert.equal(r.state,'uncertain');assert.equal(r.reason,'commit_not_confirmed');assert.equal(r.released,0);assert.equal(f.connections(),1);assert.deepEqual(f.released,[true]);assert.doesNotMatch(JSON.stringify(r),/private diagnostics/);
});
test('simultaneous worker cycles share exactly one in-flight batch',async()=>{
 let release;const f=fixture({deferred:new Promise(r=>release=r)}),w=build(f);
 const a=w.runCycle(),b=w.runCycle();assert.equal(a,b);release();assert.deepEqual(await a,await b);assert.equal(f.connections(),1);
});
test('explicit loop does not auto-start or overlap; stop cancels next tick',async()=>{
 let unblock;const calls=[],timers=[],cancelled=[];
 const supervisor=loop({enabled:true,worker:{runCycle:()=>{calls.push('cycle');return new Promise(r=>unblock=r);}},onResult:r=>calls.push(r.state),schedule:(fn,ms)=>{timers.push({fn,ms});return timers.length;},cancel:id=>cancelled.push(id)});
 assert.deepEqual(supervisor.snapshot(),{running:false,cycleActive:false,scheduled:false});assert.equal(calls.length,0);
 assert.equal(supervisor.start(),true);assert.equal(supervisor.start(),false);await Promise.resolve();assert.equal(calls.length,1);assert.equal(timers.length,0);
 unblock({state:'drained'});await new Promise(r=>setImmediate(r));assert.equal(timers.length,1);assert.equal(timers[0].ms,30000);
 await supervisor.stop();assert.deepEqual(cancelled,[1]);assert.equal(supervisor.snapshot().running,false);
 const off=loop({worker:{runCycle:()=>{throw Error('never');}}});assert.equal(off.start(),false);
});
test('stopping during cycle waits for settlement and does not schedule again',async()=>{
 let unblock;let timers=0;const l=loop({enabled:true,worker:{runCycle:()=>new Promise(r=>unblock=r)},schedule:()=>++timers});
 l.start();await Promise.resolve();const stopped=l.stop();assert.equal(l.snapshot().running,false);unblock({state:'uncertain'});await stopped;assert.equal(timers,0);assert.equal(l.snapshot().cycleActive,false);
});
test('SQL proposal keeps drain private, bounded release/heartbeat gate, no public scheduler or payment-aware integration',()=>{
 const sql=fs.readFileSync(new URL('../supabase/test-project/checkout-hold-bridge.proposal.sql',import.meta.url),'utf8');
 assert.match(sql,/create function vetit_stock.drain_unpaid_api_expiries\(\)/);assert.match(sql,/revoke execute on function vetit_stock.drain_unpaid_api_expiries\(\) from public,anon,authenticated/);
 assert.match(sql,/last_drained_at=[\s\S]*then null else clock_timestamp\(\) end/);assert.match(sql,/enabled boolean not null default false/);assert.doesNotMatch(sql,/cron.schedule/);
});
test('explicit rehearsal launcher accepts only local operator configuration and rejects inherited database targets',async()=>{
 const {parseRehearsalOptions}=await import('../scripts/run-checkout-hold-expiry-rehearsal.mjs');
 const env={VETIT_HOLD_EXPIRY_REHEARSAL:'1',VETIT_HOLD_REHEARSAL_PORT:'55432',VETIT_HOLD_REHEARSAL_USER:'vetit_local'};
 assert.deepEqual(parseRehearsalOptions(['--once'],env),{mode:'--once',port:55432,user:'vetit_local',module:undefined});
 for(const flags of [[],['--loop','--once'],['--host','production']])assert.throws(()=>parseRehearsalOptions(flags,env));
 for(const change of [{VETIT_HOLD_EXPIRY_REHEARSAL:'0'},{VETIT_HOLD_REHEARSAL_PORT:'0'},{VETIT_HOLD_REHEARSAL_USER:''},{PGHOST:'external.example'},{PGOPTIONS:'anything'},{DATABASE_URL:'anything'},{VETIT_LOCAL_PG_MODULE:'relative.js'}])assert.throws(()=>parseRehearsalOptions(['--loop'],{...env,...change}));
});
test('stopping immediately before the first tick prevents dispatch',async()=>{
 let calls=0;const l=loop({enabled:true,worker:{runCycle:async()=>{calls++;return{state:'drained'};}}});l.start();await l.stop();assert.equal(calls,0);
});
