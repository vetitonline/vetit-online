import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {allowTestReturnWorkload,normalizeReturnWorkload,returnWorkloadStages} from '../src/lib/buyer/return-workload.js';
import {returnQueueStages} from '../src/lib/buyer/return-intake.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const date='2026-12-31T01:00:00.123456Z';
const snapshot=()=>({state:'available',total:27,stages:returnWorkloadStages.map(stage=>({stage,
 count:stage==='awaiting_review'?26:stage==='inspected'?1:0,
 ownCount:stage==='awaiting_review'?2:0,
 oldestRequestedAt:['awaiting_review','inspected'].includes(stage)?date:null
 }))});
test('Workload follows the existing full queue stage definitions, including more than a page',()=>{
 assert.deepEqual(returnWorkloadStages,Object.keys(returnQueueStages).filter(s=>s!=='all'));
 const a=snapshot();a.stages.reverse();
 const r=normalizeReturnWorkload(a);assert.equal(r.total,27);
 assert.deepEqual(r.stages.map(s=>s.stage),returnWorkloadStages);
 assert.equal(r.stages[0].count,26);assert.equal(r.stages[0].ownCount,2);assert.equal(r.stages[0].oldestRequestedAt,date);
 assert.equal(r.stages[1].oldestRequestedAt,null);
});
test('new workload is opt-in and Test-only with every prerequisite flag',()=>{
 const a=[TEST_SUPABASE_ORIGIN,'true','true','true','true','true'];
 assert.equal(allowTestReturnWorkload(...a),true);
 for(let i=0;i<a.length;i++){const b=[...a];b[i]=i===0?'https://production.invalid':'false';assert.equal(allowTestReturnWorkload(...b),false);}
 assert.equal(allowTestReturnWorkload(TEST_SUPABASE_ORIGIN,true,true,true,true,true),false);
});
test('empty queues have all seven stages and explicit null oldest timestamp',()=>{
 const a=snapshot();a.total=0;for(const s of a.stages)Object.assign(s,{count:0,ownCount:0,oldestRequestedAt:null});
 const r=normalizeReturnWorkload(a);assert.equal(r.total,0);assert.equal(r.stages.length,7);
});
test('malformed, partial, incoherent or private data is not rendered',()=>{
 for(const mutate of [
  a=>{a.state='restricted';},a=>{a.total=26;},a=>{a.total='27';},a=>{a.stages.pop();},a=>{a.stages[1]=a.stages[0];},
  a=>{a.stages[0].stage='refund_approved';},a=>{a.stages[0].ownCount=27;},a=>{a.stages[0].count=-1;},
  a=>{a.stages[0].oldestRequestedAt=null;},a=>{a.stages[1].oldestRequestedAt=date;},
  a=>{a.stages[0].oldestRequestedAt='2026-02-30T00:00:00.000000Z';},a=>{a.stages[0].oldestRequestedAt='2026-12-31T01:00:00Z';},
  a=>{a.stages[0].customerId='PRIVATE';},a=>{a.paymentId='PRIVATE';},a=>{a.stages[0].count=Number.MAX_SAFE_INTEGER+1;},
 ]){const a=snapshot();mutate(a);assert.throws(()=>normalizeReturnWorkload(a),/workload/i);}
});
test('SQL is disposable and staff-only; summary joins the stage evidence without order/payment/stock mutations',()=>{
 const sql=readFileSync(new URL('../supabase/test-project/customer-return-workload.proposal.sql',import.meta.url),'utf8');
 assert.match(sql,/current_database\(\) !~ '\^vetit_disposable_marketplace_/);
 assert.match(sql,/if not vetit_return_intake.staff\(\)/);
 assert.match(sql,/security definer set search_path='' set row_security=on/);
 assert.match(sql,/count\(\*\) filter\(where own\)/);
 assert.match(sql,/revoke all on function public.vetit_return_intake_workload\(\) from public,anon,authenticated,service_role/);
 assert.match(sql,/grant execute on function public.vetit_return_intake_workload\(\) to authenticated/);
 assert.doesNotMatch(sql,/\b(insert into|update .* set|delete from)\b/i);
 assert.doesNotMatch(sql,/limit 25|public\.payments|inventory_movements/);
});
test('staff page uses independent optional GET and keeps the existing queue usable if the summary is unavailable',()=>{
 const page=readFileSync(new URL('../src/pages/admin/return-requests.astro',import.meta.url),'utf8');
 assert.match(page,/if\(workloadEnabled&&queue&&staff&&auth.state==='authenticated'&&Astro.request.method==='GET'\)/);
 assert.match(page,/callProposedCommerceRpc\(auth.supabase,'vetit_return_intake_workload',\{\}\)/);
 assert.match(page,/workload=normalizeReturnWorkload\(data\)/);
 assert.match(page,/Return workload summary unavailable. Use the existing queue filters below/);
 assert.match(page,/returnQueueHref\(row.stage\)/);
 assert.match(page,/not refund approvals/);
 assert.match(page,/Cache-Control','private, no-store'/);
});
