// Exact payment binding + current marketplace authorization. Read-only,
// disposable-only. Never trusts a customer-supplied receipt or caches a release.
import {createDisposableMarketplaceEvidenceReader} from './authorized-marketplace-evidence.server.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const code=v=>typeof v==='string'&&/^[A-Z0-9][A-Z0-9._-]{2,63}$/.test(v);
const count=v=>Number.isSafeInteger(v)&&v>=0;
const micros=v=>BigInt(Date.parse(v))*1000n+BigInt((v.match(/\.(\d+)/)?.[1]??'').padEnd(6,'0').slice(3,6));
const fail=()=>{throw Error('Authorized marketplace binding unavailable');};
export function createLockedAuthorizedMarketplaceBindingReader({enabled=false,databaseMode,environment,accountId,sourceDatabaseName,sourceInstanceId,sourcePool}={}){
 if(enabled!==true||databaseMode!=='disposable-test'||environment!=='test'||typeof accountId!=='string'||!/^acc_[A-Za-z0-9]{1,96}$/.test(accountId))fail();
 const sourceRead=createDisposableMarketplaceEvidenceReader({enabled,databaseMode,environment,sourceDatabaseName,sourceInstanceId,sourcePool});
 return async(client,x)=>{
  if(!x||![x.orderId,x.orderItemId,x.requestId].every(uuid)||typeof x.providerOrderId!=='string'||!/^order_[A-Za-z0-9]{1,96}$/.test(x.providerOrderId)||
   !count(x.nowMs)||typeof client?.query!=='function')return null;
  try{
   const target=await client.query("select current_database() name,host(inet_server_addr()) host,to_regclass('vetit_payments.return_evidence_binding_proposals') is not null fixture");
   if(target.rows.length!==1||target.rows[0].name!=='vetit_payment_inbox_scratch'||target.rows[0].host!=='127.0.0.1'||target.rows[0].fixture!==true)return null;
   const result=await client.query("select p.*,floor(extract(epoch from p.proposed_at)*1000000)::bigint proposed_at_us,"+
    "floor(extract(epoch from a.reviewed_at)*1000000)::bigint reviewed_at_us "+
    "from vetit_payments.return_evidence_binding_proposals p join vetit_payments.return_evidence_binding_approvals a using(proposal_id,evidence_digest) "+
    "where p.provider='razorpay' and p.environment='test' and p.account_id=$1 and p.provider_order_id=$2 "+
    "and p.order_id=$3 and p.order_item_id=$4 and p.request_id=$5 and p.source_instance_id=$6 and p.source_authorization_id is not null "+
    "and p.proposed_by='vetit_evidence_binding_proposer' and a.reviewed_by='vetit_evidence_binding_reviewer' and a.reviewed_at>=p.proposed_at",
    [accountId,x.providerOrderId,x.orderId,x.orderItemId,x.requestId,sourceInstanceId]);
   if(result.rows.length!==1)return null;
   const b=result.rows[0],proposed=BigInt(b.proposed_at_us),reviewed=BigInt(b.reviewed_at_us);
   if(proposed<0n||reviewed<proposed||reviewed>=BigInt(x.nowMs+1)*1000n||
    b.account_id!==accountId||b.provider_order_id!==x.providerOrderId||b.order_id!==x.orderId||b.order_item_id!==x.orderItemId||
    b.request_id!==x.requestId||b.source_instance_id!==sourceInstanceId||![b.proposal_id,b.evidence_id,b.payment_inspection_id,b.source_authorization_id,b.release_id].every(uuid)||
    new Set([b.proposal_id,b.evidence_id,b.payment_inspection_id,b.source_authorization_id,b.source_instance_id,b.order_id,b.order_item_id,b.request_id]).size!==8||
    ![b.evidence_digest,b.source_receipt_fingerprint,b.scope_token,b.disclosure_digest].every(digest)||!code(b.policy_revision))return null;
   // Always query the actual source authorization, never the proposal or an
   // earlier result as a substitute. Withdrawn, missing and changed releases fail.
   const v=await sourceRead({orderId:x.orderId,orderItemId:x.orderItemId,requestId:x.requestId,evidenceId:b.evidence_id,authorizationId:b.source_authorization_id});
   if(!v||v.sourceReceiptFingerprint!==b.source_receipt_fingerprint||v.corroborationDigest!==b.evidence_digest||micros(v.authorizedAt)>proposed)return null;
   return {corroboration:v.corroboration,inspectionBinding:{
    accountId,providerOrderId:x.providerOrderId,orderId:x.orderId,orderItemId:x.orderItemId,requestId:x.requestId,
    evidenceId:b.evidence_id,evidenceDigest:b.evidence_digest,paymentInspectionId:b.payment_inspection_id,
    policyRevision:b.policy_revision,releaseId:b.release_id,scopeToken:b.scope_token,disclosureDigest:b.disclosure_digest
   }};
  }catch{return null;}
 };
}
