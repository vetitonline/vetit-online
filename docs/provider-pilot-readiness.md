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
| Photos | Use scoped-v2 photo proposal, exact private reservation, immutable client service bytes, managed Storage policy delegation and seller-product continuity. |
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

## Scoped service-photo Storage compatibility — 30 December 2026

The hosted Test catalog inspection confirmed that the currently installed
permissive service-image DELETE policy and restrictive DELETE boundary still
allow the legacy service-write predicate, which admits owners and catalogue
managers for draft or rejected service listings. The previous provider-photo
proposal narrowed the restrictive INSERT boundary but did not change that
DELETE path. Client-side cancellation was absent, but that alone cannot
protect the uploaded bytes. The current listing-image UPDATE restriction
already prevents overwriting listing objects, and public listing metadata
write policies are product-only.

The new unapproved `provider-service-photos-scoped-v2.proposal.sql` preserves
the original photo reservation/retry, read projection and API signatures.
It binds the seven existing Test write policies (role, command, permissive or
restrictive mode and exact expression digest under a fixed search path) before
any DDL, rejects unexpected policy drift, changes both service INSERT layers to
the existing sole-owner visible private-reservation predicate, and removes
client service DELETE authorization at both policy layers. The frozen
product and other-bucket predicates are preserved exactly. Product deletion,
service/public read rules, overwrite denial and role grants are unchanged.
An approved staff retention/removal or image-correction operation needs separate
review; client service deletion is intentionally not reintroduced. Keep v1
unchanged for historical disposable tests; use the new pinned v2 candidate
for the current Test release review.

Four new source-contract tests and seven readiness tests passed locally.
The fixture workflow additionally exercises the real PostgreSQL Storage RLS
layers in a second empty loopback database using actual predecessor policies,
the upload predicate and synthetic reservations. It checks drift refusal,
owner-only upload, hidden/rejected/current-review/foreign/unreserved denial,
no client service byte deletion or replacement, and ordinary product and
unrelated-bucket continuity. This does not test the managed Storage HTTP
service, actual images, live role sessions or full composed hosted release.
No hosted DDL, data, object, feature flag or deployment was changed.

## Provider availability and waitlist compatibility — 30 December 2026

Read-only inspection of the hosted Test project found all eight appointment
lifecycle predecessor bodies, execution grants and security modes matched
the frozen source. The provider-activation prerequisite is pinned to the
scoped-v2 source; it has not been applied in hosted Test.

The earlier availability proposal introduces an India-only eligibility gate,
but the frozen FIFO offer helper could select an older, otherwise eligible
non-IN waitlist entry, reject it at that gate, and never offer the slot to an
eligible Indian customer. This is a release-composition edge case, not a
reported live incident. The separate, unapproved
`provider-availability-scoped-v2.proposal.sql` adds an India filter before
FIFO selection, without changing the existing lock order, deterministic
order, policy/price snapshot, expiry and notification semantics. Other-market
entries remain intact, and existing cancellation, expiry reconciliation,
booking histories, public API signatures and scheduling functions are not
modified by this correction. Prerequisite body digests, security modes,
empty search paths and client/worker execution grants are checked before DDL.
The readiness checker pins the new candidate rather than rewriting v1.

Three new source-contract tests and seven readiness tests passed locally.
A third isolated loopback database in the fixture workflow rehearses the
actual old/new offer helper and eligibility/window filter with synthetic
catalogue, provider-lock and notification fixtures. It exercises old
head-of-line blocking, India FIFO and tied timestamps, duplicate call
prevention, suspended provider and schedule exception rejection,
preserved held/booked slots, price, hold and notification consistency, and
refusal of body/security/grant drift. This is not full composed release,
real mobile or hosted booking acceptance. No hosted writes, activation,
deployment, or real notifications are authorized.

## Composed provider release rehearsal — 30 December 2026

The original provider setup acceptance test remains a historical v1
rehearsal. A new isolated CI database exercises the current pinned
provider candidates together, rather than silently swapping v1 sources.
It checks the four frozen foundation payloads, all fourteen release
payload hashes and order, the exact reviewed anonymous membership-policy
dependency, and the readiness checker's current provider source digests.
Seven provider stages are applied; the separate setup-corrections proposal
remains deliberately outside this release path. Synthetic Auth/Storage
schemas and explicitly scoped reviewer fixtures model the API roles.
The flow covers actual private provider setup and seller verification,
photo upload/immutability, activation evidence and scoped approval,
audited service correction/edit/resubmission, INR service publication,
batch scheduling, waitlist offer, direct booking, public availability,
and suspension with old booking cancellation and offer decline.
It does not verify the full hosted database's later migrations, backups,
managed Auth/Storage, verified external evidence, payments, mobile device
layout or real notification delivery. No hosted SQL, approvals, or
deployment is authorized by this workflow.


## Combined provider release review — 1 January 2027

A subsequent development-only `scripts/provider-pilot-release-review.mjs` coordinates the seven candidate stages with the previously installed appointment lifecycle and exact preserved 23-row Test migration baseline. It pins the existing baseline manifest bytes (SHA-256 `e38d4701eaf0ca9eddc1693ac32c07285ed742b0bb3ae869a0572380adb4bb0a`) and reuses the previous pinned source/signature checker and existing backup freshness validator. It does not create a migration, change an existing proposal, provide an apply mode, or generate executable release SQL.

### Read-only operator workflow

1. Independently confirm the exact isolated Test project `apfyfmokcynqiaxqvvxx` and approved read-only catalog access. From a clean committed development checkout run `node scripts/provider-pilot-release-review.mjs --sql`. Review and run its **single metadata SELECT** on that project only. It returns a UTC observation time, bounded migration ledger version/name/count/payload hashes, schema-catalog drift checksum, and the exact existing 25-function capability projection. No row contents, migration bodies, account IDs or credentials are exported. The checksum is not proof of schema equivalence or database identity.
2. Privately assemble a JSON object outside the checkout with **only** `projectId` (the actual independently identified Test project), `revision` (exact 40-character clean intended development SHA), `catalog` (the SELECT's `snapshot` object, unchanged), and `backup` (null if no verified evidence is available). When the established private recovery evidence is available, `backup` must have exactly `projectId`, `verified`, `successfulAt`, `inspectedAt`, `retentionHours`, `evidenceRef` and `restoreProcedureRef`, using the existing release receipt conventions. Use opaque local private receipt references, never secrets or archive contents. The existing 24-hour recovery / one-hour inspection and minimum retention limits are retained. Catalog evidence must be within one hour and not future-dated.
3. Run `node scripts/provider-pilot-release-review.mjs --review /private/test-release-review.json`. Exit 2 indicates blocking metadata; exit 1 rejects malformed/unavailable evidence, wrong project/revision, or drifted pinned baseline. Exit 0 means only a **metadata review candidate**: exact 23 predecessor rows, unchanged proposal sources, expected installed lifecycle metadata, no partial/unexpected provider installation and fresh attested recovery metadata. The script explicitly never certifies provenance, actual restore, schema equivalence, independent approval, release payload construction, hosted execution or publication. Keep the private snapshot and recovery receipt outside Git. Renew the read-only evidence when the existing freshness limit expires; do not invent or relax it.
4. Reconcile any changed ledger, installed partial stage, altered signatures/role permissions, source drift, or unexpected corrections before further work. Do not repeat the frozen lifecycle package. Setup-corrections remains excluded and disposable-loopback-only. Once recovery and metadata are available, separately verify connection identity, schema and scoped RLS and managed Storage policy delegation, freeze newly reviewed payload versions, rehearse those exact versioned payloads, and obtain separate owner approval before any hosted activation. Actual provider evidence/verification, publication, role/session and populated web/iOS/Android acceptance remain separate.

### Actual read-only observation

At 18:24 UTC on 1 January, the independently identified healthy Test project returned 23 migration ledger rows; all **23** version/name/payload-digest/count entries matched the preserved baseline. All five installed appointment lifecycle signatures, security modes, empty search paths and effective execution grants matched the review contract. All 20 provider-specific signatures are absent, including the excluded setup-correction pair; the seven ordered proposals still match their pinned exact source bytes. The new local report returned `blocked` because no fresh private backup/restore metadata was available. This is the immediate metadata blocker, **not** a claim that other independent approvals, schema equivalence, role/RLS, Storage compatibility, or release and device acceptance have passed. The active development checkpoint at observation was `92e93a969be69b7ab50c7a0ed109e38dbb1f5ea6`. One catalog capture was repeated to recover from local response-parsing trouble; both were SELECT-only. No hosted schema, data, flags, credentials, test email or production deployment changed.

Seven new scenario tests and the seven existing readiness tests passed locally. The existing isolated fixture-preparation CI includes the new tests; no duplicate workflow is introduced.

### Catalog checksum scope correction — 1 January 2027

The version-2 provider catalog snapshot now deliberately covers the same
complete schema scope for all ten metadata arms (schema, relation, column,
function, constraint, index, trigger, policy, default ACL and enum). The earlier
string substitution expanded only the enum scope; most provider-specific
schema metadata was omitted from its checksum. The correction also preserves
Auth and Storage coverage in every arm. This is a scope defect in the
read-only evidence tool, not an observed hosted schema change. The earlier
version-1 snapshot is no longer accepted: independently capture a fresh v2
SELECT result after the updated committed revision is available. Do not
rewrite or compare old hashes as if they were v2 hashes; the earlier verified
ledger/capability findings remain historical evidence. This remains a drift
checksum, not proof of schema equivalence, verified recovery or activation.
