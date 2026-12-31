# Test database / Storage recovery evidence

## Actual read-only observation

At 11:43:38.001 UTC on 31 December 2026 the dedicated Test project
`apfyfmokcynqiaxqvvxx` returned one bucket, zero public buckets, zero
object records and zero orphan metadata records. The listing-images bucket
is private and both Storage tables have RLS enabled. The new aggregate
inventory collector executed successfully in a read-only transaction.
These observations are not an export, independent object-store inventory,
verified backup or restore. Production was not queried or changed.

## Automatic evidence for the next private database export

The existing Windows backup command now attempts to write two aggregate
files, `storage-before.json` and `storage-after.json`, beside the archive and
its existing export receipt, in the private local backup folder. There are
no object paths, names, bytes, raw bucket rows or raw policies in these
snapshots. They capture counts and SHA-256 digests of bucket settings,
relation security and policy expressions. The fixed SQL search path and
UTC timestamp formatting make comparison deterministic for an exact
restore with compatible schema/version/roles. Permission/collection
failure warns and leaves the database archive workflow intact; it does
not create successful Storage evidence. Keep all receipts and archives
outside Git and chat.

Use the existing manual recovery runbook to verify the exact Test
connection, private archive and SHA-256, restore into the new isolated
Vault-enabled instance, and verify the archive, local database, grants,
role behavior and Storage independently. The same inventory SQL can be
run against that independently identified restored local database using
the existing PostgreSQL client. Use `-X -A -t -q -v ON_ERROR_STOP=1` and
`-f scripts/test-storage-recovery-inventory.sql` with the **verified local**
connection arguments, and save the single JSON object to the private
`storage-restored.json` file (UTF-8, using PowerShell Set-Content -Encoding
UTF8 when necessary). Never run a restore or local-role test against the
hosted database.

No extra manual data entry: reuse the existing private export and restore
receipts and the three private storage inventories:

```sh
node scripts/review-test-storage-recovery.mjs export-evidence.json restore-evidence.json storage-before.json storage-after.json storage-restored.json
```

Use actual privately resolved file paths. The restore receipt is the
existing reviewed receipt containing the exact Test projectRef, the
archiveSha256 and fullRestoreVerified. Do not create an affirmative
receipt merely to pass this check. All source before/after/restored
inventory values must match, the source inventory must bracket the
export within five minutes, and the current recovery point must be
within 24 hours. Matching metadata and an empty object record set give
a **review-only** fast path, not backup or release authorization. If
any inventory contains objects, separately inventory the supported
Storage API/S3 interface, export and verify actual object bytes, and
rehearse object recovery. Check for unmanaged/orphaned objects and
in-flight upload activity independently. SQL metadata cannot prove
what is stored by the external object service. Bracketing snapshots
are not tied to pg_dump's own transaction snapshot, so investigate
concurrent changes or any mismatch (including harmless differences in
ACL ordering) rather than relaxing the comparisons.

The reviewer does not open the archive, authenticate receipts, access
Storage, confirm isolated destination identity, verify restoration or
authorise hosted writes. Exit 0 means bounded empty-metadata comparison
matched; 2 means blocked/incomplete or object bytes require separate
handling; 1 means invalid input. The existing archive hashing and
restore verification remain mandatory; do not substitute this tool.

## Verification scope

The inventory SQL was executed read-only on Test. Nine synthetic
scenario tests passed locally. The changed Windows PowerShell script
is parsed by a dedicated Windows CI job; it was not executed against a
real private Windows backup folder or database by this development
batch. A fresh, actual private Test export and isolated restore
receipt are still required.
