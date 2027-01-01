import test from 'node:test';
import assert from 'node:assert/strict';
import {previewRoutineReturnBatch,MAX_RETURN_BATCH} from '../src/lib/payments/return-batch-review.server.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const key=n=>({providerOrderId:'order_Test'+n,orderItemId:id(n+100),requestId:id(n)});
const candidate=k=>({state:'routine_candidate',requestId:k.requestId,orderItemId:k.orderItemId,quantity:1,amountMinor:1234,policyRevision:'RETURN-1',inspectionId:id(1000+Number(k.requestId.slice(-4)))});
const run=(requests,preview=async k=>candidate(k))=>previewRoutineReturnBatch({requests},preview);
test('bounded sequential batch triages routine and sensitive exceptions without authorizing money or stock',async()=>{
 const keys=Array.from({length:MAX_RETURN_BATCH},(_,i)=>key(i+1));let active=0,peak=0;
 const r=await run(keys,async k=>{peak=Math.max(peak,++active);await Promise.resolve();active--;return k.requestId===keys[2].requestId?{state:'manual_review',reason:'sensitive_or_unclassified'}:candidate(k);});
 assert.equal(peak,1);assert.deepEqual(r.summary,{routineCandidates:24,manualReview:1,unavailable:0});
 assert.equal(r.reasonCounts.sensitive_or_unclassified,1);assert.equal(r.rows[2].reason,'sensitive_or_unclassified');
 assert.equal(r.advisoryOnly,true);assert.equal(r.executionApproved,false);
 for(const f of ['refundsReserved','refundsInitiated','stockChanges'])assert.equal(r[f],0);
 assert.doesNotMatch(JSON.stringify(r),/providerOrderId|order_Test|totalMinor|totalAmount/);
});
test('invalid, oversized or duplicated key input is rejected before a preview is called',async()=>{
 for(const requests of [
  [],Array.from({length:MAX_RETURN_BATCH+1},(_,i)=>key(i)),[key(1),key(1)],[{...key(1),amountMinor:1}],
  [{...key(1),requestId:'invalid'}],[{...key(1),providerOrderId:'production_url'}]
 ]){let calls=0;await assert.rejects(()=>run(requests,async()=>{calls++;}),/Invalid internal return batch/);assert.equal(calls,0);}
});
test('two routine claims for the same capture are not independent approval candidates',async()=>{
 const a=key(1),b={...key(2),providerOrderId:a.providerOrderId};
 const r=await run([a,b,key(3)]);
 assert.equal(r.summary.routineCandidates,1);assert.equal(r.reasonCounts.shared_capture_requires_atomic_review,2);
 assert.ok(r.rows.slice(0,2).every(row=>row.state==='manual_review'&&!Object.hasOwn(row,'amountMinor')));
});
test('reused inspected item or inspection id across captures is flagged for reconciliation',async()=>{
 const a=key(1),b={...key(2),orderItemId:a.orderItemId};
 const r=await run([a,b,key(3),key(4)],async k=>({...candidate(k),...(k.requestId===id(3)||k.requestId===id(4)?{inspectionId:id(999)}:{})}));
 assert.equal(r.reasonCounts.reused_item_or_inspection_review,4);assert.equal(r.summary.routineCandidates,0);
});
test('malformed results, mismatched scope or uncertain transport stop further reads and never leak errors',async()=>{
 for(const e of [
  k=>({state:'routine_candidate',...candidate(k),amountMinor:-1}),
  k=>({...candidate(k),requestId:id(88)}),
  k=>({...candidate(k),leaked:'secret-value'}),
  ()=>({state:'manual_review',reason:'arbitrary exception detail'}),
  ()=>{throw Error('secret-value');}
 ]){
  let calls=0;const r=await run([key(1),key(2),key(3)],async k=>{calls++;return calls===1?candidate(k):e(k);});
  assert.equal(calls,2);assert.equal(r.state,'partial_review');
  assert.deepEqual(r.summary,{routineCandidates:1,manualReview:0,unavailable:2});
  assert.equal(r.rows[1].reason,'preview_unconfirmed');assert.equal(r.rows[2].reason,'batch_stopped');
  assert.doesNotMatch(JSON.stringify(r),/secret-value|arbitrary exception detail/);
 }
});
test('a quantity exceeding the existing disposable ledger limit goes to manual review',async()=>{
 const r=await run([key(1)],async k=>({...candidate(k),quantity:100}));
 assert.equal(r.rows[0].reason,'quantity_requires_smaller_review');assert.equal(r.summary.routineCandidates,0);
});
test('advisory candidates never mark an execution approval even when multiple captures have large values',async()=>{
 const r=await run([key(1),key(2)],async k=>({...candidate(k),amountMinor:Number.MAX_SAFE_INTEGER}));
 assert.equal(r.summary.routineCandidates,2);assert.equal(r.executionApproved,false);
 assert.equal(Object.hasOwn(r,'totalMinor'),false);assert.equal(r.refundsReserved,0);
});

test('reason-specific policy exceptions remain staff-review cases without amounts or batch interruption',async()=>{
 const reasons=['reason_not_approved_for_automation','return_window_requires_review','purchase_policy_automation_disabled'];
 const r=await run(reasons.map((_,i)=>key(i+1)),async k=>({state:'manual_review',reason:reasons[Number(k.requestId.slice(-4))-1]}));
 assert.deepEqual(r.summary,{routineCandidates:0,manualReview:3,unavailable:0});
 assert.deepEqual(r.rows.map(row=>row.reason),reasons);
 assert.ok(r.rows.every(row=>!Object.hasOwn(row,'amountMinor')));
 assert.equal(r.executionApproved,false);assert.equal(r.refundsInitiated,0);
});
