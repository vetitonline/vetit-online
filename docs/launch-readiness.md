# Vetit Online launch requirements and readiness

Use the [marketplace roadmap](marketplace-roadmap.md), [customer data requirements](customer-marketplace-data-requirements.md), and [Test release plan](browser-acceptance-and-test-release-plan-2026-10-21.md) as the historical requirements baseline. This checklist tracks current evidence and what must pass before launch.

## Environment and release gates

- [ ] Confirm the two environments by project reference before database operations. Development and fixture writes use Vetit Online Test `apfyfmokcynqiaxqvvxx`. Production `aaqnglzqcfdytythqzju` needs separate deployment approval.
- [ ] Reconcile the hosted Test ledger with the frozen seller, moderation, and catalogue-revision release dependencies. Verify backup/recovery, execute in dependency order, and test permissions with anonymous, buyer, seller, provider, reviewer, and unrelated users.
- [ ] Verify Test-only Auth provisioning, seller/provider roles, legal and moderated publication, and private Storage. Use authenticated seller upload and signed readback for fixture photos, and keep account credentials out of Git.
- [ ] Use an isolated Test release and confirm runtime logs, rollback steps, and signed-off acceptance before promoting anything.

## Shared marketplace and mobile

- [x] Web and Expo consume one admin-governed hierarchy and shared published catalogue readers. The [launch taxonomy seed](../supabase/test-project/development/marketplace-launch-taxonomy.sql) adds coverage for pets, aquatics, birds, small animals, reptiles, equines, cattle, buffaloes, sheep, goats, poultry, and other livestock.
- [ ] Verify each combination of All, species, category, search, sort, price bounds, numbered pages and latest-arrivals navigation against published Test products. Include variants, base and variant prices, stock, hidden listings, and seller-uploaded photos.
- [x] English remains the default with a shared registry for India's scheduled languages and reviewed translation fallback. India/INR remains the starting market with per-market availability, compliance and pricing.
- [ ] Run Android and iPhone acceptance with gesture and button navigation, large text, image crops, hardware back, and screen-reader labels. Verify tabs, search, catalogue details, cart, account and appointments. Keep internal actions native and retain explicit handoffs for capabilities that still require the website.

## Business flows and launch evidence

- [ ] Seller and provider onboarding, verification, memberships, inventory and variants. Exercise draft, submission, reviewer decision, publication and safe edits through existing authorization, including denial for unrelated actors.
- [ ] Buyer cart, stock-aware checkout and orders. Validate server-side totals, reservation concurrency, expiry, idempotency, authorization, and buyer/seller fulfillment views. A browser or native preview cart is insufficient launch evidence.
- [ ] Payments and delivery. Confirm Razorpay Route eligibility and sandbox credentials, record signed webhook/retry/refund cases, and test shipment tracking, returns and split settlement. Production payment/delivery activation is separate.
- [ ] Location-based vet, grooming, daycare, boarding and livestock services. Validate location consent and availability, service details, appointment requests, confirmation, cancellation, rescheduling and waitlists with separate customer/provider sessions.
- [ ] Community, safety and moderation. Preserve existing reports and protections, review seller verification and regulated goods, and verify only supported community features are exposed.
- [ ] Run Node and database regression suites plus the [mobile Maestro flows](../mobile/README.md#repeatable-mobile-tests). Record real product and service counts, signed photo readback, allowed/denied operations and actual device runs. Keep browser/HTTP, simulated clients, emulators and physical device evidence distinct.

## Current blocker for populated acceptance

The Test read APIs and taxonomy are independent of seller and reviewer workflow activation. Test lacks the current seller save/submit and reviewer RPCs and approved fixture identities. The [fixture runbook](../supabase/test-project/development/catalogue-mobile-test.md) identifies the missing functions and defines the product, service, and image acceptance data. Use that workflow rather than manufacturing successful publication outcomes with direct inserts.

The offline workflow builders now recognize the existing Test checkpoint. They verify the SHA-256 digests of all seven recorded foundation and reader payloads and exclude only the three known reader entries from the frozen workflow prefix. An unknown ledger entry, out-of-order workflow, or modified payload still blocks execution. Backup, schema fingerprint, owner, grants and RLS checks remain required. Hosted activation is deferred at the owner's direction. Zero products, zero services and zero listing-image objects were observed in Test.

The populated HTTP acceptance test treats missing products, photos, services or appointment slots as failures. A successful empty catalogue response does not satisfy it. Passing the disposable PostgreSQL rehearsal confirms the migration code and exercised authorization checks, while payment, delivery, publication and physical phone acceptance require their own evidence.

## Verification on 10 December 2026

- The local PostgreSQL rehearsal injected a failure after step 7 DDL and before the ledger write. The schema fingerprint, migration count and committed step prefix matched their pre-failure values after rollback. Retrying the original step completed all fourteen prerequisites, followed by the onboarding and catalogue migrations. This exercise leaves the hosted backup and restore gate open.
- Desktop Edge and a Chromium mobile touch profile passed category image decoding, category navigation, search and sort form submission, login entry, signup email validation, the signed-out seller redirect, empty-cart price review, location search and appointment entry on the Astro Test server. Registration, sign-in and populated or authenticated journeys remain open.
- Both populated HTTP checks failed because the expected Test product and service were absent. The seller draft regression fixture now exercises the revision-aware RPC, including stale or unconfirmed receipts and existing permission denials.
- The isolated regression run recorded 531 passing, nine failing and six skipped. Failures remain in order-page fixtures, reviewer escalation and seller route tests. Astro and native TypeScript checks passed. The Expo tunnel delivered both platform bundles, while device navigation and Maestro execution remain open.
- To repeat the browser checks, set `VETIT_PLAYWRIGHT_MODULE` to an absolute path to `playwright-core/index.mjs`, `VETIT_BROWSER_EXECUTABLE` to a local Chromium browser executable, and optionally set `VETIT_ACCEPTANCE_TEST_ORIGIN` to the local or LAN Astro Test origin. Run `node --env-file=.env.development.local --test tests/test-browser-acceptance.mjs`. The populated acceptance command remains in the fixture runbook.

## Follow-up from checkpoint 36eb19b

- The owner confirmed that the Free Test project has no scheduled backups. The [manual backup runbook](test-manual-backup.md) replaces scheduled backup discovery with a logical export and isolated restoration. The hosted gate stays open until the actual Test archive is restored and validated.
- The owner confirmed the Test Session pooler endpoint. A one-entry local password prompt is available for the read-only export. Hosted recovery still requires a successful archive receipt and isolated restore.
- PostgreSQL 17.11 reached the Test Session pooler password challenge with full TLS verification and no credentials. The export now clears inherited libpq service settings. Credential incident cleanup and Test-only password rotation are tracked in the manual backup runbook.
- Desktop and mobile-emulated browser runs both passed appointment sign-in return navigation and the signed-out redirects from Admin, Listing Review and Moderation Cases. Existing-account access and reviewer permissions still require a signed-in Test run.

- The Supabase connector confirmed that the project named Vetit Online Test has ref `apfyfmokcynqiaxqvvxx`, matching the application Test origin. The connector has no backup-list capability. The [Test recovery record](test-backup-evidence-and-restore-review-2026-10-22.md) still needs authenticated backup evidence and a validated isolated target before release SQL or hosted fixture writes.
- The documented recovery options are a [local restore from a downloaded backup](https://supabase.com/docs/guides/local-development/restoring-downloaded-backup) or [restoration to a new project](https://supabase.com/docs/guides/platform/clone-project). Before a binary clone, verify that copied cron jobs, webhooks and external extensions cannot contact live systems. Validate the restored ledger, RLS and grants on the isolated target, and verify Storage bytes separately.
- Android system Back now closes product details and returns non-home tabs to Home inside the app. It delegates to Android from Home. The native component harness exercises these transitions and listener cleanup. The Android step in the existing home/account Maestro flow still needs a device run.
- The order page, reviewer escalation and India seller route regression fixtures now exercise the current locale resolver, reviewer role and revisioned seller API. The browser acceptance flow also checks checkout-to-orders navigation and sign-in with the return route preserved.
- Staff sign-in now uses verified Auth and private no-store responses. The local route regression covers retryable Auth outages, ordinary accounts, and distinct trusted administrator and reviewer redirects. Existing-account access through hosted Test remains open.
- The Test logical export completed and its SHA-256 matched the private receipt. The archived database includes Supabase Vault, which is unavailable in the Windows PostgreSQL installation. A scoped Windows restore cannot establish complete hosted recovery.
- The scoped archive restore passed in a new loopback-only PostgreSQL 17 cluster. It contained seven migration ledger entries, 44 public policies, 34 public RLS-enabled tables, zero Auth users, zero listings and zero Storage object rows. The restore omitted Vault, original ownership and side-effect-capable integration objects. Private evidence was stored outside Git and the cluster was stopped. Desktop and mobile-emulated browser tests both passed after the staff sign-in change.
- The owner confirmed rotating the Test database password and entering the replacement at the successful export prompt. A count-only archive inspection confirmed zero Vault secret rows. The Vault extension still needs a compatible isolated runtime before complete restore verification.
- The owner confirmed the masked PowerShell cleanup removed one exact saved history entry. No further password entry or history cleanup is required for that step.
- The admin category overview now searches published categories at any hierarchy depth and shows the full path for each match. The route regression confirms that an ordinary account or a reviewer cannot load this overview and that a trusted administrator can find a nested category. Administrative category writes, inactive categories and existing-account access remain open.
- Service discovery now explains when browser device location requires a secure origin and keeps city and postcode search available. The buyer catalogue, service search and native customer/provider appointment suites passed 37 local regression tests. Physical device and real signed-in Test journeys remain open.
- The isolated regression suite passed 541 tests with zero failures and six skips. The expanded desktop and mobile-emulated browser journeys both passed, and mobile TypeScript passed. Provisioned customer and seller journeys and iPhone and Android device execution remain open.
