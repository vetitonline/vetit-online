// Read-only source + payment binding reader. Explicit synthetic rehearsal
// only. The source is NOT the real marketplace or any hosted database.
import {corroborationDigest} from './verified-return-evidence.server.js';
import {normalizeReturnEvidence} from '../buyer/return-evidence.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const count=v=>Number.isSafeInteger(v)&&v>=0;
const fail=()=>{throw Error('Synthetic return evidence source unavailable');};
const notBeforeMs=v=>Date.parse(v)+(Number((v.match(/\.(\d+)/)?.[1]??'').padEnd(6,'0').slice(3))>0?1:0);
export function createLockedSyntheticCorroborationReader({enabled=false,databaseMode,environment,accountId,sourceInstanceId,sourcePool}={}){
 if(enabled!==true||databaseMode!=='disposable-test'||environment!=='test'||
    typeof accountId!=='string'||!/^acc_[A-Za-z0-9]{1,96}$/.test(accountId)||!uuid(sourceInstanceId)||typeof sourcePool?.connect!=='function')fail();
 return async(client,x)=>{
  if(!x||![x.orderId,x.orderItemId,x.requestId].every(uuid)||typeof x.providerOrderId!=='string'||
    !/^order_[A-Za-z0-9]{1,96}$/.test(x.providerOrderId)||!count(x.nowMs)||typeof client?.query!=='function')return null;
  let source,committed=false;
  try{
   const target=await client.query("select current_database() name,host(inet_server_addr()) host,to_regclass('vetit_payments.return_evidence_binding_proposals') is not null fixture");
   if(target.rows.length!==1||target.rows[0].name!=='vetit_payment_inbox_scratch'||target.rows[0].host!=='127.0.0.1'||target.rows[0].fixture!==true)return null;
   const result=await client.query(
    "select p.*,floor(extract(epoch from p.proposed_at)*1000)::bigint proposed_at_ms,floor(extract(epoch from a.reviewed_at)*1000)::bigint reviewed_at_ms "+
    "from vetit_payments.return_evidence_binding_proposals p join vetit_payments.return_evidence_binding_approvals a using(proposal_id,evidence_digest) "+
    "where p.provider='razorpay' and p.environment='test' and p.account_id=$1 and p.provider_order_id=$2 "+
    "and p.order_id=$3 and p.order_item_id=$4 and p.request_id=$5 and p.source_instance_id=$6 and p.source_authorization_id is null "+
    "and p.proposed_by='vetit_evidence_binding_proposer' and a.reviewed_by='vetit_evidence_binding_reviewer' and a.reviewed_at>=p.proposed_at",
    [accountId,x.providerOrderId,x.orderId,x.orderItemId,x.requestId,sourceInstanceId]);
   if(result.rows.length!==1)return null;
   const b=result.rows[0],proposed=Number(b.proposed_at_ms),reviewed=Number(b.reviewed_at_ms);
   if(!count(proposed)||!count(reviewed)||reviewed<proposed||reviewed>x.nowMs||b.source_authorization_id!=null||b.source_receipt_fingerprint!=null||
     b.source_instance_id!==sourceInstanceId||b.account_id!==accountId||b.provider_order_id!==x.providerOrderId||
     b.order_id!==x.orderId||b.order_item_id!==x.orderItemId||b.request_id!==x.requestId||!uuid(b.evidence_id)||!uuid(b.payment_inspection_id)||
     [b.evidence_id,b.request_id,b.order_id,b.order_item_id,b.proposal_id,b.source_instance_id].includes(b.payment_inspection_id))return null;
   source=await sourcePool.connect();
   if(source===client){source=null;return null;}
   await source.query('begin read only');
   const t=await source.query("select current_database() name,host(inet_server_addr()) host");
   if(t.rows.length!==1||t.rows[0].name!=='vetit_return_evidence_source_scratch'||t.rows[0].host!=='127.0.0.1')return null;
   await source.query('set local role vetit_evidence_source_reader');
   const evidence=await source.query(
    'select r.receipt from vetit_evidence_source.receipts r join vetit_evidence_source.instance i on i.instance_id=r.source_instance_id '+
    'where i.singleton and i.instance_id=$1 and r.evidence_id=$2 and r.request_id=$3 and r.order_id=$4 and r.order_item_id=$5',
    [sourceInstanceId,b.evidence_id,x.requestId,x.orderId,x.orderItemId]);
   if(evidence.rows.length!==1)return null;
   const raw=evidence.rows[0].receipt,r=normalizeReturnEvidence(raw,{p_order:x.orderId,p_item:x.orderItemId,p_request:x.requestId});
   if(r.state!=='recorded'||r.outcome!=='claim_corroborated'||r.evidenceId!==b.evidence_id||
     notBeforeMs(r.reviewedAt)>proposed||corroborationDigest(raw)!==b.evidence_digest)return null;
   await source.query('commit');committed=true;
   return {corroboration:raw,inspectionBinding:{
    accountId,providerOrderId:x.providerOrderId,orderId:x.orderId,orderItemId:x.orderItemId,requestId:x.requestId,
    evidenceId:b.evidence_id,evidenceDigest:b.evidence_digest,paymentInspectionId:b.payment_inspection_id,
    policyRevision:b.policy_revision,releaseId:b.release_id,scopeToken:b.scope_token,disclosureDigest:b.disclosure_digest
   }};
  }catch{return null;}finally{
   if(source){if(!committed){try{await source.query('rollback');}catch{}}source.release(!committed);}
  }
 };
}
