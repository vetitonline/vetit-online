// Disposable-only advisory contract. All arguments must be read by the
// trusted server reader under the payment rehearsal locks. No client input,
// database bridge, generation of inspection IDs or refund authorization.
import {createHash} from 'node:crypto';
import {normalizeReturnEvidence} from '../buyer/return-evidence.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const count=v=>Number.isSafeInteger(v)&&v>=0;
const reasonSet=new Set(['damaged','wrong_item','not_as_described','changed_mind']);
// Round sub-millisecond records up, never authorize from a timestamp earlier
// than the actual inspection or corroboration.
function notBeforeMs(v){
 const fraction=(v.match(/\.(\d+)/)?.[1]??'').padEnd(6,'0');
 return Date.parse(v)+(Number(fraction.slice(3))>0?1:0);
}
// Canonical immutable receipt fingerprint, excluding staff identities. The
// separately reviewed mapping must carry this digest, not create it at read
// time from arbitrary evidence. This function does not authenticate a source.
export function corroborationDigest(e){
 return createHash('sha256').update(JSON.stringify([
  e.state,e.evidenceId,e.requestId,e.orderId,e.orderItemId,e.reportedReason,e.quantityReceived,
  e.inspectionReference,e.inspectionPolicyReference,e.inspectionDisposition,e.inspectedAt,
  e.decisionPolicyReference,e.outcome,e.reviewedAt
 ])).digest('hex');
}
const bindingFields=['accountId','providerOrderId','orderId','orderItemId','requestId','evidenceId','evidenceDigest',
 'paymentInspectionId','policyRevision','releaseId','scopeToken','disclosureDigest'];
export function mapCorroboratedReturnInspection({line,claim,policy,evidence,binding,risk,providerOrderId,accountId,nowMs}={}){
 try{
  if(!line||!claim||!policy||!count(nowMs)||!count(claim.requestedAtMs)||!count(claim.deliveredAtMs)||
    typeof accountId!=='string'||typeof providerOrderId!=='string'||!/^acc_[A-Za-z0-9]{1,96}$/.test(accountId)||!/^order_[A-Za-z0-9]{1,96}$/.test(providerOrderId)||
    ![line.orderId,line.orderItemId,claim.requestId].every(uuid)||claim.orderId!==line.orderId||
    claim.orderItemId!==line.orderItemId||!reasonSet.has(claim.reason))return null;
  const r=normalizeReturnEvidence(evidence,{p_order:line.orderId,p_item:line.orderItemId,p_request:claim.requestId});
  if(r.state!=='recorded'||r.outcome!=='claim_corroborated'||r.reportedReason!==claim.reason||
    r.quantityReceived!==claim.quantity||!uuid(r.evidenceId)||[r.requestId,r.orderId,r.orderItemId].includes(r.evidenceId)||!exact(binding,bindingFields))return null;
  if(binding.accountId!==accountId||binding.providerOrderId!==providerOrderId||binding.orderId!==line.orderId||
    binding.orderItemId!==line.orderItemId||binding.requestId!==claim.requestId||binding.evidenceId!==r.evidenceId||
    binding.evidenceDigest!==corroborationDigest(evidence)||!uuid(binding.paymentInspectionId)||
    [r.evidenceId,r.requestId,r.orderId,r.orderItemId].includes(binding.paymentInspectionId)||
    typeof policy.revision!=='string'||!(/^[A-Z0-9][A-Z0-9._-]{2,63}$/).test(policy.revision)||!uuid(policy.releaseId)||
    ![policy.scopeToken,policy.disclosureDigest].every(v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v))||
    binding.policyRevision!==policy.revision||binding.releaseId!==policy.releaseId||
    binding.scopeToken!==policy.scopeToken||binding.disclosureDigest!==policy.disclosureDigest)return null;
  const inspectedAt=notBeforeMs(r.inspectedAt),reviewedAt=notBeforeMs(r.reviewedAt);
  if(!count(inspectedAt)||!count(reviewedAt)||claim.deliveredAtMs>claim.requestedAtMs||claim.requestedAtMs>Date.parse(r.inspectedAt)||
    reviewedAt<inspectedAt||reviewedAt>nowMs||!count(risk?.checkedAtMs)||risk.checkedAtMs<reviewedAt)return null;
  return {inspectionId:binding.paymentInspectionId,requestId:claim.requestId,orderItemId:line.orderItemId,
   quantityReceived:r.quantityReceived,verified:true,verifiedReason:r.reportedReason,
   // Condition confirmation is not stock permission. The only mapped
   // disposition is no-restock for the new routine condition lane.
   disposition:claim.reason==='changed_mind'?'do_not_restock':r.inspectionDisposition,recordedAtMs:inspectedAt};
 }catch{return null;}
}
