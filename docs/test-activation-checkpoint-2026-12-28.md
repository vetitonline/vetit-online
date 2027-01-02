# Vetit Online Test activation checkpoint — 28 December 2026

## Read-only evidence at development revision 5e33151086afc49e6e02634f9c45cb8bac4a206f

GitHub isolated payment commerce rehearsal 52299313938 completed successfully. The Supabase connector independently identified `apfyfmokcynqiaxqvvxx` as Vetit Online Test, ACTIVE_HEALTHY, eu-west-1, PostgreSQL 17.11. The source was the hosted isolated Test project, not production or a simulated client.

| Aggregate or capability | Observed |
| --- | --- |
| Dedicated buyer identity | 1 |
| Confirmed dedicated buyer | 0 |
| Active, nonarchived businesses | 0 |
| Nonarchived product listings / published subset | 0 / 0 |
| Nonarchived service listings / published subset | 0 / 0 |
| Objects in listing-images bucket | 0 |
| Required named public functions present | 0 of 9 |

The aggregate query tested only name existence (not signatures, privileges, execution or RLS). The missing functions are `onboard_seller_business_v2`, `save_seller_product_v2`, `submit_seller_product_v2`, `moderation_open`, `moderation_decide`, `admin_listing_queue`, `create_provider_setup_v1`, `read_provider_setup_correction_v1`, and `edit_provider_setup_correction_v1`. The confirmed-buyer result does not establish whether the email templates currently contain a code; dashboard configuration and one fresh delivery after the changes remain unverified.

The hosted migration list contains exactly these seven version/name pairs:

| Version | Name |
| --- | --- |
| 20261008223605 | vetit_marketplace_baseline_20261009000000 |
| 20261008233606 | vetit_business_private_fields |
| 20261009000613 | vetit_seller_backend_foundation |
| 20261009082833 | vetit_seller_security_hardening |
| 20261205104248 | vetit_20261024134913_public_catalogue_page |
| 20261205104431 | vetit_20261024151034_catalogue_indexed_search_cursor |
| 20261205105137 | vetit_20261205104935_test_catalogue_anon_membership_policy_dependencies |

This matches the recorded seven-row checkpoint by names and versions only. SQL payload hashes, schema fingerprint, grant/role/RLS equivalence and fresh restore evidence were not checked by this read. Do not treat the list as release authorization or replay the reader migrations. No emails, writes, configuration changes, hosted migrations, deployments or production operations occurred.

## Ordered next release window

This checklist consolidates the existing runbooks; it does not replace their guards or authorize execution. Do not repeat physical tests before the prerequisites are satisfied.

1. **Freeze the Test candidate and recovery.** Confirm laptop/remote sync at the selected clean feature revision. Reconcile the seven exact ledger payload digests and schema fingerprint with the existing frozen workflow builders' hosted checkpoint mode. Reuse the 17 December Vault-capable recovery evidence only within its documented freshness scope; otherwise take a new private Test export and validate isolated restore per [the recovery runbook](test-manual-backup.md). Never expose credentials or put archive contents in Git. Stop at any mismatch; no ledger repair.
2. **Request one clearly scoped owner approval for the reviewed Test activation package.** Identify the exact project, source and payload hashes, ordered migration plan, recovery evidence and allowed executor before any hosted mutation. Use the existing fourteen frozen workflow prerequisites, onboarding r2 apply and catalogue-revision guard in their reviewed dependency order, excluding only the previously applied reader entries as the builder directs. Independently review and sequence the current seller onboarding/provider proposals and their dependencies where not already included; do not imply every development proposal belongs in one package. Verify signature/grant/RLS/capability and role checks after each approved batch. More recent proposals, pilot flags, payments, and booking state-changing rehearsals require their own reviewed scope. The current seven-row hosted ledger does not prove these release packages have been generated or approved.
3. **Test authentication.** Confirm protected HTTPS Preview and exact dedicated Test API configuration. Preserve the existing verified web confirmation link and correct both Confirm sign up and Magic link/OTP templates to include a clearly labelled typed OTP, with separate Test settings approval if needed. Do not change SMTP credentials, user confirmation flags, redirect allowlists or existing accounts unnecessarily. When the owner is available, one fresh existing-buyer OTP pilot as specified in [the Auth runbook](test-auth-cross-device.md). Do not replay the previous link-only email. A successful code requires independently verified session/role, sign-out and restoration evidence.
4. **Populate via real Test application flows, not direct writes.** Existing dedicated administrator, reviewer, seller and buyer identities should be reused; check provider identity and reviewer business scope without duplicate accounts. Use the approved seller onboarding, draft, photo, review and publication paths in [the fixture runbook](../supabase/test-project/development/catalogue-mobile-test.md). Prepare at least one approved pet product with uploaded photo, livestock product with variant/stock, and a dedicated India service with available slot. No real seller/customer data, no live billing, no false publication outcome.
5. **Validate one matching revision.** Separately approve deployment to the protected Test website and dedicated Test API, keep production untouched; match both to the current Test build and verify the native bundle labels. Run the existing one-shot public API check plus exact fixture checks only after fixtures exist. Exit 0 is not a full acceptance pass. Perform the authenticated protected browser review, then the consolidated 30–45 minute iPhone and Android session with the owner using [the existing acceptance record](physical-device-acceptance-2026-12-25.md). No repetition of previously accepted navigation unless affected. If any prerequisite is missing, record blocked and reschedule only the missing checks.

**Go/no-go:** currently no-go for populated, authenticated browser/device acceptance and private seller onboarding. Development CI is green, but activation, authentication and real fixtures are separate. The official business mailbox, seller outreach, payment sandbox and commercial/production launch approvals are not authorized by Test activation. Do not merge main or deploy production without owner approval.

## Synthetic marketplace fixture preparation — 28 December 2026

At feature revision `d70c12a8a59e2bfe59e0580c2173b31a4f3e4d5e`, a read-only query hashed the seven hosted migration ledger statement payloads using the existing checkpoint convention; all seven matched the frozen expected digests. Separate exact-byte SHA-256 checks of the frozen release manifest and all fourteen migration files at that source revision matched all 15 expected hashes. This verifies those payloads, not hosted schema equivalence, grants, role/RLS behaviour, configuration or restore freshness. The source revision's earlier CI run 52299313938 passed; this fixture package has three focused offline validation tests passing.

The most recent recorded Vault-capable recovery verification is 17 December; it is outside the 24-hour release freshness limit. No newer verified private Test backup/isolated restore was available in this session. Stop before hosted writes; use the established backup and restore runbook and satisfy the inspection freshness guard too. Do not relax the guards or manufacture evidence. The owner approved preparing and populating fictional Test data; this does not waive recovery, taxonomy, account, independent publication or protected deployment gates.

Prepared [the fictional acceptance manifest](../supabase/test-project/fixtures/marketplace-acceptance-20261228.json) and [usage instructions](../supabase/test-project/fixtures/README.md): ten separate owner slots (four product merchants, six service providers), fourteen product drafts covering all 24 currently configured animal species, six service drafts, variants/prices/stock and city/state/PIN/slot inputs. The observed active Test taxonomy contains 51 product categories and one service category (veterinary care). Five additional service category proposals require approved activation and species links. Image filenames and briefs are prepared, but actual image files, Test identities, approval outcomes and hosted listing/booking records are not created. The offline tests validate the existing app normalizers and distinguish proposals from active taxonomy; they do not constitute live acceptance.

Next: obtain fresh verified recovery evidence, satisfy the existing reviewed activation guards, populate through dedicated authenticated Test seller/provider/reviewer workflows, upload approved synthetic images, populate additional approved service categories and slots, then perform one matching protected browser and cross-device review. No real contact data, hosted mutation, Test deployment, main merge or production action occurred.

## Synthetic product image package

All fourteen product-image filenames now have separate AI-generated fictional sample PNGs in [the fixture images directory](../supabase/test-project/fixtures/images/), with manifest SHA-256, dimensions and byte count. The contact sheet was visually checked and its tiles extracted as individual 313–314 pixel images; these are only for Test upload/rendering, not actual seller photography or production-quality image approval. A new focused offline image-integrity test passed; previously completed fixture data and frozen payload tests were not repeated. No hosted image upload, listing publication, database mutation, deployment or new recovery verification was performed. The fresh private Test backup and isolated restore remain prerequisites to the approved activation and sample data upload.


## Hosted Test email delivery and buyer identity evidence — 28 December 2026, 18:41–18:44 GMT

Source checkpoint before this documentation-only update: `518cb11c9ccf5d11d60506acbeb1ab9de392b381` on the existing development branch. Read-only project and Auth evidence identified the isolated Test project `apfyfmokcynqiaxqvvxx`, ACTIVE_HEALTHY. Production was not contacted.

- Before the controlled verification, the dedicated buyer existed but was unconfirmed. The earlier (25 December) confirmation sends were the last relevant inbox messages; recent Test Auth logs showed a successful administrator session refresh but no fresh buyer email request.
- A direct, single existing-buyer signup confirmation resend to Test Auth returned HTTP 200. Gmail independently received **Confirm your email address** from `no-reply@mail.vetit.online` at 18:41:21 GMT. Its template contained a confirmation link and a labelled verification-code alternative.
- The actual hosted email link returned 308 (path normalization), then 302 to an external access gate. The protected Preview form could not be exercised from the unauthenticated remote test session. No protection was disabled, and the external redirect was not followed.
- A direct Test Auth confirmation using the delivered email link's hash returned HTTP 200 and issued a session. An authenticated User endpoint lookup returned HTTP 200, matched the existing dedicated buyer identity, and confirmed the email. A separate read of the Test Auth user metadata independently verified the buyer is confirmed and has signed in. No user flag was manually changed and no new user was created.
- After the buyer was confirmed, a distinct existing-account, no-new-user OTP request returned HTTP 200; Gmail independently received **Your sign-in link** from the same sender at 18:44:06 GMT. This template also contained a labelled verification-code alternative. No code or links are recorded. The typed one-time code itself was unavailable for authorized remote verification; actual typed-code submission, native role/session restoration and sign-out have not been validated. Do not send further pilot emails merely to reproduce delivery.

**Result:** delivery is verified for both signup confirmation and existing-account sign-in messages; the dedicated buyer's email verification and direct isolated Auth session are verified. Hosted protected browser confirmation, native typed-code session, independently verified application role/API session, physical iPhone/Android and populated fixtures remain pending. Do not classify this as complete end-to-end browser or device acceptance. No SMTP/template configuration, database schema, release migrations, production deployment or main merge was performed. The fresh private Test backup/isolated restore, reviewed activation plan and matching protected Test build remain mandatory gates before further hosted data mutations or physical acceptance.

## Recovered local activation evidence

The following historical notes preserve the local rehearsal and migration custody evidence. The newer shared checkpoint and the completion receipt below supersede their pending status.

The private execution receipt confirms that step 14, seller onboarding r2 and the catalogue revision guard committed on 28 December 2026 at 17:56 UTC. The final hosted Test ledger contained 23 entries.

### Release candidate and owner approval

Candidate revision `518cb11c9ccf5d11d60506acbeb1ab9de392b381`. Test project `apfyfmokcynqiaxqvvxx`. The fresh 28 December 14:42 UTC export was verified in an offline PostgreSQL restore with Vault. The private receipt records matching migration history, 44 public RLS policies, and equivalent ownership, RLS flags and effective privileges across 73 relations. The restored baseline and original archive were preserved. The hosted read-only preflight matched all seven migration payload digests, found no release executor receipts, and counted four Auth users and zero businesses, listings or listing image rows.

| Order | Package | Exact release input |
| --- | --- | --- |
| 1–14 | `vetit-test-20261021-r1` | Manifest SHA-256 `1c23b6b330360e5374dc0ad958ba446bc84327181fb9290026481c741a0d8655` pins all fourteen ordered migrations, `20261021133609` through `20261021133642`. |
| 15 | Seller onboarding r2, apply | `20261022091620`, SHA-256 `f8beeecd7e02690d6178dedffe2c9319394df1ee6ed86a9ca55bd56a8179a8db` |
| 16 | Catalogue revision guard, apply | `20261022134631`, SHA-256 `2a0aa8a92bbdb722ec3f5d17a82126faf33e5ad0543f6431355d6f6990b253ab` |

Use the existing transaction wrappers and an explicitly verified Test PostgreSQL session as `postgres` only after the operator execution path is verified. Each wrapper must retain its ledger, receipt, freshness, privilege and schema checks. The seven existing migration entries are preserved; pause payloads are outside this batch.

The first eight wrapped migrations passed as `postgres` on a fresh offline clone. Step 9 failed with `must be owner of table objects`; the clone was stopped and retained. Steps 10–16 did not run. Hosted Test `storage.objects` is owned by `supabase_storage_admin`. The hosted `postgres` role has no membership or superuser access, but Supabase's managed `supautils.policy_grants` explicitly lists `storage.objects` for `postgres`. This explains why ownership alone is insufficient to conclude hosted incompatibility. It does not prove that the exact step 9 and 11 policy DDL executes. The broad raw schema checksums of the restore and hosted project also differ; the narrower normalized recovery evidence is not a substitute for a fresh hosted guard.

**Proposed single Test-only approval.** Permit a rollback-only compatibility check of the exact Storage policy operations using the managed `postgres` grant, followed by the 16 payloads above and the fictional fixture pilot only once a like-for-like rehearsal and the existing fresh recovery/hosted checkpoint gates pass. Confirm the release executor and matching Test web/API revision before application writes. Stop on any failed guard and retain completed receipts. No ownership transfer, grant expansion, RLS bypass, manual ledger repair, pause SQL, direct fixture seeding, real payments, main merge or Production deployment is in scope.

After those gates, use the existing dedicated pilot seller and independent reviewer flows for the prepared pet and livestock product listings, with genuine Test image uploads from the fixture PNGs and publication readback. Use the prepared veterinary fixture only if a dedicated provider identity, approved provider workflow and availability setup are already verified. The five additional service categories and unreviewed provider proposals are outside the frozen release. Further owner slots and listings depend on validated role access and onboarding. Verify private draft visibility, public catalogue/image readback and role isolation before expanding.

### Approved compatibility check

The owner approved the conditional package. On the exact hosted Test project, `postgres` successfully created and altered a restrictive probe policy on `storage.objects` inside an explicit rollback transaction. An independent read-only check confirmed that the policy was absent afterward and the ledger remained at seven entries. This confirms managed policy delegation for these commands; the probe did not execute the full step 9 or step 11 policies. The offline recovery runtime preloads Vault but has no active `supautils.policy_grants` setting. The remaining release rehearsal therefore still needs a managed-compatible runtime. Seventeen focused offline tests passed for the frozen migration, onboarding, catalogue and fixture packages. No migration or fixture publication has been committed to hosted Test.

### Managed-runtime rehearsal completed

The cached, digest-pinned Supabase PostgreSQL 17.11 image contains the `supautils` library in its Nix store. A separate, network-disabled copy of the stopped recovery cluster preloaded it and delegated only `storage.objects` policy operations to the non-superuser `postgres` role. The local Vault runtime files stayed on this laptop. The original archive and recovery container were preserved. A rolled-back probe confirmed delegated CREATE and ALTER POLICY.

The existing eight-step local checkpoint advanced through frozen steps 9–14, onboarding r2 and the catalogue revision guard. The catalogue wrapper correctly refused the first invocation without the connection attestation. Retrying only that wrapper on the independently identified offline Test clone with the required session setting passed. Final ledger count: 23 (seven preserved entries and sixteen applied locally). The rehearsal container was stopped and retained.

A fresh hosted read-only check returned the same pre-release schema fingerprint and seven ledger rows, with no executor schema. Hosted execution still needs a verified, TLS-authenticated Test `psql` session and review of the wrapper-aware execution path. The Windows per-user PostgreSQL password file was absent. Confirm recovery freshness at execution time and verify matching web/API revisions before fixture work. Existing conditional approval remains recorded. No hosted release has been started.

### Hosted checkpoint after step 13

The masked Test runner committed through frozen step 13. Its private receipt recorded a stop during the post-commit reconciliation. Hosted read-only evidence confirmed 20 ledger entries and 13 atomic receipts. Step 13 (`20261021133640`) had exactly one SQL statement; its SHA-256 matched the frozen SQL converted to LF, and restoring CRLF produced the exact frozen SHA-256. The package and payload receipt hashes matched, and the receipt schema fingerprint matched the current hosted schema.

The continuation starts at step 14 and preserves the immutable ledger and release files. The private runner binds only the known step 13 LF byte sequence as a hex-encoded SQL comparison in the three remaining transaction wrappers. Every other comparison remains exact. It verifies the atomic receipt and hosted schema fingerprint before any mutation, and checks the ledger after step 14, onboarding and catalogue activation. The guarded continuation passed local preparation and awaits masked Test database authentication.


## Current Test-only read-only reconciliation — 1 January 2027, 17:45 UTC

Source revision `950a64ed1009917517a0360d668edaf14b92c567`, isolated commerce workflow 53163348765 and Vercel development preview passed. A one-shot aggregate on the independently identified, healthy `apfyfmokcynqiaxqvvxx` Vetit Online Test project (eu-west-1, PostgreSQL 17.11) returned the following. No account identifiers, emails, listing fields, tokens, or credentials were read into this record. This supersedes historical aggregate observations above, not the private migration execution or recovery receipts.

| Aggregate or capability | Current observation |
|---|---|
| Hosted migration ledger | 23 rows (consistent in count with completed 28 December activation; exact payloads/schema not re-attested by this query) |
| Auth accounts / email-confirmed | 4 / 4 (aggregate, not authenticated app-role proof) |
| Active nonarchived businesses | 1 (not proof of exact dedicated seller identity) |
| Nonarchived / published products | 0 / 0 |
| Nonarchived / published services | 0 / 0 |
| Listing-image objects | 0 |
| Six seller/moderation function names | One public signature each; authenticated EXECUTE present, anon EXECUTE absent |
| Three initial provider/correction function names | Absent |

Function checks used PostgreSQL catalogue and effective role execute privileges for the named functions only: `onboard_seller_business_v2`, `save_seller_product_v2`, `submit_seller_product_v2`, `moderation_open`, `moderation_decide`, `admin_listing_queue` (present); `create_provider_setup_v1`, `read_provider_setup_correction_v1`, `edit_provider_setup_correction_v1` (absent). They do not prove exact parameter types, internal checks, RLS, eligible owner/reviewer membership, permission to execute a write or current app configuration. No migration was reapplied or hosted data/configuration changed.

**Next narrow pilot:** the two existing fixture utilities now explicitly support the seven initial products independently of a provider workspace. The new version-4 publication receipt also requires exact matched photo bytes and refuses service/slot fields. It does not certify the combined initial scope, recovery or any release. Product preparation/permissioned write pilot remains blocked until fresh verified Test recovery (28 December evidence is expired, no newer evidence inspected), revision-matched protected deployment, exact seller/reviewer roles and approved write scope are confirmed. Service setup/category/slot acceptance remains separate and blocked on reviewed provisioning. Do not repeat the completed frozen activation package or send a new OTP solely to reproduce previously verified delivery. No populated browser or phone acceptance is claimed. The earlier owner-approved fictional data intention is not unrestricted permission for newer proposals or production.

## Focused initial product-pilot prerequisites and policy proposal — 1 January 2027, 20:10 UTC

Source revision `bc5b2249408e4cdbe2d6322951e53d9b34dc1a33` (isolated CI 53187803404 passed). One targeted, read-only query on the same hosted Test project established the more precise readiness evidence below. No identity or contact records are copied, and no data or policy was changed.

- India/INR market active. All eight required active product-category/species links for the seven initial fictional products exist. Do not reseed taxonomy.
- Exact pilot seller manifest slot `pilot-seller`, company, IN, display name `Vetit Test General Pet and Farm Supplies`: zero matching nonarchived businesses, zero active/verified matching businesses and zero confirmed owner candidates for the intended single-business slot. The unrelated business observed earlier is not a replacement for this seller; preserve it.
- One globally enabled, email-confirmed reviewer candidate with the trusted reviewer claim, but zero independent review+publish scopes for the intended business. This is not an authenticated role/session or onboarding acceptance.
- Existing current product policies: `feeding-accessories` and `livestock-care`, both ordinary; do not replace them or infer that existing policy automatically approves a listing. The other five product category policies and the company seller policy are absent.

### Exact candidate scope (review only, not executable or approved)

Six missing rows are proposed for controlled **synthetic Test only**. This is a review specification for the existing moderation mechanism, not a migration, permission grant, approval, legal classification, or new moderation feature. Each candidate uses IN, manual independent review, `automatic_eligible = false`, and the listed preliminary classification only for the fictional fixture scenario. A qualified policy reviewer must validate classification, market-wide effects, product restrictions and any actual business type before approving values or a write. Categories are not product-specific policies: these rows would affect other listings in that market and companies, not just the seven fixtures. If any unrelated subject exists that would be affected, stop and explicitly review scope. No actual policy version is issued here.

| Subject | Exact selector | Intended fixture | Required species link(s) | Preliminary candidate classification |
|---|---|---|---|---|
| Seller | company | pilot-seller | n/a | ordinary (manual) |
| Product | `adult-cat-food` | `cat-food` | `cats` | ordinary (manual) |
| Product | `adult-dog-food` | `dog-food` | `dogs` | ordinary (manual) |
| Product | `cat-litter` | `litter-tray` | `cats` | ordinary (manual) |
| Product | `aquatic-filtration` | `sponge-filter` | `fish` | ordinary (manual) |
| Product | `small-animal-care` | `willow-tunnel` | `rabbits` | ordinary (manual) |

The retained existing ordinary policies cover `bowl` (dogs, feeding-accessories) and `calf-bucket` (cattle, buffaloes, livestock-care). Do not alter current policy values. Any medical/veterinary/regulated claims, live-animal offerings, prohibited goods, or sensitive-return decisions are outside this proposal; this does not change return eligibility or permit auto-publication. The candidate does not create seller accounts, grant reviewer permissions, certify business identity, or manufacture any attestations.

**Execution remains blocked** until the existing fresh verified Test recovery/restore gate passes, protected Test revision matches, operator roles and policy approvals are confirmed, and explicit new write scope is documented. Before applying approved configuration, recheck these exact missing predicates and whether other businesses/listings would be affected in the same transaction. Resolve actual IDs from the independently verified Test schema; never guess or reuse production IDs. Refuse drift, duplicates or changes to existing policies. Use existing owner onboarding and scoped independent reviewer flows, confirm all required verification/content/image/legal attestations and actual authenticated role isolation. Then publish seven fictional product/photo fixtures through the existing application, verify real readback and complete the populated acceptance on web, iOS and Android. No provider/service fixture, payment or Production operation is included. The 28 December recovery set is outside the required 24-hour freshness window; a fresh private export and restore need the existing authorized operator environment. No backup beyond inspected evidence is claimed.

### Initial product-only disposable rehearsal — 2 January 2027

Added `tests/initial-product-pilot.postgres.mjs` and a path-scoped isolated CI job to connect the exact seven initial product draft candidates to the pinned 23-source schema, actual owner onboarding RPC, catalogue revision-guarded save/submit, independent manual seller and product moderation, synthetic Storage metadata, and both public catalogue readers. The rehearsal checks six animal filters, price/currency and image metadata; it simulates the six proposed missing policies and two existing selectors with manual-only values, not actual hosted policy contents or approvals. Evidence is synthetic; it does not verify real uploaded image bytes, hosted policies/recovery, stock activation, browser/device acceptance, or the actual hosted pilot. Run result must be checked on the exact commit before use. Existing hosted write gates remain unchanged.
First CI run `53224910619` reached real seller onboarding and the seven-candidate plan, then refused manual seller approval: `reasons_for` requires a public email or phone (`APPLICATION_INCOMPLETE`), while the fixture owner has no contact by design. The disposable rehearsal therefore uses a non-deliverable `.invalid` email only in its synthetic onboarding call. The actual hosted pilot must use an appropriately authorized contact and verify it separately; do not publish an invented address or send notification mail. No hosted configuration has been changed.

Verified corrected commit `048c2956edfc54b584ad786700c293f5f88a3be0`: isolated GitHub Actions run `53225019256` completed successfully on 2 January 2027. Logs confirm actual owner onboarding/retry, independent manual seller verification, each of the seven exact fixture save/submit/manual-publication paths, and both anonymous catalogue readers, signed-in customer read and all six species filters. The run also confirms the exact INR minimum/base prices and image metadata. No hosted Test/Production writes, real Storage object bytes, real policy approval, stock activation, customer-device acceptance or payment operation. Preserve the contact and fresh-recovery gates; no repeated run needed for this documentation-only record.

### Seller verification contact guidance — 2 January 2027

Resolved the user-facing mismatch exposed by the product rehearsal: a contact-free seller draft remains permitted, but existing durable verification requires at least one public business email or phone. Web onboarding and the seller workspace, plus the shared iOS/Android onboarding and review screens, now explain that a website alone is insufficient and the contact must be appropriate for public business use. Existing pending/rejected owner profiles receive an additive actor-scoped `verificationContactPresent` boolean, not raw contact fields or any new approval authority; older clients without the field retain an unknown state. The native screen offers an explicit existing website profile-edit handoff only when configured web and API origins are identical; otherwise it provides guidance to use the matching seller site. No automatic browser navigation, no new contact-edit mutation, and no verification of contact ownership/delivery. Refresh after a correction; never create a replacement seller.

Focused local regression: 35 tests passed across the actual web route/frontmatter and simulated iOS/Android component/controller; existing onboarding authorization, draft creation, no-store and receipt protections remain. Hosted recovery/identity/role/policy gates, real image upload and physical-device acceptance remain open. No hosted writes, policy changes or production deployment.

Broader commerce CI `53270059127` exposed that provider setup/service modules use the same ownership reader. Corrected the reader to retain its original minimum projection by default; only seller-profile GET, web onboarding and confirmed seller-creation readback opt into the contact boolean. Provider APIs neither select contact values nor receive the new status field. This fixes the regression without altering provider workflows or relaxing contact-specific read failure checks.

Corrected contact-guidance change `63c22c48245d30360419441a107415d5eb4b2493` subsequently passed full isolated commerce workflow `53270241125`.

### Native missing-contact correction — 2 January 2027

The shared iOS/Android onboarding now lets an authenticated current owner add a missing public business email/phone in-app, with explicit input review and confirmation. It uses a narrow PATCH on the existing Test onboarding API, the same shared web contact validation, exact verified bearer/actor, existing owner lookup, and current authenticated `businesses` contact-column grants/RLS. The conditional UPDATE compares both originally missing contact values and the active IN business's exact pending/rejected verification state; it only writes those two contact fields and requires a matching affected-row receipt and owner status readback. It never replaces a populated contact, creates a replacement business, changes verification/legal/KYC or publishes anything. The owner selection precedes the write; current database RLS remains authoritative for the existing owner/admin edit permission, not a new atomic sole-owner registry. Uncertain writes are not retried; refresh the private profile. The previous optional same-origin web editor remains a fallback. No raw contact values are projected in the receipt, no notification is sent, and no new migration or hosted changes are required by this code. Existing moderation fingerprints invalidate stale evidence after a correction; review or resubmit using the existing application. The disposable product pilot is extended to prove the contact-free application denial, authenticated correction, foreign/stale refusal, and fresh independent review rather than pre-filling a fictitious contact on creation. Only a synthetic .invalid contact is used there; actual authorized contact and hosted recovery/role/approval gates remain separate. Physical-device and hosted Test acceptance remain pending.

Focused local checks passed: 54 tests across web business route, shared seller validation and actual native component/controller/API contracts (including iOS/Android correction, explicit confirmation, stale writes and uncertain recovery). The isolated product pilot workflow `53286531268` passed on `8ca2ad6614bf6e9692d901c759802118cd6aaddf`, including owner correction under the frozen permission model, refusal of stale/foreign writes and invalidation of earlier approval evidence. Fixture workflow `53286531277` and service directory workflow `53286531266` also passed. Commerce workflow `53286531269` caught an outdated native gateway test expecting onboarding PATCH to return 404. Updated only the test's allowed-method expectations and added explicit signed-only, query-scope and exact-path checks; all 19 local gateway tests passed. Corrected checkpoint `3476ef4c8ce558e61879f4ea55822ea2aa01c2d1` passed the full isolated commerce workflow `53286835258` on 2 January 2027. No hosted Test or physical-device result is implied.

The [remaining physical-device acceptance plan](physical-device-acceptance-2026-12-25.md#2-january-2027--remaining-device-acceptance) reconciles the 28 December email delivery evidence, current product-pilot gates and distinct service prerequisites. No new test run, email, hosted mutation, device action or release approval is required by this documentation reconciliation itself.

### Product-only runtime readiness — 2 January 2027

The existing one-shot Test runtime diagnostic now accepts the explicit `--scope=initial-products` argument, aligned with the already supported seven-product preparation/publication receipts. It preserves exact Test origin/revision, both catalogue contracts, launch animal taxonomy and all four anonymous boundary checks, with seven bounded GET requests and no service query. The default full scope is unchanged; a partial result cannot set the full readiness flags to true. The selected scope checks only runtime/sample presence; exact IDs and image bytes, recovery/approval, roles, protected browser, native label and physical devices remain unverified. Eleven focused local tests passed, including exact actual middleware coverage, empty/mismatched samples, stale revision, boundary failures and strict scope arguments. Updated the existing middleware test harness to include its current referrer-policy helper, with no production middleware change. No hosted requests or changes, email, deployment, device actions or repeated database rehearsals.
