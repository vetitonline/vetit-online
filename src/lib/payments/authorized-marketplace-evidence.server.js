// Private authorized-source reader for a named disposable marketplace only.
// It neither connects to a payment database nor creates an inspection ID.
import {normalizeReturnEvidence} from '../buyer/return-evidence.js';
import {corroborationDigest} from './verified-return-evidence.server.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const code=v=>typeof v==='string'&&/^[A-Z0-9][A-Z0-9._-]{2,63}$/.test(v);
const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const time=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(v)&&Number.isFinite(Date.parse(v));
const micros=v=>BigInt(Date.parse(v))*1000n+BigInt((v.match(/\.(\d+)/)?.[1]??'').padEnd(6,'0').slice(3,6));
const fail=()=>{throw Error('Authorized disposable evidence unavailable');};
const keyFields=['orderId','orderItemId','requestId','evidenceId','authorizationId'];
const envelopeFields=['state','sourceInstanceId','authorizationId','authorizationReference','authorizedAt','sourceReceiptFingerprint','corroboration'];
export function createDisposableMarketplaceEvidenceReader({enabled=false,databaseMode,environment,sourceDatabaseName,sourceInstanceId,sourcePool}={}){
 if(enabled!==true||databaseMode!=='disposable-test'||environment!=='test'||typeof sourceDatabaseName!=='string'||
  !/^vetit_disposable_marketplace_[a-z0-9_]+$/.test(sourceDatabaseName)||!uuid(sourceInstanceId)||typeof sourcePool?.connect!=='function')fail();
 return async key=>{
  if(!exact(key,keyFields)||!keyFields.every(k=>uuid(key[k])))return null;
  let c,finished=false;
  try{
   c=await sourcePool.connect();await c.query('begin read only');
   const target=await c.query('select current_database() name,host(inet_server_addr()) host');
   if(target.rows.length!==1||target.rows[0].name!==sourceDatabaseName||!['127.0.0.1','::1'].includes(target.rows[0].host))return null;
   await c.query('set local role vetit_evidence_export_reader');
   const result=await c.query('select vetit_return_intake.read_authorized_evidence($1,$2,$3,$4,$5,$6) receipt',
    [sourceInstanceId,key.orderId,key.orderItemId,key.requestId,key.evidenceId,key.authorizationId]);
   if(result.rows.length!==1)return null;
   const v=result.rows[0].receipt;
   if(!exact(v,envelopeFields)||v.state!=='authorized'||v.sourceInstanceId!==sourceInstanceId||v.authorizationId!==key.authorizationId||
    !code(v.authorizationReference)||!digest(v.sourceReceiptFingerprint)||!time(v.authorizedAt))return null;
   const r=normalizeReturnEvidence(v.corroboration,{p_order:key.orderId,p_item:key.orderItemId,p_request:key.requestId});
   if(r.state!=='recorded'||r.outcome!=='claim_corroborated'||r.evidenceId!==key.evidenceId||
    micros(v.authorizedAt)<micros(r.reviewedAt))return null;
   await c.query('commit');finished=true;
   // Source fingerprint and separate canonical digest are distinct. Only the
   // private database read establishes provenance; neither hash is a signature.
   return {...v,corroborationDigest:corroborationDigest(v.corroboration)};
  }catch{return null;}finally{if(c){if(!finished){try{await c.query('rollback');}catch{}}c.release(!finished);}}
 };
}
