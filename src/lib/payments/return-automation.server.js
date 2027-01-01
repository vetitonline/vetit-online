// Read-only routine-refund preflight. Inputs must come from locked authoritative
// server records, not a client, seller declaration, category label or request body.
import {returnCategorySignal} from '../commerce/return-policy-screening.js';
const review=reason=>({state:'manual_review',reason});
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const count=v=>Number.isSafeInteger(v)&&v>=0;
const positive=v=>count(v)&&v>0;
const code=v=>typeof v==='string'&&/^[A-Z0-9][A-Z0-9._-]{2,63}$/.test(v);
const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const reasons=['changed_mind','damaged','wrong_item','not_as_described'];
const sameScope=(v,line)=>v&&v.orderItemId===line.orderItemId&&v.listingId===line.listingId&&v.variantId===line.variantId&&v.businessId===line.businessId;
// First gate is advisory policy eligibility only; never an inspection or refund approval.
export function assessRoutineReturnPolicy({line,claim,policy,currentReview,nowMs}={}){
 if(!line||![line.orderId,line.orderItemId,line.listingId,line.variantId,line.businessId].every(id)||!positive(line.quantity)||!positive(line.unitPriceMinor)||!count(line.purchasedAtMs)||!count(nowMs))return review('invalid_order_evidence');
 if(!claim||!id(claim.requestId)||claim.orderId!==line.orderId||claim.orderItemId!==line.orderItemId||!positive(claim.quantity)||claim.quantity>line.quantity||!reasons.includes(claim.reason)||!count(claim.requestedAtMs)||!count(claim.deliveredAtMs)||claim.deliveredAtMs<line.purchasedAtMs||claim.requestedAtMs<claim.deliveredAtMs||claim.requestedAtMs>nowMs)return review('claim_requires_review');
 if(!sameScope(policy,line)||policy.snapshotState!=='accepted_at_checkout'||policy.marketCode!=='IN'||policy.currencyCode!=='INR'||!code(policy.revision)||!id(policy.releaseId)||!digest(policy.scopeToken)||!digest(policy.disclosureDigest)||!count(policy.acceptedAtMs)||policy.acceptedAtMs>line.purchasedAtMs||!Array.isArray(policy.eligibleReasons)||!policy.eligibleReasons.every(r=>reasons.includes(r))||new Set(policy.eligibleReasons).size!==policy.eligibleReasons.length)return review('purchase_policy_unverified');
 if(policy.classification!=='ordinary_nonregulated'||returnCategorySignal(policy.categorySlug)!=='ordinary_candidate')return review('sensitive_or_unclassified');
 if(policy.automationEnabled===false){
  if(policy.eligibleReasons.length!==0||policy.autoLimitMinor!==null||(policy.returnWindowMs!==null&&!positive(policy.returnWindowMs)))return review('purchase_policy_unverified');
  return review('purchase_policy_automation_disabled');
 }
 if(policy.automationEnabled!==true||!positive(policy.returnWindowMs)||!positive(policy.autoLimitMinor))return review('purchase_policy_unverified');
 if(!sameScope(currentReview,line)||currentReview.categorySlug!==policy.categorySlug||currentReview.classification!=='ordinary_nonregulated'||currentReview.policyRevision!==policy.revision||currentReview.releaseId!==policy.releaseId||currentReview.scopeToken!==policy.scopeToken||currentReview.disclosureDigest!==policy.disclosureDigest||currentReview.automationEnabled!==true||!positive(currentReview.autoLimitMinor))return review('current_policy_review_required');
 if(!policy.eligibleReasons.includes(claim.reason))return review('reason_not_approved_for_automation');
 if(claim.requestedAtMs-claim.deliveredAtMs>policy.returnWindowMs)return review('return_window_requires_review');
 return {state:'policy_eligible'};
}
export function planRoutineReturnRefund({line,claim,policy,currentReview,inspection,risk,payment,nowMs}={}){
 const gate=assessRoutineReturnPolicy({line,claim,policy,currentReview,nowMs});
 if(gate.state!=='policy_eligible')return gate;
 if(!inspection||inspection.requestId!==claim.requestId||inspection.orderItemId!==line.orderItemId||inspection.quantityReceived!==claim.quantity||
   inspection.verified!==true||inspection.verifiedReason!==claim.reason||!id(inspection.inspectionId)||!['stock_review_candidate','do_not_restock'].includes(inspection.disposition)||
   !count(inspection.recordedAtMs)||inspection.recordedAtMs<claim.requestedAtMs||inspection.recordedAtMs>nowMs)return review('inspection_review_required');
 if(!risk||risk.requestId!==claim.requestId||risk.state!=='clear'||risk.checkedAtMs<inspection.recordedAtMs||!count(risk.checkedAtMs)||risk.checkedAtMs>nowMs||!count(risk.validUntilMs)||risk.validUntilMs<nowMs||!count(risk.dailyRemainingMinor))return review('risk_review_required');
 if(!payment||payment.scopeVerified!==true||payment.currencyCode!=='INR'||payment.merchandiseOnlyVerified!==true||!count(payment.remainingMinor)||!count(payment.remainingDeliveredQuantity)||payment.remainingDeliveredQuantity<claim.quantity)return review('payment_or_quantity_review_required');
 const amount=line.unitPriceMinor*claim.quantity;
 if(!positive(amount)||amount>payment.remainingMinor||amount>policy.autoLimitMinor||amount>currentReview.autoLimitMinor||amount>risk.dailyRemainingMinor)return review('refund_limit_or_budget');
 // Advisory only: the future execution worker must obtain a new locked
 // decision and reserve the existing exact refund ledger budget atomically.
 return {state:'routine_candidate',requestId:claim.requestId,orderItemId:line.orderItemId,quantity:claim.quantity,amountMinor:amount,policyRevision:policy.revision,inspectionId:inspection.inspectionId};
}
