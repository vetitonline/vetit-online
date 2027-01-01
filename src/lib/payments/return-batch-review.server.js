// Internal, bounded triage only. No approval, refund reservation, provider
// calls, stock mutation or customer endpoint. Each preview must independently
// read locked authoritative records. Supplied keys are not evidence.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const providerOrder=v=>typeof v==='string'&&/^order_[A-Za-z0-9]{1,96}$/.test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
const code=v=>typeof v==='string'&&/^[A-Z0-9][A-Z0-9._-]{2,63}$/.test(v);
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const manualReasons=new Set([
 'automation_evidence_unavailable','delivered_item_unavailable','existing_return_or_refund','delivery_timing_review',
 'purchase_policy_unverified','sensitive_or_unclassified','refund_budget_unavailable','invalid_order_evidence',
 'claim_requires_review','current_policy_review_required','policy_exception','reason_not_approved_for_automation','return_window_requires_review','purchase_policy_automation_disabled','inspection_review_required',
 'risk_review_required','payment_or_quantity_review_required','refund_limit_or_budget'
]);
export const MAX_RETURN_BATCH=25;
export async function previewRoutineReturnBatch(input,preview){
 if(!exact(input,['requests'])||!Array.isArray(input.requests)||input.requests.length<1||input.requests.length>MAX_RETURN_BATCH||
 typeof preview!=='function'||input.requests.some(r=>!exact(r,['providerOrderId','orderItemId','requestId'])||!providerOrder(r.providerOrderId)||!uuid(r.orderItemId)||!uuid(r.requestId))||
 new Set(input.requests.map(r=>r.requestId)).size!==input.requests.length)throw Error('Invalid internal return batch.');
 const review=(key,reason)=>({requestId:key.requestId,orderItemId:key.orderItemId,state:'manual_review',reason});
 const unavailable=(key,reason)=>({requestId:key.requestId,orderItemId:key.orderItemId,state:'unavailable',reason});
 const rows=[];
 let interrupted=false;
 // Sequential reads prevent a batch from acquiring a long set of concurrent
 // capture locks. There is deliberately no claim that these are one atomic
 // snapshot or that the results are valid as execution instructions.
 for(const key of input.requests){
  if(interrupted){rows.push(unavailable(key,'batch_stopped'));continue;}
  try{
   const r=await preview({...key});
   if(exact(r,['state','reason'])&&r.state==='manual_review'&&manualReasons.has(r.reason)){rows.push(review(key,r.reason));continue;}
   if(!exact(r,['state','requestId','orderItemId','quantity','amountMinor','policyRevision','inspectionId'])||r.state!=='routine_candidate'||
      r.requestId!==key.requestId||r.orderItemId!==key.orderItemId||!positive(r.quantity)||!positive(r.amountMinor)||!code(r.policyRevision)||!uuid(r.inspectionId))
    throw Error('Invalid locked preview result');
   // The disposable return ledger allows at most 99 units on one receipt.
   if(r.quantity>99){rows.push(review(key,'quantity_requires_smaller_review'));continue;}
   rows.push({requestId:key.requestId,orderItemId:key.orderItemId,state:'routine_candidate',quantity:r.quantity,
    amountMinor:r.amountMinor,policyRevision:r.policyRevision,inspectionId:r.inspectionId});
  }catch{
   rows.push(unavailable(key,'preview_unconfirmed'));interrupted=true;
  }
 }
 // Multiple candidate returns against one capture or duplicate inspection
 // evidence cannot be treated as independent. Send every conflicting
 // candidate for individual reconciliation, not an executable aggregate.
 const candidateIndexes=rows.map((r,i)=>r.state==='routine_candidate'?i:-1).filter(i=>i>=0);
 const captures=new Map(),inspections=new Map(),items=new Map();
 const add=(map,key,i)=>{const indexes=map.get(key)??[];indexes.push(i);map.set(key,indexes);};
 for(const i of candidateIndexes){
  add(captures,input.requests[i].providerOrderId,i);
  add(inspections,rows[i].inspectionId,i);
  add(items,rows[i].orderItemId,i);
 }
 for(const indexes of captures.values())if(indexes.length>1)for(const i of indexes)rows[i]=review(input.requests[i],'shared_capture_requires_atomic_review');
 for(const map of [inspections,items])for(const indexes of map.values())if(indexes.length>1)for(const i of indexes)rows[i]=review(input.requests[i],'reused_item_or_inspection_review');
 // The batch intentionally has no aggregate monetary total. Independently
 // reviewed candidates share a global daily budget that is NOT reserved.
 const summary={routineCandidates:0,manualReview:0,unavailable:0};
 const reasons=Object.create(null);
 for(const row of rows){
  if(row.state==='routine_candidate')summary.routineCandidates++;
  else if(row.state==='manual_review')summary.manualReview++;
  else summary.unavailable++;
  if(row.reason)reasons[row.reason]=(reasons[row.reason]??0)+1;
 }
 return {state:interrupted?'partial_review':'reviewed',rows,summary,reasonCounts:reasons,
   advisoryOnly:true,refundsReserved:0,refundsInitiated:0,stockChanges:0,executionApproved:false};
}
