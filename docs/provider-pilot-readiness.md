# Provider pilot: exact read-only capability review

This development-only tool prepares the service-provider release decision using
the nine existing ordered proposal sources. It does not run a migration, change
a feature flag, grant permissions, publish a listing or authorize hosted work.
The provider setup corrections proposal expressly requires a disposable loopback
database; never remove that guard just to make a hosted rollout possible.

## Verify a separately authenticated Test connection

1. Independently identify the isolated Vetit Online **Test** project, not
   Production. Use the existing approved read-only SQL access. Do not run the
   query against a different project or paste credentials into a repository.
2. From the selected clean development checkout, run:
   `node scripts/provider-pilot-readiness.mjs --sql`.
   Execute the emitted single metadata SELECT through the verified Test
   connection; save only the returned `snapshot` JSON object privately (not
   the surrounding transport response). No identities, credentials, customer
   records, or function bodies are selected.
3. Run `node scripts/provider-pilot-readiness.mjs --review <private-snapshot.json>`.
   The tool verifies the nine exact proposal SHA-256s, reports all 25 expected
   public signatures, effective anon/authenticated/service-role/PUBLIC EXECUTE
   grants, declared security mode and empty search path. Missing, malformed,
   duplicate or unexpected metadata cannot be treated as complete.
4. Exit 2 means missing/inconsistent capability or changed/missing source;
   exit 1 means invalid input. Exit 0 means those **metadata checks alone**
   match. Every report sets hostedExecutionApproved, publicationApproved and
   snapshotProvenanceVerified to false. A JSON snapshot cannot certify itself.

The appointment lifecycle proposal establishes five original definer wrappers.
The later availability proposal replaces three of those with guarded invoker
wrappers. The review explicitly distinguishes these modes once the three
provider availability signatures are present, without asserting that a
matching signature proves the later implementation or function body. The
existing photo-policy helper is an explicitly checked definer boundary, and
the provider-activation evidence attestation is service-role only.

## Release sequence, not an executable package

| Proposed stage | Dependency and independent verification |
| --- | --- |
| Appointment lifecycle | Preserve any installed lifecycle; reconcile exact bodies, permissions and migration history. Do not replay matching functions. |
| Provider setup | Seller onboarding and ownership, moderation, existing provider/location schema and RLS. |
| Private service drafts and edits | Setup, approved taxonomy, owner-scoped private records and revision controls. |
| Photos | Private Storage, managed policy delegation, exact provider ownership and image reservation/upload. |
| Service review | Use the scoped-v2 proposal, existing durable moderation, exact replacement of nonservice opening and audited service correction gate. |
| Provider activation | Use scoped-v2, per-business independent reviewer and publication authority, credential/location/profile evidence. A receipt is not a credential-verification provider. |
| Availability | Provider activation and lifecycle; controlled appointment creation and safeguarded legacy behavior. |
| Private setup corrections | Existing setup and moderation; disposable-only proposal needs separately reviewed hosted adaptation, not guard removal. |

Before building a hosted release candidate, independently verify a fresh
private export and isolated restore within the existing release window,
migration payload hashes, schema equivalence, prerequisites, RLS and role
permission behavior, managed Storage policy delegation, no unexpected partial
installation, and real review provenance. Freeze exact new hosted payloads,
test rollback and failure handling in a disposable environment, and obtain
explicit owner approval. This tool intentionally does not assemble or execute
SQL from proposal files. A matching capability report still does not establish
role isolation, valid provider evidence, actual bookings, real payment, hosted
web/iOS/Android builds or publication. Continue the existing fixture runbook;
do not directly seed or fabricate verification.

## 30 December 2026 review

On the independently identified hosted Test project, aggregate read-only
inspection confirmed 23 migration records, four email-confirmed Test accounts,
one nonarchived business, zero nonarchived listings and zero listing image
objects. An exact-signature metadata capture confirmed five lifecycle wrappers
with matching security mode, empty search path and effective role grants; all
20 provider-specific signatures are absent. All nine proposal files matched
their exact pinned bytes. This is not a full schema audit, a runtime role test,
or fresh backup/restore evidence. No database mutation, provider verification,
image upload, deployment or production operation took place.

The next release preparation is the provider-specific dependency/rehearsal and
fresh recovery evidence, not repeating the already installed appointment
lifecycle package or testing an empty service catalogue on physical devices.
Seven focused local tests verify exact sources, read-only query shape,
missing/partial stages, grants, definer/invoker transitions and fail-closed
snapshot handling. The existing fixture-preparation CI also runs these tests
without connecting to a hosted database.


## Scoped provider compatibility correction — 30 December 2026

An exact read-only hosted Test body digest check confirmed the deployed seller
catalogue guard matches the frozen business-scoped moderation migration, and
has_scope, has_any_scope, require_scope and the disabled legacy is_admin
function match the same source. The earlier provider service review proposal
would replace that guard with a legacy global JWT-admin condition. The earlier
provider activation proposal uses the now-disabled global is_admin helper, so
review and publication cannot work on the installed business-scoped model.

Two new unapproved proposals retain the older files unchanged:
`provider-service-review-scoped-v2.proposal.sql` and
`provider-activation-scoped-v2.proposal.sql`. The readiness tool pins these
sources instead of the earlier v1 versions. Each checks exact predecessor
function bodies before any DDL, normalizing CRLF only; this does not establish
a complete schema or grant audit.

The service review guard is the exact frozen guard plus precisely two narrowly
audited correction-resume branches. Activation limits staff review queue and
record visibility to independent reviewers with the exact business review
grant, rechecks and locks current permissions before a decision, requires
publish scope for approval and the publication trigger, and suppresses the
staff approval action when publish scope is absent. Owner consent, trusted
evidence, immutable private requests and public API signatures are preserved.
Earlier v1 proposals remain only for historical disposable rehearsal; never
apply them to the current scoped Test project.

Four focused source-contract tests and the seven readiness tests passed
locally. The existing lightweight fixture workflow now includes a separate
disposable real-PostgreSQL scope authorization rehearsal using actual scoped
functions with synthetic evidence/records. It is not a full hosted activation
or credential review. The isolated workflow result is checked separately.
A fresh Test database and object backup/isolated restore, complete composed
release rehearsal, reviewed atomic migration packaging, real provider evidence
and separate authorization remain necessary. No hosted mutation or deployment
was performed.
