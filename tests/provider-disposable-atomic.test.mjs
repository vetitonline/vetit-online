import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stages} from '../scripts/provider-pilot-readiness.mjs';
import {buildDisposableProviderStep,providerRehearsalFingerprintSql,rehearsalBaselineSql,rehearsalLedgerRow,syntheticStageVersion} from './provider-disposable-atomic.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const candidates=stages.filter(s=>s.id!=='appointment-lifecycle'&&s.restriction!=='disposable_loopback_only');
const entries=Array.from({length:23},(_,i)=>({version:'202601010000'+String(i).padStart(2,'0'),name:'synthetic_'+i,source:'-- synthetic baseline '+i}));
const baseLedger=entries.map(x=>rehearsalLedgerRow(x.version,x.name,x.source));
const build=(i,extra={})=>buildDisposableProviderStep({index:i,source:read(candidates[i].path),baseLedger,schemaBefore:'1'.repeat(32),...extra});

test('seven pinned proposal envelopes produce disposable-only transactions and deliberately synthetic versions',()=>{
 for(const [i,s] of candidates.entries()){
  const sql=build(i);
  assert.match(sql,/Disposable loopback rehearsal only/);assert.match(sql,/inet_server_addr\(\).*127\.0\.0\.1/);assert.match(sql,/current_user<>'vetit_test'/);
  assert.match(sql,/Synthetic predecessor ledger drift or out-of-order step/);
  assert.match(sql,/Synthetic receipt prefix drift/);
  assert.ok(sql.includes(s.sha256));assert.ok(sql.includes(syntheticStageVersion(i)));
  assert.ok(sql.indexOf('lock table supabase_migrations.schema_migrations')<sql.indexOf('do $preflight$'));
  assert.ok(sql.lastIndexOf('insert into supabase_migrations.schema_migrations')<sql.lastIndexOf('insert into vetit_provider_rehearsal.steps'));
  assert.match(sql,/commit;$/);
 }
});
test('only the known 23-row predecessor and pinned candidate bytes are accepted',()=>{
 assert.throws(()=>rehearsalBaselineSql(entries.slice(1)),/23 local/);
 assert.throws(()=>build(0,{source:read(candidates[0].path)+'\n'}),/source drift/);
 assert.throws(()=>build(0,{baseLedger:baseLedger.slice(1)}),/Invalid/);
 assert.throws(()=>build(0,{schemaBefore:'unknown'}),/Invalid/);
 assert.throws(()=>syntheticStageVersion(7),/Unknown/);
 assert.throws(()=>build(0,{injectFault:'yes'}),/Invalid/);
});
test('injected failure is after pinned DDL and before both atomic record inserts; never emitted by default',()=>{
 const sql=build(3,{injectFault:true});
 assert.ok(sql.indexOf('$storage_preflight$')<sql.indexOf('Injected rehearsal failure after DDL'));
 assert.ok(sql.indexOf('Injected rehearsal failure after DDL')<sql.lastIndexOf('insert into supabase_migrations.schema_migrations'));
 assert.ok(sql.includes('schema changed after prior receipt'));
 assert.doesNotMatch(build(3),/Injected rehearsal failure/);
});
test('test ledger and receipt tables are RLS private and fingerprint includes new provider/catalogue schemas',()=>{
 const sql=rehearsalBaselineSql(entries);
 assert.match(sql,/enable row level security/g);assert.match(sql,/revoke all on table vetit_provider_rehearsal.steps from public,anon,authenticated,service_role/);
 assert.match(sql,/Disposable loopback rehearsal only/);
 for(const schema of ['vetit_provider_setup','vetit_provider_services','vetit_provider_activation','vetit_onboarding','vetit_catalogue','auth','storage'])assert.ok(providerRehearsalFingerprintSql.includes("'"+schema+"'"));
});
