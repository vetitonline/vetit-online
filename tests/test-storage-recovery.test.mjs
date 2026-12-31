import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {reviewTestStorageRecovery} from '../scripts/review-test-storage-recovery.mjs';
const now=Date.parse('2026-12-31T12:00:00.000Z');
const time=(mins)=>new Date(now+mins*60000).toISOString();
const projectRef='apfyfmokcynqiaxqvvxx';
function inventory(mins){
 return{format:1,capturedAt:time(mins),bucketCount:1,publicBucketCount:0,listingImagesPrivate:true,objectCount:0,orphanMetadataCount:0,
  bucketsRls:true,objectsRls:true,bucketSettingsSha256:'a'.repeat(64),relationSecuritySha256:'b'.repeat(64),policySha256:'c'.repeat(64)};
}
function input(){
 return {exportReceipt:{projectRef,archiveSha256:'D'.repeat(64),archiveBytes:123,startedAt:time(-20).replace('000Z','0000000Z'),exportedAt:time(-18).replace('000Z','0000000Z')},
  restoreReceipt:{projectRef,archiveSha256:'d'.repeat(64),fullRestoreVerified:true},before:inventory(-21),after:inventory(-17),restored:inventory(-2)};
}
const review=i=>reviewTestStorageRecovery(i,{now});
function blocked(change,finding){
 const i=input();change(i);const r=review(i);assert.equal(r.reviewState,'blocked');assert.ok(r.findings.includes(finding),JSON.stringify(r));assert.equal(r.noObjectBytesObserved,false);return r;
}
test('paired fresh empty inventories compare exact bucket/RLS metadata without declaring backup or restore verified',()=>{
 const r=review(input());assert.equal(r.reviewState,'empty_storage_metadata_matches_review_only');
 assert.equal(r.archiveReceiptDigestMatches,true);assert.deepEqual(r.objectCounts,{before:0,after:0,restored:0});
 assert.equal(r.noObjectBytesObserved,true);assert.equal(r.sourceRestoreMetadataMatch,true);
 for(const k of ['snapshotProvenanceVerified','archiveIntegrityVerified','objectBytesRecoveryVerified','backupVerified','hostedExecutionApproved','deviceReady'])assert.equal(r[k],false);
 assert.doesNotMatch(JSON.stringify(r),/d{64}|a{64}|b{64}|c{64}/);
});
test('any nonempty snapshot, even when all agree, requires separate byte export and verified recovery',()=>{
 blocked(i=>{for(const k of ['before','after','restored'])i[k].objectCount=1;},'storage_object_bytes_require_separate_export_and_restore');
 blocked(i=>{i.after.objectCount=1;},'storage_object_bytes_require_separate_export_and_restore');
});
test('bucket settings, grants/RLS and policy fingerprints must be identical across snapshots',()=>{
 for(const k of ['bucketSettingsSha256','relationSecuritySha256','policySha256']){
  const r=blocked(i=>{i.restored[k]='f'.repeat(64);},'storage_metadata_drift');assert.ok(r.mismatchedFields.includes(k));
 }
});
test('missing private listing bucket, public buckets, missing RLS or orphan metadata blocks even if snapshots match',()=>{
 for(const change of [
  x=>{x.bucketCount=0;x.listingImagesPrivate=false;},x=>{x.publicBucketCount=1;},x=>{x.listingImagesPrivate=false;},
  x=>{x.bucketsRls=false;},x=>{x.objectsRls=false;},x=>{x.objectCount=1;x.orphanMetadataCount=1;}
 ])blocked(i=>['before','after','restored'].forEach(k=>change(i[k])),'storage_security_or_integrity_review_required');
});
test('archive receipt mismatch and partial restore fail closed',()=>{
 blocked(i=>{i.restoreReceipt.archiveSha256='e'.repeat(64);},'archive_receipt_digest_mismatch');
 blocked(i=>{i.restoreReceipt.fullRestoreVerified=false;},'restore_receipt_not_complete');
});
test('stale, future, unpaired or out-of-order inventory timestamps block',()=>{
 for(const change of [
  i=>{i.before.capturedAt=time(-26);},i=>{i.before.capturedAt=time(-19);},i=>{i.after.capturedAt=time(-19);},
  i=>{i.after.capturedAt=time(-12);},i=>{i.restored.capturedAt=time(-18);},i=>{i.restored.capturedAt=time(1);},
  i=>{i.exportReceipt.startedAt=time(-1502);i.exportReceipt.exportedAt=time(-1500);i.before.capturedAt=time(-1503);i.after.capturedAt=time(-1499);}
 ])blocked(change,'stale_or_unordered_recovery_evidence');
});
test('invalid, cross-project and non-aggregate inputs are refused, not coerced',()=>{
 for(const change of [
  i=>{i.before.objectCount='0';},i=>{i.before.objectCount=-1;},i=>{i.before.paths=['private'];},i=>{i.before.capturedAt='2026-02-30T00:00:00.000Z';},
  i=>{i.before.policySha256='raw policy';},i=>{i.before.publicBucketCount=2;},i=>{i.restoreReceipt.projectRef='other';},
  i=>{i.exportReceipt.archiveBytes=0;},i=>{i.restoreReceipt.fullRestoreVerified='true';}
 ]){const i=input();change(i);assert.throws(()=>review(i),/Invalid Test recovery evidence/);}
});
test('inventory SQL uses read only, aggregate digests and no raw Storage contents',()=>{
 const sql=readFileSync(new URL('../scripts/test-storage-recovery-inventory.sql',import.meta.url),'utf8');
 assert.match(sql,/BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;/);
 assert.match(sql,/SET LOCAL search_path = pg_catalog, public;/);
 assert.match(sql,/ROLLBACK;\s*$/);
 assert.match(sql,/sha256\(convert_to/);
 assert.doesNotMatch(sql,/\b(insert into|update .* set|delete from|alter table|create table|drop table|grant execute|revoke execute|set role)\b/i);
 assert.doesNotMatch(sql,/SELECT\s+\*\s+FROM\s+storage|select\s+name\s+from\s+storage/i);
});
test('export PowerShell preserves separate inventory evidence around the existing archive and never skips archive verification',()=>{
 const ps=readFileSync(new URL('../scripts/export-vetit-test-backup.ps1',import.meta.url),'utf8');
 assert.ok(ps.indexOf("'storage-before.json'")<ps.indexOf('--format=custom'));
 assert.ok(ps.indexOf('--format=custom')<ps.indexOf("'storage-after.json'"));
 assert.match(ps,/Read-Host .* -AsSecureString/);assert.match(ps,/PGSSLMODE = 'verify-full'/);
 assert.match(ps,/pg_restore\.exe'\) --list/);assert.match(ps,/archiveSha256 = \(Get-FileHash/);
 assert.match(ps,/Continuing database export/);assert.match(ps,/keep the archive and review separately/);
});
