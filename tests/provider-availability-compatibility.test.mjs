import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const base='supabase/test-project/';
const frozen=read(base+'appointment-lifecycle.proposal.sql');
const v1=read(base+'development/provider-availability-v1.proposal.sql');
const v2=read(base+'development/provider-availability-scoped-v2.proposal.sql');
const activation=read(base+'development/provider-activation-scoped-v2.proposal.sql');
function definition(source,name){
 const i=source.search(new RegExp('create (?:or replace )?function '+name.replaceAll('.','\\.')+'\\(','i'));
 assert.ok(i>=0,name);
 const part=source.slice(i),delimiter=part.match(/\bas (\$\w*\$)/i);
 const end=part.indexOf(delimiter[1]+';',delimiter.index+delimiter[0].length);
 assert.ok(end>0,name);return part.slice(0,end+delimiter[1].length+1);
}
const body=def=>{const d=def.match(/\bas (\$\w*\$)/i);return def.slice(d.index+d[0].length,def.lastIndexOf(d[1]+';'));};
const hash=s=>createHash('sha256').update(s.replaceAll('\r\n','\n')).digest('hex');
test('only the India market filter changes the exact existing FIFO offer helper',()=>{
 const old=definition(frozen,'vetit_appointments.offer_slot'),next=definition(v2,'vetit_appointments.offer_slot');
 assert.equal(next,old.replace('create function','create or replace function').replace('and candidate.starts_at <=','and candidate.market_code = \'IN\'\n    and candidate.starts_at <='));
 assert.match(next,/order by candidate.created_at, candidate.id limit 1 for update of candidate/);
 assert.match(v2,/revoke all on function vetit_appointments.offer_slot\(uuid\) from public,anon,authenticated,service_role/);
});
test('preflight pins all eight exact lifecycle bodies and the scoped activation body',()=>{
 const list=['vetit_appointments.assert_eligible','vetit_appointments.offer_slot','vetit_appointments.command','vetit_appointments.expire_offers','vetit_appointments.assert_manager','public.appointment_lifecycle_command','public.book_my_appointment','public.appointment_lifecycle_policy'];
 const preflight=v2.slice(0,v2.indexOf('-- Single authoritative'));
 for(const name of list)assert.ok(preflight.includes(hash(body(definition(frozen,name)))),name);
 assert.ok(preflight.includes(hash(body(definition(activation,'vetit_provider_activation.is_live')))));
 assert.match(preflight,/has_function_privilege\('service_role'/);
 assert.match(preflight,/actual.prosecdef is distinct from expected.definer/);
 assert.match(preflight,/actual.proconfig/);
 assert.match(preflight,/a.grantee=0/);
});
test('availability, write authorization and all public API contracts remain unchanged',()=>{
 const original=v1.slice(v1.indexOf('-- Single authoritative'));
 const candidate=v2.slice(v2.indexOf('-- Single authoritative'));
 const start=candidate.indexOf('-- The India-only eligibility gate'),end=candidate.indexOf('-- Public read returns only');
 assert.ok(start>0&&end>start);
 assert.equal(candidate.slice(0,start)+candidate.slice(end),original);
 assert.match(definition(v2,'vetit_appointments.assert_eligible'),/p_market_code is distinct from 'IN'/);
 assert.match(definition(v2,'vetit_appointments.guarded_command'),/coalesce\(p_command->>'marketCode','IN'\)<>'IN'/);
});
