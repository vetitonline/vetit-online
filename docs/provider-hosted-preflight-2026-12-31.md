# Provider pilot: hosted predecessor preflight (31 December 2026)

## Scope and verified observation

The isolated Test project `apfyfmokcynqiaxqvvxx` was queried using the read-only
collector at 05:06:41.899 UTC on 31 December 2026, after the disposable
PostgreSQL provider rehearsal at Git checkpoint
`7076ab686c839f426ac143d204944faa7e1b8e75`. No hosted schema, data, grants,
release ledger, deployment alias or production configuration was changed.

| Check | Observed |
|---|---|
| Frozen ledger versions, names, statement counts and applicable payload hashes | 23/23 match |
| Installed appointment lifecycle RPC metadata | 5 match; other 20 planned RPCs absent |
| Exact predecessor function body digests, security mode, empty search path and specified role permissions | 14/14 match |
| Reviewed Storage policy command, mode, roles and expression digests | 7/7 match |
| Storage RLS | enabled; 10 policies total |
| Provider setup, service, activation and release schemas | absent |
| Legacy provider profiles, locations, service offerings, appointment slots | 0 each |
| Catalog drift fingerprint | `6e8853508322214f97036738d064c243` |
| Review result | `preflight_matches_review_only` |

The observed fingerprint is an MD5 catalog change indicator (not proof of
identity, backup integrity or exact restore). It includes Auth and Storage
metadata plus the application schemas used by the prior executor, extended
to onboarding, catalogue, provider setup/services/activation and extensions.
The collector returns only fixed metadata, digests and aggregate counts, not
function text, credentials, Auth user records or Storage objects. No snapshot
containing individual business/customer records should be placed in Git.

The function and policy requirements come from the frozen scoped proposals,
not from the collected snapshot. The trigger function
`public.guard_seller_catalog_mutations()` is checked for public, anon and
authenticated EXECUTE denial; the pinned review source does not specify its
service-role EXECUTE permission. This check does not claim to constrain that
one ACL. The seventh-stage activation helper is not yet installed and will be
checked by the availability proposal itself. Seven named Storage policies are
checked, not every managed clause, bucket, grant or effective Storage role.
The count of ten does not by itself prove all other policies are safe.

## Reproduce a read-only review

1. Verify independently that the connection is to the isolated Test project.
2. Generate the collector with `node scripts/provider-hosted-preflight.mjs --sql`.
   It is one read-only transaction with a fixed search path, then rollback.
3. Run that SQL on the verified Test connection with a permitted metadata
   reader; save only the single returned **snapshot object** privately.
4. Run `node scripts/provider-hosted-preflight.mjs --review <private-snapshot.json>`.
   Exit 0 means the bounded metadata matched for review only; 2 means drift
   or staleness blocked the plan; 1 means malformed input or source drift.
   Recollect if older than one hour, future-dated or after any schema change.

## Remaining release gates

- The last independently verified private backup/isolated restore checkpoint
  was 28 December. The 24-hour backup freshness window has expired. The
  five-minute Git backup monitor is not a database or Storage backup.
- Refresh a private Test export and restore in an isolated Vault-enabled
  environment, following the existing Test backup runbook. Retain the backup
  and private receipts outside Git. Capture Storage recovery evidence too.
- Compare restored/current metadata and prove actual executor identity and
  managed Storage delegation; rehearse exact hosted transaction, ledger and
  receipt payloads on the restored schema. Inspect all relevant effective
  policies/privileges and independently verify real-role behavior.
- Obtain approval for exact Test-only payload, rollback/resume and deployment
  before any hosted write. Never replay the existing 23 ledger entries.
- Populate approved non-production fixtures and align the actual Test
  web/API/mobile revision before resuming physical-device testing.

The result is deliberately not release approval, backup verification,
provenance verification, publication approval or device readiness.
