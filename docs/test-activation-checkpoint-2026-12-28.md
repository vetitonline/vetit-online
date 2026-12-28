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
