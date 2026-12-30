// Test harness only: no hosted executor, no real migration versions, no client
// connection or credentials. The SQL itself refuses every non-disposable DB.
import {createHash} from 'node:crypto';
import {stages} from '../scripts/provider-pilot-readiness.mjs';
import {schemaFingerprintSql as existingFingerprint} from '../scripts/fourteen-step-executor.mjs';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const q=value=>"'"+String(value).replaceAll("'","''")+"'";
const eligible=stages.filter(s=>s.id!=='appointment-lifecycle'&&s.restriction!=='disposable_loopback_only');
const schemaNames="'public','vetit_appointments','vetit_moderation','vetit_onboarding','vetit_catalogue','vetit_provider_setup','vetit_provider_services','vetit_provider_activation','extensions'";
export const providerRehearsalFingerprintSql=existingFingerprint.replaceAll("'public','vetit_appointments','vetit_moderation'",schemaNames);
const guard=`if current_database() !~ '^vetit_disposable_provider_composed_[a-z0-9_]+$' or inet_server_addr() is distinct from '127.0.0.1'::inet or current_user<>'vetit_test' then raise exception 'Disposable loopback rehearsal only';end if;`;
const ledgerSql=`select coalesce(jsonb_agg(jsonb_build_array(version,name,cardinality(statements),
 case when cardinality(statements)=1 then pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1],'UTF8')),'hex') end) order by version),'[]'::jsonb) from supabase_migrations.schema_migrations`;
const receiptSql=`select coalesce(jsonb_agg(jsonb_build_array(step,version,payload_sha256) order by step),'[]'::jsonb) from vetit_provider_rehearsal.steps`;
export const rehearsalDigest=source=>digest(source);

// The rehearsal ledger records local fixture bytes, not hosted ledger bytes.
// Versions beginning 2999 are deliberately impossible release candidates.
export function syntheticStageVersion(index){
 if(!Number.isInteger(index)||index<0||index>=eligible.length)throw Error('Unknown rehearsal stage');
 return '2999010100000'+(index+1);
}
export function rehearsalLedgerRow(version,name,source){return [version,name,1,digest(source)];}
export function rehearsalBaselineSql(entries){
 if(!Array.isArray(entries)||entries.length!==23||new Set(entries.map(e=>e.version)).size!==23||
 entries.some(e=>!/^2026\d{10}$/.test(e.version)||typeof e.name!=='string'||!e.name||typeof e.source!=='string'||!e.source))throw Error('Exact 23 local source fixtures required');
 return `begin;set local standard_conforming_strings=on;
 do $guard$ begin ${guard} end;$guard$;
 create schema supabase_migrations;
 revoke all on schema supabase_migrations from public,anon,authenticated,service_role;
 create table supabase_migrations.schema_migrations(version text primary key,name text not null,statements text[] not null);
 alter table supabase_migrations.schema_migrations enable row level security;
 revoke all on table supabase_migrations.schema_migrations from public,anon,authenticated,service_role;
 insert into supabase_migrations.schema_migrations(version,name,statements) values
 ${entries.map(e=>`(${q(e.version)},${q(e.name)},array[${q(e.source)}]::text[])`).join(',\n')};
 create schema vetit_provider_rehearsal;
 revoke all on schema vetit_provider_rehearsal from public,anon,authenticated,service_role;
 create table vetit_provider_rehearsal.steps(step integer primary key check(step between 1 and 7),version text unique not null,payload_sha256 text not null,schema_hash text not null);
 alter table vetit_provider_rehearsal.steps enable row level security;
 revoke all on table vetit_provider_rehearsal.steps from public,anon,authenticated,service_role;
 commit;`;
}
function unwrap(source){
 // Require exactly the reviewed transaction envelope. Do not normalize or
 // edit internal statements, comments, role clauses or proposal byte content.
 if((source.match(/^begin;\r?$/gm)||[]).length!==1||(source.match(/^commit;\r?$/gm)||[]).length!==1||
 !/^(?:--[^\r\n]*\r?\n|[ \t]*\r?\n)*begin;\r?\n/.test(source)||!/^commit;\r?\n?$/m.test(source)||!source.trimEnd().endsWith('commit;'))throw Error('Unexpected proposal transaction envelope');
 return source.replace(/^begin;\r?$/m,'').replace(/^commit;\r?$/m,'');
}
export function buildDisposableProviderStep({index,source,baseLedger,schemaBefore,injectFault=false}){
 if(!Number.isInteger(index)||index<0||index>=eligible.length||typeof source!=='string'||
  typeof injectFault!=='boolean'||!Array.isArray(baseLedger)||baseLedger.length!==23||
  baseLedger.some(r=>!Array.isArray(r)||r.length!==4||!/^2026\d{10}$/.test(r[0])||typeof r[1]!=='string'||r[2]!==1||!(/^[a-f0-9]{64}$/).test(r[3]))||
  new Set(baseLedger.map(r=>r[0])).size!==23||!(/^[a-f0-9]{32}$/).test(schemaBefore))throw Error('Invalid disposable rehearsal inputs');
 const stage=eligible[index];
 if(digest(source)!==stage.sha256)throw Error('Provider proposal source drift');
 const body=unwrap(source),version=syntheticStageVersion(index);
 const previous=eligible.slice(0,index);
 const expectedLedger=[...baseLedger,...previous.map((s,i)=>[syntheticStageVersion(i),s.id,1,s.sha256])].sort((a,b)=>a[0].localeCompare(b[0]));
 const expectedReceipts=previous.map((s,i)=>[i+1,syntheticStageVersion(i),s.sha256]);
 return `-- SYNTHETIC REHEARSAL ONLY; NEVER RUN AGAINST HOSTED TEST OR PRODUCTION.
 begin;
 set local standard_conforming_strings=on;
 set local lock_timeout='5s';set local statement_timeout='120s';
 set local search_path=pg_catalog,public;
 do $guard$ begin ${guard} end;$guard$;
 select pg_catalog.pg_advisory_xact_lock(861030,2999);
 lock table supabase_migrations.schema_migrations in exclusive mode;
 lock table vetit_provider_rehearsal.steps in exclusive mode;
 do $preflight$
 begin
  if (${ledgerSql}) is distinct from ${q(JSON.stringify(expectedLedger))}::jsonb then raise exception 'Synthetic predecessor ledger drift or out-of-order step';end if;
  if (${receiptSql}) is distinct from ${q(JSON.stringify(expectedReceipts))}::jsonb then raise exception 'Synthetic receipt prefix drift';end if;
  if (${providerRehearsalFingerprintSql}) is distinct from ${q(schemaBefore)} then raise exception 'Synthetic schema changed after preflight';end if;
  ${index? `if (select schema_hash from vetit_provider_rehearsal.steps where step=${index}) is distinct from ${q(schemaBefore)} then raise exception 'Synthetic schema changed after prior receipt';end if;`:''}
  if exists(select 1 from unnest(array['anon','authenticated','service_role']) roles(role) where
   has_schema_privilege(role,'vetit_provider_rehearsal','USAGE') or has_table_privilege(role,'vetit_provider_rehearsal.steps','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) then raise exception 'Synthetic receipts must be private';end if;
 end;$preflight$;
 ${body}
 ${injectFault?"do $fault$ begin raise exception 'Injected rehearsal failure after DDL';end;$fault$;":''}
 set local search_path=pg_catalog,public;
 insert into supabase_migrations.schema_migrations(version,name,statements) values (${q(version)},${q(stage.id)},array[${q(source)}]::text[]);
 insert into vetit_provider_rehearsal.steps(step,version,payload_sha256,schema_hash) values (${index+1},${q(version)},${q(stage.sha256)},(${providerRehearsalFingerprintSql}));
 commit;`;
}
