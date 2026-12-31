// Offline comparison only. No connection, file export, credentials, release
// authorization or actual restore. Inventory provenance must be checked separately.
import {readFileSync,statSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const project='apfyfmokcynqiaxqvvxx';
const metadataKeys=['bucketCount','publicBucketCount','listingImagesPrivate','objectCount','orphanMetadataCount','bucketsRls','objectsRls','bucketSettingsSha256','relationSecuritySha256','policySha256'];
const counts=['bucketCount','publicBucketCount','objectCount','orphanMetadataCount'];
const booleans=['listingImagesPrivate','bucketsRls','objectsRls'];
const hashes=['bucketSettingsSha256','relationSecuritySha256','policySha256'];
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/i.test(x);
const time=x=>{
 if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3,7}Z$/.test(x))return NaN;
 const n=Date.parse(x);
 return Number.isFinite(n)&&new Date(n).toISOString().slice(0,23)===x.slice(0,23)?n:NaN;
};
function validInventory(x){
 return record(x)&&Object.keys(x).length===metadataKeys.length+2&&Object.hasOwn(x,'format')&&Object.hasOwn(x,'capturedAt')&&
 x.format===1&&Number.isFinite(time(x.capturedAt))&&metadataKeys.every(k=>Object.hasOwn(x,k))&&
 counts.every(k=>Number.isSafeInteger(x[k])&&x[k]>=0)&&x.publicBucketCount<=x.bucketCount&&x.orphanMetadataCount<=x.objectCount&&
 booleans.every(k=>typeof x[k]==='boolean')&&hashes.every(k=>hash(x[k]));
}
export function reviewTestStorageRecovery({exportReceipt,restoreReceipt,before,after,restored},{now=Date.now()}={}){
 if(!record(exportReceipt)||!record(restoreReceipt)||exportReceipt.projectRef!==project||restoreReceipt.projectRef!==project||
 !hash(exportReceipt.archiveSha256)||!hash(restoreReceipt.archiveSha256)||!Number.isSafeInteger(exportReceipt.archiveBytes)||exportReceipt.archiveBytes<=0||
 !Number.isFinite(time(exportReceipt.startedAt))||!Number.isFinite(time(exportReceipt.exportedAt))||!Number.isFinite(now)||typeof restoreReceipt.fullRestoreVerified!=='boolean'||
 ![before,after,restored].every(validInventory))throw Error('Invalid Test recovery evidence.');
 const findings=[];
 const archiveReceiptDigestMatches=exportReceipt.archiveSha256.toLowerCase()===restoreReceipt.archiveSha256.toLowerCase();
 if(!archiveReceiptDigestMatches)findings.push('archive_receipt_digest_mismatch');
 if(restoreReceipt.fullRestoreVerified!==true)findings.push('restore_receipt_not_complete');
 const started=time(exportReceipt.startedAt),exported=time(exportReceipt.exportedAt),pre=time(before.capturedAt),post=time(after.capturedAt),local=time(restored.capturedAt);
 if(pre>started||started-pre>300000||started>exported||post<exported||post-exported>300000||local<post||local>now||now-exported>86400000)findings.push('stale_or_unordered_recovery_evidence');
 const all=[before,after,restored];
 const mismatchedFields=metadataKeys.filter(k=>after[k]!==before[k]||restored[k]!==before[k]);
 if(mismatchedFields.length)findings.push('storage_metadata_drift');
 if(all.some(x=>x.bucketCount<1||x.publicBucketCount!==0||x.listingImagesPrivate!==true||x.bucketsRls!==true||x.objectsRls!==true||x.orphanMetadataCount!==0))findings.push('storage_security_or_integrity_review_required');
 const emptyAtComparedSnapshots=all.every(x=>x.objectCount===0);
 if(!emptyAtComparedSnapshots)findings.push('storage_object_bytes_require_separate_export_and_restore');
 const result=findings.length?'blocked':'empty_storage_metadata_matches_review_only';
 return {format:1,targetProject:project,reviewState:result,archiveReceiptDigestMatches,restoreReceiptClaimsFullRestore:restoreReceipt.fullRestoreVerified,
  sourceRestoreMetadataMatch:mismatchedFields.length===0,mismatchedFields,objectCounts:{before:before.objectCount,after:after.objectCount,restored:restored.objectCount},
  emptyAtComparedSnapshots,findings,
  // An empty record set can avoid a byte-copy step only after independent
  // source/destination/receipt and actual Storage inventory verification.
  noObjectBytesObserved:result==='empty_storage_metadata_matches_review_only',
  snapshotProvenanceVerified:false,archiveIntegrityVerified:false,objectBytesRecoveryVerified:false,backupVerified:false,hostedExecutionApproved:false,deviceReady:false};
}
function readPrivate(path){
 const s=statSync(path);if(!s.isFile()||s.size>65536)throw Error('Invalid receipt file.');
 return JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  if(process.argv.length!==7)throw Error('Expected export receipt, restore receipt, before, after, restored.');
  const [exportReceipt,restoreReceipt,before,after,restored]=process.argv.slice(2).map(readPrivate);
  const r=reviewTestStorageRecovery({exportReceipt,restoreReceipt,before,after,restored});
  console.log(JSON.stringify(r,null,2));
  process.exitCode=r.findings.length?2:0;
 }catch{console.error('Invalid or unavailable private recovery evidence; no authorization or credentials disclosed.');process.exitCode=1;}
}
