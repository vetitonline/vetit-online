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
