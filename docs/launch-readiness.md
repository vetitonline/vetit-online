# Vetit Online launch requirements and readiness

Use the [marketplace roadmap](marketplace-roadmap.md), [customer data requirements](customer-marketplace-data-requirements.md), and [Test release plan](browser-acceptance-and-test-release-plan-2026-10-21.md) as the historical requirements baseline. This checklist tracks current evidence and what must pass before launch. The consolidated [marketplace functionality coverage](marketplace-functionality-coverage.md) tracks the entire scope, gaps, and operational gates; it distinguishes development from launch acceptance.

## Environment and release gates

- The 17 December Test export was verified and restored in a new database inside an offline, Vault-capable local container. It recovered four Auth users and identities, seven migration records and 44 public policies. The listing-image bucket remained private, anonymous Auth and Vault reads were denied, and the synthetic Vault encryption round trip passed with rollback. Hosted activation remains deferred during development-only work. Check release-window freshness before applying migrations.

- The native Test launcher uses the isolated HTTPS API for both platforms and keeps explicit browser journeys on the protected website Preview. iOS and Android Hermes exports passed with this configuration. A fresh, read-only Test capability query confirmed that `save_seller_product_v2`, `submit_seller_product_v2`, `moderation_open`, `moderation_decide`, and `admin_listing_queue` are absent. Fixture approval and image publication depend on the reviewed workflow release and recovery evidence. Physical-device Auth and signed-in role acceptance are pending.
- The isolated `vetit-native-test-api` deployment at `https://vetit-native-test-api.vercel.app` uses the prebuilt `d39a3f6` Test checkout. Its public HTTPS smoke test returned 24 animal entries, 52 categories, zero published products and zero published services. Missing and invalid bearers returned 401, while `/admin` and `/api/auth/otp` returned 404. Vercel assigned its first deployment to the new project's default environment. The existing website projects and domains were not used. Live role isolation and device sign-in, restoration and sign-out remain open.
- [ ] Confirm the two environments by project reference before database operations. Development and fixture writes use Vetit Online Test `apfyfmokcynqiaxqvvxx`. Production `aaqnglzqcfdytythqzju` needs separate deployment approval.
- [ ] Reconcile the hosted Test ledger with the frozen seller, moderation, and catalogue-revision release dependencies. Verify backup/recovery, execute in dependency order, and test permissions with anonymous, buyer, seller, provider, reviewer, and unrelated users.
- [ ] Verify Test-only Auth provisioning, seller/provider roles, legal and moderated publication, and private Storage. Use authenticated seller upload and signed readback for fixture photos, and keep account credentials out of Git.
- [ ] Use an isolated Test release and confirm runtime logs, rollback steps, and signed-off acceptance before promoting anything.

## Shared marketplace and mobile

- The web Account dashboard groups customer, business and staff links and returns to Account after sign-in. Desktop and mobile-emulated Edge verified the navigation, guest sign-in and separate staff entry. The existing native Account remains in place. Live signed-in role acceptance and physical-device execution remain open.

- [x] Web and Expo consume one admin-governed hierarchy and shared published catalogue readers. The [launch taxonomy seed](../supabase/test-project/development/marketplace-launch-taxonomy.sql) adds coverage for pets, aquatics, birds, small animals, reptiles, equines, cattle, buffaloes, sheep, goats, poultry, and other livestock.
- [ ] Verify each combination of All, species, category, search, sort, price bounds, numbered pages and latest-arrivals navigation against published Test products. Include variants, base and variant prices, stock, hidden listings, and seller-uploaded photos.
- [x] English remains the default with a shared registry for India's scheduled languages and reviewed translation fallback. India/INR remains the starting market with per-market availability, compliance and pricing.
- [ ] Run Android and iPhone acceptance with gesture and button navigation, large text, image crops, hardware back, and screen-reader labels. Verify tabs, search, catalogue details, cart, account and appointments. Keep internal actions native and retain explicit handoffs for capabilities that still require the website.

## Business flows and launch evidence

- [ ] Seller and provider onboarding, verification, memberships, inventory and variants. Exercise draft, submission, reviewer decision, publication and safe edits through existing authorization, including denial for unrelated actors.
- [ ] Buyer cart, stock-aware checkout and orders. Validate server-side totals, reservation concurrency, expiry, idempotency, authorization, and buyer/seller fulfillment views. A browser or native preview cart is insufficient launch evidence.
- [ ] Payments and delivery. Confirm Razorpay Route eligibility and sandbox credentials, record signed webhook/retry/refund cases, and test shipment tracking, returns and split settlement. Production payment/delivery activation is separate.
- [ ] Location-based vet, grooming, daycare, boarding and livestock services. Validate location consent and availability, service details, appointment requests, confirmation, cancellation, rescheduling and waitlists with separate customer/provider sessions.
- The native Services tab now supports explicit foreground device-location search with 5–100 km radius selection, using the existing public service API instead of a browser handoff. Web and native reduce coordinates to three decimal places before an anonymous, uncached POST; native does not retain coordinates, auto-repeat a nearby query, request background access, or make location a condition of manual city/postcode search. Local contract and permission-configuration checks passed; populated Test results, permission dialogs and app lifecycle behavior on physical iOS/Android devices remain release gates. Location accuracy is approximate and results can be limited. India remains the only launch market.
- Development-only native Test gateway reconciliation: the exact public service POST and single-service appointment policy query are admitted, while saved cart, address book, seller operations, shipment transitions and the disabled AI assistant use only their implemented bearer-gated methods. Public service results use an anonymous Supabase client (no account cookies); the location POST rejects cross-site origins, URL parameters and non-JSON bodies. The gateway does not grant roles or enable writes, AI, payments or hosted migrations. Tests exercise the actual nearby controller and appointment policy client through the gateway and route handlers using synthetic transports; the previously deployed native Test API has not been updated.


- [ ] Community, safety and moderation. Preserve existing reports and protections, review seller verification and regulated goods, and verify only supported community features are exposed.
- [ ] Run Node and database regression suites plus the [mobile Maestro flows](../mobile/README.md#repeatable-mobile-tests). Record real product and service counts, signed photo readback, allowed/denied operations and actual device runs. Keep browser/HTTP, simulated clients, emulators and physical device evidence distinct.

## Current blocker for populated acceptance

- The local Test archive matches the export and restore digests for `apfyfmokcynqiaxqvvxx`. The 11 December restore receipt records a scoped restore with `fullRestoreVerified` set to false. The release remains gated on a compatible isolated PostgreSQL 17 runtime with Vault, matching roles and outbound integrations disabled.
- The [local recovery runbook](test-manual-backup.md#resume-the-vault-enabled-local-restore) now includes a read-only archive preflight. It confirmed archive entries for Vault, Auth users, Storage buckets and Storage objects. The available Windows PostgreSQL 17 installation lacks Vault, so the local runtime must be provided before validating those dependencies and permissions.
- The populated acceptance command now also runs on the isolated HTTPS native Test API. Both public read APIs returned HTTP 200 with zero product and service results. The live acceptance run failed at fixture presence for the product and the Pune veterinary service. Uploaded photo, appointment availability, and signed-in acceptance remain open.
- Schedule one iPhone and Android session after both populated API checks pass. Use the existing [Maestro flows](../mobile/README.md#repeatable-mobile-tests) for Account entry, catalogue photo and cart, and service availability. In that same session check OTP sign-in, relaunch restoration, sign-out, role restrictions and in-app Back navigation with the dedicated Test identities. Record physical-device results separately from component and HTTP results.
- Checkout price review now groups equivalent listing UUIDs before enforcing the quantity limit. The targeted checkout, catalogue, Account and appointment regression run passed 54 tests. The earlier Account and Shop commits are `de653f2` and `3bc6607` respectively. Physical phone, payment and delivery evidence is still pending.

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
- The category editor now lets a verified administrator rename a product category while preserving its existing link, hierarchy and listing references. It uses same-origin forms, an optimistic revision check and the existing database RLS. A read-only Test check confirmed the policy and zero Auth users. On the isolated restore, the policy denied a write based on editable user metadata and allowed one with trusted administrator metadata. The local transaction was rolled back. Hosted writes and existing-account sign-in still require an authorized Test identity. Category creation, reparenting, retirement and inactive-category inventory remain open.
- The owner approved a single hosted Test batch subject to release and access prerequisites. The dedicated Auth provisioner is Test-only, separates administrator and reviewer claims, and leaves existing accounts untouched. Staff OTP requests now use existing-account sign-in. The fixture runbook records role and listing setup. Hosted execution remains open.
- Both browser profiles reached the existing-staff sign-in page. The intercepted OTP submission timed out before observing a request on the LAN Test server. The OTP helper tests pass, but browser submission and code delivery remain open.
- The LAN browser failure was traced to a stale Vite-optimized Supabase module returning HTTP 504. Browser sign-in now submits to a same-origin OTP API using the existing server-side cookie client. The form keeps contact details and codes out of URLs, and staff requests still require an existing account. Live SMTP delivery and signed-in acceptance remain open.
- Desktop and mobile-emulated staff OTP browser tests both passed with the Test send response intercepted. Route regression verified cross-site rejection and the existing-account option. The broader browser journey timed out at the checkout price-review control in both profiles and remains open.
- The verified Management token identifies the exact Test project. The staged Auth value did not match a Supabase secret-key or service-role JWT format. A masked replacement prompt preserves the original encrypted configuration and the working Management token. Hosted provisioning still requires a verified Auth credential and an owner-controlled inbox.
- The checkout timeout was caused by the header session controller redirecting guests before the page could render its signed-out state. Checkout, orders and appointments now keep their own guest views. Verified session expiry still redirects, and their data APIs remain protected.
- All four desktop and mobile-emulated browser checks passed after the redirect fix. A direct signed-out quote request returned HTTP 401, 34 focused regression tests passed, and Astro reported zero errors or warnings. Live Auth and paid checkout remain unverified.
- Mobile service discovery now accepts an area or locality alongside city and postcode, using the same server filter as the web. The native component harness verifies the combined request on iOS and Android profiles without submitting each keystroke. Device execution and populated service acceptance remain open.
- Service-type changes now keep the last submitted location on mobile until the shopper explicitly applies new location details. The component harness covers this behavior on both platform profiles.
- The previous masked Auth key dialog left no replacement or result record. The existing Management token can verify project identity but received HTTP 403 for API-key metadata. The replacement helper now records only its stage and HTTP status in the private directory. Synthetic callback checks covered format rejection, API rejection, network failure and a successful save path. A hosted Auth key remains unverified.
- The Windows verifier now uses a non-browser User-Agent and the Supabase `apikey` header. A live Test request with a synthetic invalid key reached Auth Admin and returned HTTP 401 `UNAUTHORIZED_INVALID_API_KEY`. The visible verifier records the phase, HTTP status and sanitized gateway code locally. A valid-key result remains pending.
- The last manual attempt recorded `format-rejected` before HTTP and left no replacement. A synthetic Windows Forms click test confirmed the masked field preserves plain pasted text, including wrappers. The old validator rejected quotes, an initial BOM and variable assignments. The new verifier unwraps known formats, distinguishes invalid input categories without recording input text, and offers a direct clipboard action that bypasses the text field. The original saved value classified as an unexpected prefix. The discarded manual input cannot be classified retrospectively.
- Appointment sign-in links now preserve the selected service in the server-rendered return URL, including before the browser script initializes.
- The replacement Auth secret and unchanged Management token independently returned HTTP 200 against exact project `apfyfmokcynqiaxqvvxx`. The Auth list was empty. The scoped Management token returned HTTP 403 for Auth delivery configuration, so dedicated Test inboxes and SMTP verification remain prerequisites. The scoped archive restore is intact and Vault-enabled validation remains open.
- Native service cards now show up to four available appointment start times in India time without leaving the app. The component and appointment-client suites passed 30 targeted tests, including a capped result list and no browser handoff when checking times. Booking and device acceptance remain open.
- The owner approved five dedicated Test Gmail aliases. A masked Windows dialog can stage them outside source control. The provisioning launcher verifies private file ACLs, targets the exact Test project and gates the remaining roles on the administrator delivery pilot. The pilot is readied with existing-account-only OTP and a local Test callback. Live delivery remains open.
- The five encrypted aliases were staged and the dedicated administrator was created on hosted Test with trusted administrator metadata. Supabase accepted one existing-account-only OTP request for that alias. Inbox receipt and signed-in administrator access remain unverified. No reviewer, seller, provider or buyer identity was provisioned.
- The owner confirmed receipt of the administrator email. The iPhone link fell back to localhost and reported `otp_expired`. The app now has a POST-based email confirmation page for signup, staff links, invitations and recovery, and the pilot requires HTTPS. The [cross-device runbook](test-auth-cross-device.md) records the hosted changes needed before resending. The deployment status is available, but the public Test URL and dashboard settings remain unverified.
- The later Test Preview redeploy of `ad52140` passed the synthetic confirmation check. The owner verified both administrator email-link redemption in Edge and code sign-in in a separate InPrivate session. Both reached protected Marketplace access with 52 published categories. Reviewer, buyer and seller Test identities are provisioned for live role-isolation checks. Native acceptance needs a device-reachable HTTPS Test API and separate signed-in iOS and Android runs. The prior iPhone download remains a mobile release blocker.
- Five catalogue drafts covering Dogs, Cats, Fish, Livestock and Other Pets are specified in the [Test Auth runbook](test-auth-cross-device.md#catalogue-fixtures-for-device-acceptance). They still need seller upload and submission, reviewer screening, publication and buyer readback. Targeted catalogue, image, checkout, appointment and role regression tests passed. The Vercel team inventory and separate HTTPS service remain unverified.
- The API-only Test mode limits device traffic to an explicit route and method allowlist. Private handlers require a bearer and retain existing Supabase verification and permissions. In the locally executed deployment artifact, the live Test catalogue returned 24 animal entries, 52 categories and no published products. The live service query returned no published services, and session requests with a missing or synthetic invalid bearer returned 401. The mobile build supports a separate protected website origin and removes duplicate web sign-in and order actions when the native session owner is active. A dedicated HTTPS deployment and physical-device Auth acceptance remain open. See the [Test Auth runbook](test-auth-cross-device.md).
- Web Auth now supports code resend and HTTPS-only password sign-in and recovery requests. The native Account deep link carries no credentials and browser account handoffs require HTTPS. Local tests covered recovery non-enumeration, safe redirects, token-free account navigation and HTTP fallback denial. Live Auth, the secure native session owner in the device build, and physical-device runs remain open.
- The OTP endpoint now bounds request size, keeps provider diagnostics private and reports a retryable outage when the Auth provider fails. Checkout price review reuses the bounded reader with its existing limit.
- Service discovery now explains when browser device location requires a secure origin and keeps city and postcode search available. The buyer catalogue, service search and native customer/provider appointment suites passed 37 local regression tests. Physical device and real signed-in Test journeys remain open.
- The isolated regression suite passed 541 tests with zero failures and six skips. The expanded desktop and mobile-emulated browser journeys both passed, and mobile TypeScript passed. Provisioned customer and seller journeys and iPhone and Android device execution remain open.

## Payment verification development (21 December 2026)

- Shared server-only Test payment/refund webhook normalization, read-only
  provider lookup and candidate reconciliation are implemented; offline mocked
  regression covers signature tampering, duplicate delivery, incorrect amount,
  late/expired reservation, repeated capture/refund and lookup failure.
  [Payment verification development](razorpay-payment-verification-development.md)
  records the exact limits. Hosted durable inbox/ledger acceptance, actual Test merchant credentials,
  sandbox payment and transfer evidence, stock/order transactions and physical
  web/iOS/Android acceptance remain open. No live route or payment was enabled.

- Durable payment-event inbox candidate and leased assessment runner are now
  implemented in the offline development branch. File-backed local transaction
  rehearsal passed 26 targeted tests with SQLite dialect adaptation; the
  PostgreSQL-only race/privilege rehearsal, sandbox merchant setup and atomic
  settlement/order ledger remain open. No hosted database or production changes.

- 22 December: Disposable Test checkout binding and capture evidence now protect
  final payable amount, buyer/hold, checkout revision and unique provider
  identifiers. The existing quote-only customer UI remains disabled for payment.
  34 payment tests passed in the local rehearsal. Real PostgreSQL concurrency,
  authoritative checkout reader, final delivery/tax quote, actual Test provider
  order creation, paid-order/stock transaction, refund handling and device
  acceptance remain open. No live payments or deployment.

- 22 December: server-only payable calculation projects a trusted stock hold
  and exact selected address revision, requires reviewed per-seller delivery
  and per-line tax treatment, and binds the charge and checkout snapshots
  with keyed digests. 42 local payment/checkout tests passed, including the
  calculated-total-to-capture-evidence transaction rehearsal. Actual charge
  policy/engine, locked database reader, atomic stock/order completion,
  sandbox integration and device validation remain open. No customer checkout
  or live payment is enabled.

- 22 December: disposable paid Test order transaction writes exact totals,
  address, stock decrements, order items, payment record, pending seller
  fulfilments and a unique capture-to-order receipt atomically. 48 targeted
  local tests passed with a file-backed SQLite commerce fixture and synthetic
  provider/readers. Combined PostgreSQL setup, actual locked readers,
  provider Test lifecycle, refund/cancellation/recovery and device acceptance
  remain open; no production database or customer checkout changes.

- 22 December: private Test refund ledger now reserves approved amounts,
  matches existing provider refund IDs, records partial/full evidence and
  blocks automatic order confirmation for reserved payment recovery. 55 local
  targeted tests passed. Refund initiation, controlled cancellation and
  stock-return workflow, late/unmatched event recovery, actual PostgreSQL and
  provider Test acceptance remain outstanding. Production unchanged.

- Controlled unshipped Test cancellation now stops pending fulfilments
  atomically before full cancellation refund reservation and restores only
  original on-hand stock after verified full refund evidence. 61 targeted
  local tests passed. Packed/shipped/returned items require manual review;
  physical return inspection, staff authorization, combined PostgreSQL and
  provider/device acceptance remain open. No production changes.

- Delivered item return rehearsal checks actual delivered allocations, approved
  cumulative quantity/refund budget and separate inspection receipt before
  recording a verified refund. Only a reverified explicit restocking policy
  permits original stock restoration. 67 targeted local tests passed.
  Actual shipment allocation, return authorization/inspection policy,
  PostgreSQL integration and provider/device acceptance remain open.

- Paid Test orders now create exact per-seller fulfilment item allocations
  atomically. The existing return test reads those allocations; failure rolls
  back all commerce records. 68 local tests pass. The guarded combined
  PostgreSQL rehearsal now joins authoritative reservation, reviewed checkout,
  capture, order, cancellation/refund and delivered return using locked SQL
  readers. Its fixture checks passed, but real PostgreSQL/pg are unavailable
  in this environment; database, privileges, provider and device acceptance
  remain unverified. No hosted changes.

- 23 December: shared anonymous provider profile reader now serves the web
  provider page and the native Services profile view. Scope is verified,
  published India services, current INR pricing, public active provider
  locations and effective weekly hours. Native appointment entry stays
  in-app and remains subject to the existing signed-in booking workflow.
  Real device and hosted Test acceptance remain separate release gates.

- 23 December: web manual and nearby search and the shared iOS/Android Services
  screen now expose booking and slot controls only for an explicit appointment
  requirement on a valid public service ID. Older API responses lacking the
  field display unconfirmed appointment options rather than guessing. Native
  booking is preferred without a duplicate browser action; the browser
  fallback is only shown when native integration is absent. The provider
  profile remains available independently. The existing verified booking
  policy and signed-in review still govern requests. The physical Maestro
  Services flow now expects native booking entry with Test native Auth
  configured. 57 focused local tests passed, including mocked database
  projection, actual web markup/browser-script logic and shared native
  card interaction tests. Full builds, hosted Test and actual device
  acceptance are not established by these isolated checks. No hosted
  database or production changes.

- 23 December: service discovery now follows all active descendants in the
  server-owned service taxonomy; web/native filter labels include the parent
  path. Nearby searches replace typed location filters consistently on both
  clients. Location-filtered queries use active public locations in the selected
  market and a conservative geographic bounding window before the bounded
  catalogue read; the exact Haversine and text checks still determine matches.
  Literal Latin-script city/area searches can narrow the database query, while
  other text keeps exact application matching. Current-price and listing
  ordering are deterministic; large provider-verification reads are batched.
  Results explicitly disclose a limited search window rather than treating
  an incomplete empty result as proof that no providers exist. Coordinate
  responses must include valid within-radius distances.
  64 focused local tests passed (7 more than the prior appointment-discovery
  checkpoint), and isolated strict TypeScript checking against the current
  generated database schema passed. An intercepted synthetic request using the
  installed Supabase client also verified the embedded join, filters and
  price ordering; no deployed database was contacted. Full hosted search,
  real-device and end-to-end acceptance remain separate launch gates.

- 23 December: the shared iOS/Android seller account can now read its own
  onboarding status, enter business details, review and explicitly submit an
  India business profile in-app. The private API verifies Auth and checks the
  expected account before accessing seller records; it calls only the existing
  duplicate-safe v2 onboarding transaction and confirms the actor's ownership
  before displaying the receipt. Restricted, inactive or ambiguous ownership
  requires review rather than creating a replacement. An uncertain submission
  is resolved by a read-only refresh, never automatic resubmission. Successful
  creation refreshes the seller catalogue and operations panels; web onboarding
  and administrator verification remain unchanged. The new component uses the
  existing English/Hindi language preference and leaves other locale expansion
  to future translation work. 85 focused local regression tests passed,
  including synthetic API, actor-switch/timeout tests, and actual shared
  native-component interaction tests for both platform modes. Isolated strict
  TypeScript checking of the new component passed. The existing v2 transaction
  must be available in hosted Test for acceptance; this checkpoint does not
  apply SQL or verify real KYC, hosted Auth, complete device builds or physical
  phone flows. No hosted database or production changes.

- 23 December: the shared native Seller workspace now opens business
  verification for the exact active, single-owner India business returned by
  authenticated onboarding, without a preconfigured fixture subject or browser
  handoff. A rejected but still active sole-owner profile can read correction
  requirements and resubmit through the existing audited moderation workflow;
  it cannot create a replacement business. A verified profile can read its
  review history without submitting another application. Ambiguous, suspended,
  inactive or archived ownership has no native review target. Seller controls
  never offer staff decisions. The web administration homepage and case queue
  provide a seller-only filter through the existing reviewer-authorized queue.
  Verified bearer transports bind the expected Auth account, omit cookies
  and deny redirects; closing a review cancels pending access and an uncertain
  open request requires a fresh status read before resubmission.
  128 focused local regression tests passed (120 combined plus eight secure
  native Auth tests), including the actual shared TSX screen in both platform
  modes, native Test gateway, API and synthetic moderation RPC/queue. Isolated
  strict TypeScript checking of the changed onboarding/review components and
  client passed. The existing hosted Test moderation candidate, real KYC
  document handling and trusted screening evidence, role acceptance, complete
  builds and physical-device journeys remain launch gates. No hosted SQL,
  payment or production changes.

### Private service provider setup checkpoint

- Eligible sole owners can create their initial India service provider profile
  and first business location from the seller website and shared iOS/Android
  account workspace. Both remain private, with pending credentials and draft
  publication status. The form supports the existing provider types, India PIN
  validation and optional manually entered business coordinates (no device
  location or private identity documents required).
- The versioned Test-only SQL proposal creates both records atomically, binds
  authorization to the authenticated owner and moderation lock, rejects
  ambiguous/ineligible ownership and existing conflicting records, and makes an
  exact repeated request idempotent. The API verifies the complete private
  readback; web and native review before saving and refresh after uncertainty.
- 100 focused local regression tests passed, including actual web client script,
  shared iOS/Android component, authenticated API, provider discovery, seller
  workflow, and native gateway. Isolated strict TypeScript checking passed for
  the new native screen. A fresh loopback-only PostgreSQL CI rehearsal covers
  atomicity, concurrency, RLS, owner restrictions and moderation conflicts.
- Service offering creation, pricing/availability management, real credential
  evidence and reviewer-authorized publication remain separate launch gates.
  Hosted Test migration/runtime acceptance and real physical-device acceptance
  are still required. No hosted SQL or production changes.

### Private provider service listings and pricing checkpoint

- Eligible sole owners with an active India provider location can create a
  private appointment-service draft in the web seller workspace and shared
  iOS/Android provider screen. Live taxonomy, category-linked species, exact
  INR paise (including fractional rupees), duration, location and delivery
  mode are validated both at the API and in the database transaction. No
  devices or personal identity documents are needed.
- The forward-only Test proposal reuses the durable service-save transaction,
  explicitly marks appointment-required, retains pending market compliance,
  and verifies the resulting draft, offering, price and taxonomy together.
  One case-insensitive service name per business, a stable non-Latin-safe
  slug and a business lock make exact retries idempotent; conflicting details
  never overwrite existing work. The initial private workspace is bounded at
  100 active listings; editing and larger catalogues need later management.
- Authenticated web and native routes remain account-bound and no-store;
  review is required before any write, and uncertainty only allows a fresh
  read before another explicit request. The device gateway admits only
  GET/POST for the versioned private route.
- 126 focused local tests passed across service creation/discovery/booking,
  provider setup, seller review, native navigation and API boundaries.
  Strict TypeScript checking of the new native screen passed. The isolated
  PostgreSQL CI fixture additionally exercises the real service transaction,
  concurrent creation, INR price, appointment flag, RLS and tamper resistance.
- Service draft editing, image handling, reviewer-authorized submission and
  provider credential/publication, availability management, hosted Test and
  full physical-device acceptance remain launch gates. No hosted SQL or
  production changes.

### Revision-protected service draft editing

- Providers can reopen an eligible owned private service draft, prefill its
  exact service details, change price, duration, taxonomy, location, delivery
  mode and description, review and save through web and shared iOS/Android.
  A case-insensitive per-business name remains unique and the listing identity
  is preserved. The new read/edit RPCs expose a narrow revision-bound snapshot.
- The edit proposal serializes against moderation and concurrent owners/devices,
  denies stale revisions and foreign locations, preserves the existing price
  history, and returns a no-write receipt for an unchanged draft. Only
  unscheduled, unreviewed private drafts with a single valid active INR price
  are editable; submitted, published, rejected, booked or scheduled legacy
  records require a separate management path. The direct legacy service-save
  execute grant is removed after the versioned wrappers are installed, so
  clients cannot bypass the revision guard. Historical durable/automatic
  moderation acceptance fixtures that invoke the legacy RPC must run before
  this forward-only Test proposal; future fixture creation uses the new
  versioned operations. No production or hosted migration is applied here.
- 130 focused local regression tests passed, including actual iOS/Android
  shared component, web review/edit script, expected-account gateway and
  the existing booking and seller flows. Strict TypeScript checking of the
  changed shared mobile screen passed. The isolated PostgreSQL CI fixture
  checks concurrent edits, unchanged receipt, preserved price history,
  RLS/owner access, legacy RPC denial and scheduled-draft protection.
- Next development: service photos and review submission, credential and
  publication approval, recurring opening rules/appointment slot generation.
  Hosted Test fixture activation, full builds and real device verification
  still gate the India launch candidate.

### Private service photo management checkpoint

- Web providers can explicitly review and upload JPEG, PNG, WebP or AVIF
  photographs to the existing private listing-images bucket. Five reserved
  slots per service, 3 MiB per upload, bounded stream and file-signature
  identification, owner and expected-account checks, canonical immutable
  object keys, revision guard, no overwrite, no automatic retry. The
  server confirms actual storage-object presence before reporting success.
  A lost or failed upload is recovered by refreshing and explicitly
  selecting the existing pending slot; no new slot is consumed on retry.
- The shared iOS/Android provider workspace shows uploaded and pending
  counts and opens an explicit protected HTTPS web photo manager. The
  handoff does not pass credentials and is blocked for unsaved service
  details. Native selection/upload needs a separately tested native media
  picker; do not claim it is implemented. The browser can require sign-in.
- Apply the forward-only Test photo proposal after the service-edit
  proposal and historical fixtures using the old reservation RPC. The
  new wrapper removes its direct execute grant. The database rehearsal
  identified the older product-only restrictive Storage insert boundary: the
  proposal retains its product predicate and adds the sole-owner, visible,
  canonical private service reservation branch only. Existing update/delete
  denial, bucket restrictions and moderation evidence remain authoritative. File
  signatures are type identification, not full decoding, sanitization
  or trusted image screening. Successful upload does not publish a service.
- 140 focused regression tests passed; the final guarded mobile handoff
  and photo tests passed again, as did strict TypeScript checking of the
  shared provider screen. The disposable PostgreSQL fixture checks
  actual owner scope, legacy grant removal, storage-row RLS, stale
  revision, exact retry, no overwrite and five slots. Hosted Test storage
  uploads, protected browser and physical iPhone/Android verification
  still require acceptance evidence. No hosted migration or production
  deployment is part of this checkpoint.
- Next: service review submission and provider credentials/publication,
  recurring availability and appointment slot generation, followed by
  populated end-to-end acceptance across the three platforms.

### Private service submission and correction review checkpoint

- Service listings on web, iOS and Android now display readiness blockers,
  current moderation state, reasons and returned corrections. Submission and
  correction reopening in the shared mobile provider screen are in-app, with
  an explicit confirmation, expected-account header, database revision and
  verified fresh readback. Lost acknowledgements lock writes until refresh.
- The forward-only Test review proposal follows the photo proposal. Submit
  requires verified business, configured permitted India service policy,
  eligible private details, at least one uploaded photo and no pending or
  hidden reservations. The submission opens the existing audited moderation
  case, locks the listing and does not publish it. Generic service opening
  is denied at both API and database boundaries; seller/product entry points
  remain unchanged. Scheduled/booked legacy content is outside this first
  version, matching the private editor.
- Only a current reviewer-requested correction (not a terminal rejection)
  can return to an unscheduled private draft. The scoped transaction appends
  an actor-bound audit event, clears review metadata, restores pending market
  compliance and closes the old case while preserving history. Reopening
  requires a fresh revision; the old case cannot approve the corrected draft.
  The listing guard requires the private audit event, not just a custom GUC.
- Existing web and native administrator review controls reuse database
  screening, decision and publication gates. Trusted service-role evidence,
  independent reviewer identity and applicable credential checks remain
  mandatory; no client-generated evidence or automatic publication is enabled.
- Focused local regression passed 159 tests, plus the final generic-route
  denial test and strict TypeScript checks. The disposable PostgreSQL
  acceptance exercises real submission, corrections, resubmission, synthetic
  trusted evidence and reviewer approval. Synthetic evidence is not live
  credential, compliance or media screening. The proposal remains Test-only;
  hosted Test storage/auth/worker acceptance, provider profile and location
  publication, appointment availability, native image selection and
  physical-device acceptance remain launch gates.

### Customer appointment calendar and verified web booking

- The public appointment-slot API retains the existing 14-day discovery
  summary and adds an India-local date view for today through the next 30
  calendar days. Fifty-slot pages use a deterministic timestamp/UUID
  keyset, retaining timestamp microseconds across pages. An exact service
  and slot ID read projects only a currently available public slot under the
  same anonymous RLS and no-store rules. Existing booked, held, closed and
  suspended-provider slots remain ineligible.
- Website and shared iOS/Android appointment booking now let customers
  choose a date, page forward/back, review a selected time and verify that
  exact slot before writing. The website binds the confirmed account,
  price and policy and verifies the resulting customer-owned record,
  including read-only recovery from a lost response; no automatic write
  retry is introduced. The native flow retains its existing account and
  readback guards. The default summary remains available for convenience.
- The new calendar is for initial booking. Existing rescheduling and
  waiting-list commands retain their earlier behavior and authorization.
  No payment, production deployment, hosted Test mutation or new database
  migration is part of this checkpoint. Populated Test release, full
  physical device journeys and payment/delivery acceptance remain open.


### Customer replacement appointment calendar

- Website and shared iOS/Android appointment management now reuse the India
  date and paged slot availability for rescheduling. The current appointment
  is excluded without changing the server cursor; the exact replacement is
  rechecked before dispatch, including the database timestamp precision.
- The verified customer's booking and revision, saved policy, agreed price,
  original time and replacement interval are checked. The existing server
  transaction retains the saved terms and handles allocation atomically.
  A lost acknowledgement is reconciled against fresh records, never
  automatically resent. The web review closes other appointment mutations
  while its replacement form is active.
- Offline interaction tests cover later-page options, stale or foreign slots,
  changed revisions, and preserved pricing and terms. Disposable PostgreSQL
  acceptance exercises a native reschedule followed by a website reschedule
  and native cancellation. Hosted Test and physical-device acceptance still
  remain release gates. No migration, production or payment change is part
  of this checkpoint.

### 24 December continuation verification

- The recovered replacement calendar checkpoint adds date navigation and exact
  replacement verification for the website and shared native customer screen.
  Initial booking now also uses the same microsecond-aware instant comparison
  on all three platforms, so a sub-millisecond discrepancy cannot be mistaken
  for the reviewed time; equivalent timezone offsets remain accepted.
- The resumed focused run passed 64 checks, including simulated iOS/Android
  flows and changed-slot/readback regression cases. Strict TypeScript checking
  of the recovered native customer screen passed. The disposable PostgreSQL
  smoke suite was skipped in this particular run because a dedicated local
  database was not configured. No hosted migration, live deployment, payment
  activation or physical-device acceptance was performed.

### Website waiting-list review and verified enrollment

- The website now shares the native India-local waiting-list date contract:
  tomorrow or later, a maximum of 31 inclusive calendar days, and an explicit
  review step before any request. Enrollment does not book a service or collect
  payment; the customer must review the actual offer separately.
- Website enrollment is bound to the reviewed service and current authenticated
  account, rechecks current price/terms and future dates, and reads the owner's
  waiting-list records before dispatch. An existing active entry prevents a
  duplicate. Success requires one new active India entry matching the exact
  requested window; an uncertain response is reconciled by read only and is
  locked until refresh. Other appointment mutations are blocked during review.
- Native retains its existing booking UI and now reuses the shared date helper.
  The repeatable customer appointment suite (`npm run test:customer-appointments`)
  passed 63 focused checks, including six new waiting-list tests. Strict
  TypeScript checks passed for the website appointment script and native service
  booking screen. These are offline contract/component results, not hosted Test
  or physical-device acceptance; no database migration or deployment was made.

### Reviewed waiting-list offer acceptance and decline

- Website customers now review the exact offered time in India time, expiry,
  price and saved terms before confirming acceptance or decline. The request
  is bound to the authenticated account and its exact linked waiting-list
  entry; changed, expired, incomplete or foreign records prevent dispatch.
  A decline closes the entry without booking; acceptance is reported only
  when the linked active booking matches the offered service, original
  policy, price, currency and microsecond-precision interval.
- The website and native appointment controller share the customer record
  projection and offer outcome verifier. Native screens retain the in-app
  review, now showing the expiry and consequence again before confirmation.
  Uncertain acknowledgements are reconciled read-only, never retried
  automatically; the website locks further appointment writes until refresh.
- The customer-appointment suite passed 70 offline checks (seven new tests,
  including simulated iOS/Android offer acceptance). Strict TypeScript
  passed for the browser appointment script and both native customer screens.
  Hosted Test and physical-device acceptance remain pending. No migration,
  deployment, payment activation or production change is part of this work.

### Customer cancellation and waiting-list departure review

- Website customers now review cancellation under the saved policy, or
  explicitly review leaving a waiting-list entry and releasing a held offer.
  The shared review panel prevents concurrent appointment mutations and binds
  each request to the verified account and reviewed record. Customer writes
  no longer use the generic provider mutation path.
- Cancellation succeeds only when the exact booking is cancelled, its
  revision advances by one, original time/price/terms remain intact, and
  its slot reference is released. Departure succeeds only when the exact
  entry is left with no live or accepted linked offer; a reviewed held
  offer must be declined or expired without a booking. Native uses the
  same checks and explains the consequences before confirmation.
- Saved-policy previews now accept valid PostgreSQL microsecond timestamps
  consistently with the slot and readback contracts. Refunds and payment
  voids still require separate review; no payment action is executed.
- Automated local customer appointment suite: 78 passed, including eight
  new tests covering both exit actions and simulated iOS/Android departure.
  An additional 36 provider/appointment regression checks passed. Strict
  TypeScript checks passed for the website script and native customer
  screens. No hosted migration, deployment or physical-device acceptance
  was performed in this checkpoint.

### Provider booking decisions — web and shared native screen
- Provider confirmation, completion and cancellation now require explicit
  review of the booking, its agreed price/time and current revision, followed
  by a fresh account- and business-scoped read before dispatch. Native
  additionally sends the expected actor header with the verified bearer.
- Both surfaces verify exactly one revision advance and unchanged booking
  identifiers, time, agreed price and saved policy. Provider cancellation
  must release the slot reference and have a matching provider-mode event
  for the reviewed actor/business/time/slot; a concurrent customer exit
  cannot be reported as a successful provider cancellation. Unknown
  outcomes require checking current records; no automatic write replay.
- Added `npm run test:provider-appointments`: 45 local checks passed
  (including nine newly added tests), plus 78 customer appointment
  regression checks passed. Strict TypeScript checking of the extracted
  appointment page script and native appointments screen passed. This is
  targeted local test evidence, not a cumulative full-suite count or a
  physical-device/hosted acceptance run.
- Payment charge/refund execution, hosted Test acceptance, physical iOS
  and Android acceptance and production deployment remain outside this
  checkpoint. No hosted writes or migration performed.

### Seller packing lists — web and shared native workspace
- Sellers with existing operations-role access now see each recent shipment's
  allocated order-line title, SKU/variant and parcel quantity, rather than
  the full order quantity or a mutable current catalogue title. The shared
  authenticated reader uses only the visible fulfilment IDs and their actual
  `fulfilment_items` relationship to immutable order items. It rejects wrong
  business/order links, missing joined rows, duplicate assignments, invalid
  quantities and incomplete capped reads (500 allocations across the recent
  view). No addresses, customer profiles or payment information are added.
- Web and native show unallocated/unavailable lists explicitly, withholding
  the forward status control until the list is verified. The reviewed parcel,
  scope, status and tracking are rechecked before the existing Test-only RPC
  request; the exact allocation and status/tracking must also be verified
  afterward. A lost or conflicting result requires manual refresh, not replay.
  The existing RPC remains authoritative for role, state and shipping-quantity
  concurrency checks; these pre/post reads are not a new atomic server-side
  allocation version guard.
- `npm run test:seller-fulfilment` passed 35 local checks (nine new tests),
  including actual browser form handlers and shared native-screen interaction.
  Six additional native buyer-order regression checks passed. Strict TypeScript
  passed for the affected native screens and extracted website form script.
  Full Astro build, hosted RLS/fixture acceptance, carrier integration and
  physical-device journeys are still pending. No migration, hosted writes,
  production changes, or fulfilment feature-flag activation were made.

### Buyer parcel contents and tracking — web and shared native order details
- Buyers can now see the saved contents and exact allocated quantities of
  each individual parcel alongside its recorded status, carrier and tracking
  reference, without repeating the total order quantity or claiming live
  courier confirmation. Cancelled parcel allocations remain historical;
  they do not count toward active allocation quantities. The web order
  detail also offers explicit refresh, using the existing verified-account
  workspace. English/Hindi copy follows the existing locale fallback.
- The GET handler checks the returned customer's identity and every child
  order ID against the verified parent before reading allocation rows.
  The existing RLS-bound reader selects only visible fulfilment IDs and
  allocation identifiers/quantities. The shared client independently
  rejects foreign order lines, mismatched seller links, duplicate assignments,
  and excessive visible non-cancelled allocations. Incomplete/capped
  allocation reads (500 per detail) or older API responses show contents
  unavailable, retaining independently verified order totals and tracking.
  No customer profile ID, address, or seller inventory is added to the
  buyer response. These are independent reads, not a transactional snapshot.
- `npm run test:buyer-orders` passed 37 local checks (seven new tests),
  including actual web render/refresh, shared native detail interaction,
  split parcels, wrong ownership, inconsistent allocations and legacy API
  behavior. All 35 seller-fulfilment regression checks passed, and strict
  TypeScript checking of the web order script and native screen passed.
  Hosted RLS and populated Test fixtures, physical-device acceptance,
  carrier/payment integrations, and the full Astro build remain pending.
  No hosted write, migration, feature-flag activation, or deployment.

### Seller stock review checkpoint
- Web and native seller workspaces can review an absolute existing stock count
  with reserved/unreserved quantities and explicit confirmation. The account,
  business, variant, location, stock ID, quantity and exact timestamp are
  checked before dispatch and the updated receipt against a fresh readback.
  Unknown outcomes require refresh; no automatic repeat.
- The new Test-only RPC candidate locks the relevant business/product,
  membership and stock row, compares the reviewed count and timestamp, keeps
  reservations unchanged, and records the movement atomically. The feature
  capability defaults off; the earlier unreviewed HTTP mutation is refused.
  Existing database RPC permissions and initial stock creation require separate
  rollout review. No hosted SQL, flag change or deployment took place.
- 30 focused local tests passed (11 new cases), covering API security, stale
  reads, reserves, receipts, native and actual browser review handlers, and
  static SQL assertions; 35 seller fulfilment regression checks passed.
  Focused strict TypeScript checks passed. Full Astro build, database execution
  in an isolated restore, authenticated Test acceptance, real-device acceptance,
  and live payment/carrier integration remain outstanding.

### First default-location seller stock
- Added initial stock setup in the same web and native seller operations
  workspace: active authorized variants missing default stock, positive-count
  confirmation, exact authenticated readback and no automatic retry. A bounded
  list of 25 candidates refreshes after creation. The unapplied SQL candidate
  inserts only a new default-location row and audit movement; the existing
  unique constraint prevents concurrent creation from overwriting stock.
- Separate capability defaults off via `VETIT_TEST_INITIAL_STOCK_ACTIONS`.
  Eleven new focused local checks passed; 30 stock and 35 fulfilment
  regression checks passed. Focused strict TypeScript passed. SQL execution
  and transactional rollback/concurrency acceptance, full Astro build, hosted
  Test role acceptance, physical iOS/Android acceptance and legacy grant
  transition remain pending. No hosted write, migration or deployment.

### Checkout stock review (advisory, read-only)
- The shared checkout quote now optionally projects whether each selected
  variant's requested quantity appears available, insufficient or unverified.
  Web and iOS/Android checkout review display this alongside current prices;
  changing the cart clears the status. Missing/default-less inventory, base
  product selections without a variant, invalid or incomplete responses, and
  disabled capability never claim that stock is available. Prices and delivery
  remain independent; stock is not held, final total is not calculated, and
  payment/order creation remain unavailable.
- The unapplied `buyer-stock-review.proposal.sql` candidate uses the authenticated
  caller and bounded selection pairs, mirroring authoritative public listing,
  verified business, active category, India compliance, variant and active
  INR price eligibility. Checks compare the default stock row's on-hand less
  reservations against the requested quantity. Only advisory status and
  selection/quantity are returned (no exact stock count, inventory ID, customer
  or seller private data). Nonmatching or incomplete results fail closed.
  Feature flag `VETIT_TEST_CHECKOUT_STOCK_REVIEW` defaults off and requires the
  exact Test database origin. No hosted SQL, flag activation, or deployment.
- Eight focused new checks and 12 existing checkout regressions passed, including
  actual web/native renderers and the simulated authenticated route. Focused strict
  TypeScript checks passed for the extracted checkout script, native checkout
  screen and proposed RPC types. SQL checks are static. Full Astro build,
  isolated PostgreSQL execution/permission checks,
  authenticated populated Test checkout, physical iOS/Android acceptance,
  actual stock reservations and payment/delivery acceptance remain outstanding.

### Unpaid checkout hold API bridge (pre-payment Test only)
- Added shared web/native account-bound request and receipt contracts for
  reviewed reserve, current/attempt-specific recovery status, and explicitly
  confirmed release. The private uncached POST route requires expected verified
  Auth identity, same-origin or verified bearer, bounded JSON, no query scope,
  and the exact Test origin with `VETIT_TEST_CHECKOUT_HOLD` true (default false).
  Reviewed line identities, quantities, positive unit prices and subtotal are
  checked; server-owned SQL resolves inventory and current price. Responses
  expose only the caller's attempt, accepted selections, price and status.
  No automatic mutation replay. The customer-facing checkout UI is not yet
  connected to the hold bridge; existing price review/payment-disabled UI stays.
- Unapplied `checkout-hold-bridge.proposal.sql` wraps the existing private
  authoritative reservation/release engine instead of adding another inventory
  store. A private gate defaults closed; reserve needs successful expiry-drain
  evidence no older than 90 seconds, with backlog drained. A buyer advisory
  lock permits one unclosed hold and same-attempt recovery; SQL rechecks exact
  prices and existing atomic stock transaction. Release locks only that buyer's
  attempt. Unpaid create/release/drain refuse to coexist with the payment binding
  table until a payment-aware lifecycle is reviewed. The trusted bounded drain
  function does not install a scheduler; runner cadence, operational alerts,
  concurrency, private privileges and payment-aware integration remain gates.
- `npm run test:checkout-hold-bridge`: 16 local checks passed (nine new, seven
  existing gateway regressions); focused strict TypeScript contract check
  passed. Handler and transport tests use simulated responses and static SQL
  assertions. `docs/offline/checkout-hold-bridge.test.sql` is a guarded local
  disposable database fixture for gate, actor isolation, changed price,
  duplicate attempt, release/expiry and payment coexistence denial. It has not
  been executed because PostgreSQL is unavailable here. No hosted mutation,
  active scheduler, migration, flag activation, payment, or deployment.

### Customer stock hold review and recovery — web and shared native checkout
- Connected the separately gated unpaid hold bridge to checkout. The website
  renders the section only under the exact Test capability; native discovers
  status for the verified account and hides disabled/signed-out controls.
  Current holds and releases remain accessible with an empty cart. A price
  quote now includes its verified review owner only when the hold capability is
  enabled; the expected-account header and shared client verify it.
- Customers explicitly review the selected variants, counts and accepted
  subtotal before confirming a hold. The controller rechecks identity, current
  owned hold and fresh server-priced/stock-reviewed selections before dispatch;
  exact receipt and a fresh attempt-specific readback are required. Release
  also requires review and exact preflight/receipt verification. A changed
  cart, identity, source or background invalidates unconfirmed review.
  Failed/unknown mutations require manual status recovery; no automatic replay.
  Recovery shows the last checked state, expiry, accepted option identifiers,
  quantities and prices independently of the current cart. Recovered titles
  are not inferred from potentially different current products. Price review
  and a temporary hold do not create an order, calculate charges or take payment.
- `npm run test:checkout-hold-workspace` passed 39 local checks (11 new and
  28 existing regressions), including actual web event/form handlers, shared
  native component interaction, preflight price/stock/account changes, recovery,
  release and disabled feature responses. Focused strict TypeScript passed
  for extracted browser scripts and affected native screens/contracts, and
  the affected app/API TS sources transpiled. Tests use simulated database
  responses. Full Astro/native builds, isolated database execution/concurrency,
  trusted expiry scheduling, hosted Test acceptance, device journeys and
  payment-aware hold integration remain pending. The previously documented
  private database creation gate and environment flags remain closed. No hosted
  writes, activation, migration or deployment.

### Bounded unpaid hold expiry rehearsal and first device acceptance
- Added a private, explicit local-disposable PostgreSQL expiry worker and
  operator launcher. It checks the exact scratch database and a loopback
  or local socket server before mutations, refuses payment-binding
  coexistence, drains at most four batches of 25, validates the gate
  heartbeat in the same transaction and returns only committed aggregate
  counts. Ambiguous commits require attention, not immediate replay.
  The optional 30-second supervisor never overlaps its cycles, stops
  on an uncertain/attention result in the launcher, and does not auto-start.
  It does not activate the hold-creation gate or install a hosted scheduler.
- `scripts/run-checkout-hold-expiry-rehearsal.mjs` is opt-in only
  (`VETIT_HOLD_EXPIRY_REHEARSAL=1`, explicit disposable loopback port and
  local user, `--once` or `--loop`). Use only after preparing the guarded
  disposable SQL fixture and local pg driver; no hosted URL is accepted.
  A bounded backlog remains non-ready until the private SQL gate confirms
  a fresh successful drain. Real PostgreSQL execution, role and concurrent
  integration, and payment-aware expiry remain launch prerequisites.
- Added native stable selection IDs and the fixture-free
  `mobile/.maestro/species-tabs-smoke.yml` for Dogs, Cats, Aquarium fish,
  Cattle, Rabbits, All and the main native tabs. Prepared the
  [first physical-device acceptance checklist](physical-device-acceptance-2026-12-25.md)
  for the iPhone and Android, conditional on verified Test runtime and
  current Expo bundle. Populated catalogue and services, actual Auth,
  device rendering and physical interaction remain unverified.
- `npm run test:checkout-hold-expiry` passed 23 focused local checks
  (13 worker/launcher, two device-contract and eight existing hold-bridge
  regressions). Mock database responses are not live database evidence.
  No real PostgreSQL, Maestro, phone, hosted Test mutation, deployment,
  scheduler activation, hold gate activation, or production change.

### Isolated Test runtime revision check for web/iOS/Android
- Added revision-aware Test-only middleware metadata (`GET /api/test-readiness`)
  and a matching response header on the dedicated native Test API. The
  handler fails closed for non-Test mode, an absent/non-Test public
  configuration, forbidden key format, missing revision or conflicting
  provider/baked revisions. It exposes only the configured state and full
  source revision, never the key or private data. This metadata is a
  configuration signal, not cryptographic proof of the source or key.
- `pnpm check:test-runtime` is an explicit one-shot read-only check from a
  clean committed checkout. It targets only the existing
  `https://vetit-native-test-api.vercel.app`, verifies the exact expected
  revision before any further request, checks both actual catalogue client
  contracts and five representative species, services, and four unsigned
  boundary responses. Responses are bounded, time-limited, no credentials
  or redirects; stale revision, missing taxonomy and failures block runtime
  readiness. Empty published-data samples do not certify populated journeys.
  No phone, Auth/RLS or populated fixture acceptance is inferred.
- The opt-in `pnpm build:test-api` entry point stamps a clean source revision
  at Astro build time only when the Test API mode and exact approved public
  Test configuration are supplied to the build environment. It rejects
  conflicting Vercel git metadata, never deploys, and does not set runtime
  flags. Use it only in a separately reviewed Test build workflow; the
  existing generic build remains unchanged. Vercel git deployments may
  supply the platform revision directly. A prebuilt deployment lacking
  verifiable revision metadata remains blocked.
- The existing Test Expo launcher stamps the clean source revision at launch
  and Account shows a small Test-only 12-character label; dirty or unversioned
  checkouts display unverified. Normal account UI is unchanged. Restart Metro
  after edits/sync and compare both phones against the Test API diagnostic.
- `npm run test:test-runtime` passed 25 local checks, including eight new
  readiness/label cases and 17 catalogue, service and Account regressions.
  Affected TypeScript/TSX sources transpiled. The tests execute the actual
  middleware logic with simulated configuration and public API responses,
  plus the native component harness on both platform profiles. No full
  Astro/Expo build, hosted probe, live deployment, credentials, flags,
  database execution or physical devices were used in this checkpoint.

### Payment-aware expiry and pre-provider intent (combined local candidate)
- Added the guarded combined scratch fixture and payment-aware worker for
  durable checkout intent before any future provider creation. The exact
  transaction-reviewed digest, total and payable expiry must match the
  eventual payment binding. No provider call is made yet. Duplicate,
  unavailable and uncertain intent outcomes are recovery-only.
- Only expired holds without a payment intent may be released. The private
  trigger refuses all release/quote-reset paths for marked holds; expired
  protected holds have a deduplicated private reconciliation case, including
  unknown provider order creation and captured-before-expiry without an order.
  The bounded worker reports committed aggregate progress and backlog,
  not payment success or available stock. Protected holds deliberately
  remain reserved until an independently reviewed resolution is implemented.
- 89 targeted local checks passed (eight new, 81 regressions); fixture
  ordering and script syntax passed. The existing branch-only isolated
  PostgreSQL workflow now includes the new combined hold/intent race and
  expiry cases. Local PostgreSQL is unavailable; updated real integration,
  least privilege, recovery resolution and hosted/device acceptance remain
  prerequisites. No hosted write, payment-provider call, migration,
  feature activation, scheduler or deployment. The previous unpaid API
  bridge remains closed and separate.

### Web order and checkout regression gate — 25 December 2026
- The GitHub push run [51771086289](https://github.com/vetitonline/vetit-online/actions/runs/51771086289)
  for `f7455ad41ad7605d40ae2a77f3eeb2de70b15961` passed its offline and
  native regression steps but stopped at the web order-detail script test;
  the real PostgreSQL steps were skipped. The browser harness had stripped
  the page imports and omitted the later parcel renderer helper. The
  production order page already imported the helper. The harness also
  lacked current checkout selection imports, timers and quote events.
- Replaced import stripping with execution of the actual repository-local
  page script imports, overriding only explicitly injected dependencies.
  Added coverage for correctly affiliated split parcel quantities versus an
  invalid seller allocation, literal product/tracking text safety, selected
  variant and advisory stock, verified quote broadcast and clearing on
  cart/background changes. The existing CI job now runs the entire web order
  and checkout page suite rather than filtering to order-only tests.
- All 27 affected local checks passed: nine actual web page tests (two
  new), seven parcel contract/renderer checks and eleven reservation
  workspace checks. These are simulated API/DOM and native component
  harness checks, not live browser or physical device acceptance. No
  application UI change, hosted migration, payment or deploy. The new
  branch push must rerun the isolated PostgreSQL and broader CI checks.

### Confirmed isolated PostgreSQL run and late capture recovery
- GitHub run [51771593220](https://github.com/vetitonline/vetit-online/actions/runs/51771593220)
  verified `04cae4c3ec87300d67b8234cb188077d78593278`: all steps succeeded,
  527 passing Node test executions across step reports (overlapping suites
  may repeat tests) and zero failures. The real isolated PostgreSQL payment
  intent/expiry, inbox, commerce, buyer payment status and appointment/
  provider rehearsals passed. Hosted release gates remain unchanged.
- Added a private recovery-only capture transaction for a known Test payment
  received after an unconsumed protected reservation expires. It validates
  the committed assessed signed event and independently looked-up exact
  unrefunded capture, rechecks binding and expired-hold case under locks,
  records unique capture evidence plus an immutable recovery marker, and
  denies automatic order/stock consumption. Normal checkout binding now
  distinguishes expired/rejected payable review from unexpected errors.
- It connects to the existing manually approved full-payment recovery refund
  ledger without automatically reserving or issuing a refund. Protected
  stock release after full verified refund and unknown order creation
  resolution remain ahead. 59 focused local checks passed; the new combined
  PostgreSQL scenarios await CI. No actual provider call, database migration,
  flag activation, device test or production deployment.

### Verified late capture and full recovery refund stock release
- GitHub run [51772537312](https://github.com/vetitonline/vetit-online/actions/runs/51772537312)
  for `bbc353e597ce20ef2065ecceb26def3d3cab75cd` passed every step and
  533 Node test executions (possibly overlapping suite counts), with zero
  failures. The real isolated PostgreSQL combined late-capture recovery
  rehearsal passed. The owner's laptop sync image on 25 December around
  10:53 also shows the same commit verified in the D: git backup.
- Added a private disposable-only post-refund recovery resolution: exact
  previously approved full processed refund, signed event, independently
  looked-up existing payment/refund, recovery-only capture, immutable
  unconsumed hold and locking/revalidation of original stock must all agree.
  The receipt and reserve decrement are atomic and idempotent. It refuses
  ambiguous stock drift, protected receipt reuse, partial refunds and
  unknown order creation; no sold on-hand quantity or order is changed.
- 64 focused local checks passed (five new and 59 regression executions).
  Revised combined PostgreSQL CI covers actual rollback and concurrent
  recovery plus preservation of other reservations; new execution remains
  pending. No hosted database change, payment/refund initiation, provider
  network call, feature activation, schedule, deployment or physical test.

### Physical-device follow-up — 25 December 2026
- The shared development branch checkpoint `6c3aa122c301a1287b228173516bea11c4bcfe9c` passed GitHub's isolated payment commerce rehearsal [51774863385](https://github.com/vetitonline/vetit-online/actions/runs/51774863385). Continued from that commit without resetting any work.
- Read-only investigation confirmed two Test emails reached the inbox; the latest was a confirmation-link-only message. The dedicated buyer exists and is unconfirmed. Both Test email templates must include the typed OTP while preserving existing confirmation links and security. Dashboard sign-in is required to edit templates; nothing was changed in hosted Auth. No new OTP was sent or redeemed.
- Isolated Test data contained no nonarchived service listings and no published service listings. Populated service acceptance is blocked on approved fixture publication, not a repeat search. Native and web service search now distinguish unfiltered empty, filtered empty, radius-limited and truncated responses; native idle is no longer displayed as an empty result, keyboard dismisses on search, and filters can be cleared without requesting location.
- Native sign-in now reports request acceptance, warns about link-only mail and clears stale acknowledgment on email edits, preserving the existing secure adapter and concurrent-tap protection. No account creation, session bypass or redirect token ingestion.
- 82 focused local test executions passed (five new and 77 regression executions), including simulated iOS/Android auth, actual shared service query and browser/native UI harnesses, and Test runtime/acceptance contracts. These are offline checks, not full builds or device acceptance. Updated CI remains pending; no production merge, deploy, SMTP change, hosted write or fixture publication. See [physical-device follow-up](physical-device-acceptance-2026-12-25.md) and [Test Auth template gate](test-auth-cross-device.md).


### Unknown provider order correlation and recovery review
- Previous branch checkpoint `47c0d6046d799bd7616d5f5e67a47a47ec02e372` passed the complete isolated payment-commerce CI run [51786318832](https://github.com/vetitonline/vetit-online/actions/runs/51786318832); the physical-test Auth-template and empty-service fixture blockers remain separately gated, with no further device action requested today.
- Continued payment recovery with a committed immutable Test account and per-hold opaque provider receipt. The normal binding boundary requires matching receipt, Test account, amount and an unattempted/zero-paid snapshot. A bounded receipt-based provider lookup independently retrieves exactly one matching candidate; absence or ambiguity is never a reason to create another order.
- Added a private disposable-only immutable unconfirmed-order observation and review path. It requires an expired unbound hold with an existing unknown-order review and exact original receipt/amount, rechecks under hold and provider-identity locks, and rejects later binding of observed evidence. Successful observation and retries are review-only; neither can charge, settle, refund, bind, consume or release inventory.
- 109 local focused test executions passed (nine new plus 100 regressions). The combined PostgreSQL fixture order/guards checked locally; the new real PostgreSQL account mismatch, unknown/ambiguous lookup, deduplication, immutability and protected stock assertions are queued for CI. No hosted SQL, provider network call, live configuration, production merge or deployment. Actual Test provider integration, reviewed resolution of unknown outcomes and payment activation remain prerequisites.


### Hosting growth and continuity — launch requirement, deferred until release readiness
- The owner requested a contingency for traffic growth after launch and authorized further infrastructure work only if necessary now, to conserve shared development usage. Keep the existing Vercel SSR and Supabase architecture; prioritize core functionality and confirmed Test acceptance. No hosting move, purchase, configuration change, capacity/load test, or new infrastructure tool is needed today.
- Before public launch, verify hosting plan limits, compute/DB connections, storage/egress quotas, business-use suitability and cost alerts. Confirm exact stable production website and API/Auth endpoints separately from the current deliberately Test-only candidate. Mobile clients should use a stable Vetit-owned production API hostname rather than a hosting-provider deployment URL; do not remove Test safeguards. Measure real populated staging read/write journeys under separately approved, bounded load; review p95 response time, errors, database saturation, queues and spend. Establish traffic-based alert/scale thresholds from those results (not an invented supported user count).
- Scale Vercel and Supabase in place first where economical. The GitHub repository and laptop source backup protect code but are not substitutes for database, Auth, file/object storage, jobs/secrets and configuration recovery. Verify encrypted, separate backup/restore evidence and recovery targets before taking live orders. Database backup restoration alone does not restore Storage object bytes; verify them separately. Review Auth sessions/configuration, webhooks, payment idempotency and jobs on a restored isolated target. Test and production backup/restore readiness is not yet certified.
- If a host transfer is necessary, build the same reviewed commit on a compatible alternate host, using an isolated environment first. Verify TLS, stable hostnames, environment variables, client/API contract versions, web/iOS/Android, Auth cookies, data access and payment-webhook/job behavior. Keep a single authoritative data store and only one active worker/scheduler. For a web/API-only move, keep both compatible hosts available through DNS transition; record original DNS, shorten TTL in advance, leave mail records unchanged, monitor, and retain rollback. A database/provider move needs a separate tested data synchronization/final-write-cutover and recovery plan; do not promise zero downtime or zero data loss without rehearsal. No production cutover without owner approval.
- Sources: [Vercel scaling limits](https://vercel.com/docs/functions/limitations), [DNS and migration](https://vercel.com/docs/migrate/zero-downtime), [Supabase launch checklist](https://supabase.com/docs/guides/deployment/going-into-prod), [backups](https://supabase.com/docs/guides/platform/backups), [restore to a new project](https://supabase.com/docs/guides/platform/clone-project). The new payment recovery checkpoint `93a7c3d0d23e0e9c87721782f475343ef2dc3fc3` passed its isolated CI run [51787414293](https://github.com/vetitonline/vetit-online/actions/runs/51787414293).

### Unconfirmed-order captured-payment review
- The previous `93a7c3d0d23e0e9c87721782f475343ef2dc3fc3` payment observation candidate passed the complete isolated PostgreSQL CI run [51787414293](https://github.com/vetitonline/vetit-online/actions/runs/51787414293). The hosting-continuity documentation checkpoint preserved that code.
- The next disposable-only recovery path correlates a committed assessed signed capture marked unknown-order with the immutable order observation, exact original Test receipt/account and amount. A fresh paid-order receipt lookup and independent captured, unrefunded payment GET are required. Neither missing nor mismatched responses authorize any write. A committed observation, repeat or conflict remains private manual review; a lost commit is uncertain.
- Separate immutable capture evidence, unique payment/order/hold identities and cross-ledger payment-identity locking prevent reuse in the normal capture ledger. Observed holds refuse stock consumption; the existing protected-hold trigger refuses release. No checkout binding, order receipt, paid-order confirmation, refund initiation, inventory movement or provider mutation is implemented. Resolution of a captured unbound order and its reviewed refund workflow remain gated.
- 77 focused local test executions passed (four new and 73 regressions). Updated combined real PostgreSQL scenarios include captured unbound order evidence, mismatch/refund rejection, concurrency, cross-ledger identity conflict in both directions, and protection of the original stock hold. Fixture guards and syntax checked; real SQL CI is pending. No hosted writes, real provider calls, feature activation, merge, deployment or new manual testing.

### Full refund and stock recovery for an unconfirmed order
- The unconfirmed-order capture checkpoint `510a8ab16017a4824b60619f6ffdeb7d957062bd` passed all steps of isolated GitHub Actions run [51810087053](https://github.com/vetitonline/vetit-online/actions/runs/51810087053), including real PostgreSQL and web/native regression steps.
- Extended the existing private disposable-only refund ledger to accept either a normal capture or the immutable independently verified unconfirmed capture, with discriminator-specific foreign keys; the latter permits exactly one full payment-recovery request, shares the provider-refund uniqueness constraint, and requires the same approved reservation, verified existing refund binding and assessed signed processed event. It requires independently retrieved full refunded payment and processed refund before stock resolution. No provider action is issued.
- Extended the existing resolution transaction rather than duplicating stock logic. A receipt must reference its exact capture kind, original expired unconsumed hold, full processed refund and signed event; a new guard rejects pending or unrelated receipts. Stock rows and outstanding reservations are locked/rechecked, and only the same committed transaction releases reserved stock. The observed order still cannot create a payable binding, confirmed order, public payment row or sold-stock movement. Unknown, partial or ambiguous outcomes stay protected.
- 79 focused local tests passed (two new and 77 regressions), including the shared ledger lifecycle in the SQLite adapter rehearsal and fixture assertions. Combined real PostgreSQL CI is queued with full refund, mismatch, uniqueness, illegal transition, pending receipt, concurrent release and preservation assertions. Hosted Test activation, actual provider credentials/refund execution, permission review, backup and populated device acceptance remain separate gates. No provider requests, hosted SQL, configuration, feature activation, merge or deploy.

### Seller dispatch-address readiness (web, iOS and Android)
- The prior full refund recovery checkpoint `f5ef33a862296d8edce5e75775fc22b646e8b1bd` passed the complete isolated run [51815335663](https://github.com/vetitonline/vetit-online/actions/runs/51815335663). The owner's 25 December screenshot at approximately 16:43 shows the laptop and GitHub at that commit and the D: Git backup verified, with five-minute automatic sync. This is source backup evidence, not hosted data recovery certification.
- The existing seller packing list now has an explicit single-parcel address reveal across web and native, using only the immutable delivery snapshot of the confirmed/processing India order. It is available only for an active verified seller with an active owner/admin/fulfillment_manager membership, an allocated pending/packed parcel, correct seller/order links, and a valid address. The ordinary operations list stays free of buyer address/contact data; recipient and minimum delivery address only, no phone, coordinates, customer IDs, payment or mutable address-book data. No automatic request, bulk export, browser storage or local persistence; the ephemeral view clears on hide, background, account change (native), navigation (web), timeout or reload. The capability defaults false and requires the exact Test origin and explicit server flag.
- Unapplied disposable-only RPC proposal grants execution only to authenticated users, with a dedicated NOLOGIN, NOBYPASSRLS narrow column reader, seller/parcel/active membership RLS, fixed search path and no writes. The private no-store endpoint requires a matching independently verified actor and exact parcel ID; the native gateway permits one bearer-authenticated GET. No real buyer data was read and no release/fulfilment status, carrier, delivery, payment or user record was changed. Courier contact/label integration remains a future approved provider task.
- 71 focused local tests passed (seven new including the native gateway, simulated component, response projection and reveal lifecycle, plus 64 regression tests). TS/TSX syntax and fixture guards checked. Real isolated PostgreSQL authorization rehearsal and native/web regression CI queued. Actual Test deployment, populated privacy/role and physical-device acceptance remain pending; no hosted SQL/configuration/feature flag or production change.

### 2026-12-25 — customer cancellation intake (development, default off)

- Continued from seller dispatch checkpoint `529daf3`; its isolated CI run `51817354765` passed. No change to production or hosted Test.
- Implemented a minimal buyer cancellation-request intake for web and shared iOS/Android order detail, and a bounded, read-only administrator queue. Only owned confirmed/processing India INR orders with at least one entirely unshipped pending/packed fulfilment are eligible. An explicit reason and confirmation are required; no free-text or customer contact data is collected. One immutable request per order, independently verified current actor and receipt readback, no blind retries after an uncertain result. A request does not itself cancel an order, stop dispatch, return stock or authorise a refund. Staff approval, rejection, resolution and payment settlement remain separate work.
- Exact Test origin and `VETIT_TEST_CANCELLATION_INTAKE=false` default; disposable-only database proposal, narrow NOLOGIN/NOBYPASSRLS role, RLS, no order/fulfilment write privileges and private no-store routes. The queue retains historical requests if current shipment eligibility changes and is limited to 25 per page. Synthetic data only.
- 60 focused local tests passed including the new real browser-script and native component harness interaction, invalid commands and cross-account isolation, receipt verification, duplicate submission, and uncertainty protection. Fixture guards checked. Fresh isolated PostgreSQL and CI checks run on the development branch; hosted migration/enablement, populated end-to-end and physical-device acceptance await the existing explicit gates. No production database, credentials, deployment or payments modified.

### 2026-12-25 — marketplace-wide coverage and cancellation staff review

- The cancellation intake checkpoint `ef717381405f3d5f16aa289fe77784dd6c465f20` completed the entire isolated GitHub Actions run [51829320046](https://github.com/vetitonline/vetit-online/actions/runs/51829320046), including real PostgreSQL and web/native regression. The consolidated coverage register preserves the complete original roadmap and adds explicit operating requirements (customer retention, support, financial and logistics operations, policy, release, resilience). No feature has been declared fully live on the basis of its development tests; later-phase scope needs explicit agreement. The existing Test Auth-template, fixture, sandbox and device gates remain unchanged.
- Extended the existing disposable cancellation intake proposal with one immutable, independently authenticated staff review disposition: refer an eligible request for cancellation/payment validation, or refer for customer support review. Neither is cancellation approval, a denial of customer rights, a shipping freeze, stock movement or refund. Staff cannot review their own request or a mismatched order, overwrite prior triage, or refer a no-longer-eligible order for automatic validation. The same-origin bounded form verifies the current staff actor and explicit confirmation, and re-reads the bounded queue after success. On uncertain response it requires refresh, not a blind retry. Staff identity is retained privately in the audit record and excluded from buyer/API projection; the order detail on web and shared iOS/Android now shows reviewed status distinctly from approval/cancellation. Final approved cancellation and verified refund execution remain separate.
- 63 focused local tests passed, including new staff form/account/origin/receipt checks plus actual browser and native review status harnesses. The existing real PostgreSQL CI rehearsal now includes staff/self-review denial, immutable concurrent submissions and conflict handling, shipment changes, customer projection and no order or fulfilment mutation. No hosted SQL, migrations, flags, payment action, merge/deployment or device test performed.

### 2026-12-25 — payment and legal release readiness, owner advance notice

- Prior marketplace coverage and cancellation staff review checkpoint `7b939609a004c3d005fd1dd8dabba479fcd605ef` completed its full isolated CI run [51830638993](https://github.com/vetitonline/vetit-online/actions/runs/51830638993), including real PostgreSQL and web/native regressions.
- The owner requested advance notice for Razorpay, business banking, and the legal/privacy/disclaimer requirements on web, iOS and Android. Added the [legal and payment release readiness register](legal-and-payment-release-readiness.md) with explicit notification points for entity/merchant eligibility, bank settlement KYC, sandbox linked accounts, legal review, app-store disclosures/deletion, and final approval. Current official payment-provider, store and Indian regulatory reference points checked. No business details, credentials, bank information, policy deadlines or external actions invented; no owner paperwork is needed in this development-only checkpoint.
- A single allowlisted, versioned legal-review registry covers ten draft documents (privacy, marketplace/seller/provider agreements, delivery, returns/refunds, appointments, animal-care disclaimer, grievances and deletion). Explicit Test-only, default-off web routes and homepage/account/login entries; equivalent in-app Account preview on an identified Test build with opt-in flag. All document bodies are marked development drafts, web routes deny non-Test/disabled/unknown documents and are no-store/noindex. No consent collection, effective legal publication or functional deletion request is claimed. Actual company identity/contact, data inventory/retention, legal and operational review, approved terms revisions/acceptance, real account deletion workflow and store disclosures remain release blockers. No merchant setup, hosted environment change, money movement, deployment or production enablement.
- 24 focused local test executions passed, including the new actual route-frontmatter gating and native component harnesses for each document, native Account visibility and existing web order/checkout regressions. Full Astro production build, populated Test release, actual store/device and legal acceptance remain separate. GitHub CI runs automatically on this branch.

### 2026-12-25 — verified account deletion request intake (Test only)

- Previous legal review and payment onboarding register checkpoint `848161f6854b3421368b8293921aaa54d00ea47e` passed its full isolated CI run [51832464101](https://github.com/vetitonline/vetit-online/actions/runs/51832464101). No hosted activation.
- Added the default-off exact-Test account deletion request intake, public Test entry `/account-deletion` with direct sign-in return, and shared native Account entry on identified iOS/Android Test bundles. Requires an independently verified account, explicit typed confirmation, same-origin/bearer mutation safeguards and exact persisted receipt readback. One receipt per Auth subject, no PII copied (only minimum account/request identifiers and timestamp); no automatic retries after an ambiguous result, clears private display on background, no foreign actor/subject selection. Browser and native clearly label the request as awaiting review, not account deletion, account suspension, session revocation or order/payment cancellation.
- Disposable-only minimal private SQL proposal has a dedicated NOLOGIN NOBYPASSRLS role with only intake select/insert, own-account RLS and independent trusted admin read access. Restricted read-only staff queue returns only request/account identifiers and request timestamp, 25 rows per page; no Auth or commerce table grants or deletion methods. The separate native Test API admits only queryless bearer-gated GET/POST on the exact intake path. No changes to real users, account data, sessions, bookings, orders, payment, production schema, feature flags or hosted Test.
- 33 focused local test executions passed (new request API/receipt, native component and browser-script harnesses, lifecycle and cross-account/uncertainty checks, plus legal preview, native Account and gateway regression). Disposable fixture guards and syntax checked; new isolated PostgreSQL CI rehearsal exercises concurrent immutable receipts, spoofed claims, direct table/role denials, queue pagination and no Auth/transaction mutation. Full actual web build, hosted/device acceptance await gates. The actual account/data erasure or lawful retention plan, re-verification/approval and withdrawal, processor and backup handling, session revocation, completion evidence and final public/legal/store submission remain launch blockers. No deletion request has been issued for any real user.

### 2026-12-25 — withdrawal and renewal of account deletion requests (Test only)
- Previous intake checkpoint `455b43399e6773644c8990c9d2dc961fb9f4098e` completed GitHub Actions [51838291576](https://github.com/vetitonline/vetit-online/actions/runs/51838291576). Extended Test-only web and shared native iOS/Android request intake with explicit typed withdrawal of the current request and an intentional renewed request against its exact withdrawn predecessor. Independent current-identity and exact persisted receipt readback; uncertainty requires status refresh, not retry. No real account data or deletion execution touched.
- Disposable private proposal retains immutable request and withdrawal receipts, serializes actions per account, enforces an unbroken generation chain with a withdrawn predecessor and rejects stale, cross-account or overlapping actions. Trusted admin queue excludes withdrawn requests. Staff cannot mutate receipts or touch Auth/commerce records. A future executor must share the same subject lock and fresh verified eligibility/current-request check; no executor is implemented or authorized.
- 35 focused local API, web script, native component and regression tests passed; disposable fixture guards checked. Isolated database CI covers concurrent withdrawal/renewal, stale replay, ownership, constraints, immutable receipts, pagination and unchanged Auth/transaction rows. Actual hosted Test deployment and real device acceptance remain gated. Re-verification, responsible privacy contact, approved per-record retention/erasure and processor/backup handling, credential/session revocation, notifications and completion evidence remain required before store/production activation.

### 2026-12-25 — verified customer support request intake (Test only)
- Previous privacy withdrawal/renewal checkpoint `03b2137dae8cffc25e7a1519a9705a16e63c3308` completed isolated CI run [51842045497](https://github.com/vetitonline/vetit-online/actions/runs/51842045497). Added a separate default-off support intake with web Account entry, native Account on both iOS/Android device profiles, seven fixed issue topics (order, delivery, payment, appointment, account, listing and other), short plain-text descriptions (10–500 characters, no control characters), explicit sensitive-information confirmation, stable reference and recent receipt history (up to 20). No customer contact data is fetched from Auth, message is not echoed in buyer receipt, no attachments, emergency service, automated reply or financial/commerce action.
- Exact Test origin, explicit feature flag and identified native bundle. Verified current subject before/after operations, same-origin/browser or authenticated native gateway, private no-store routes, strict input and receipt projection. Duplicate taps suppressed, immutable per-account client-request idempotency, conflicting reuse denied, explicit same-command retry only after refreshed history, no automatic retry or local persistence. Private view and form cleared when backgrounded or account changes. The per-account Test quota is five new cases per rolling 24 hours; concurrent bursts and identical retries covered by the disposable database rehearsal.
- Private unapplied SQL proposal: dedicated NOLOGIN/NOBYPASSRLS writer, RLS and exact owner filter, no Auth/contact or commerce grants; bounded read-only trusted-admin queue of 25 items with safely escaped untrusted plain text and no client nonce. Staff workflow, assignment, acknowledgement/replies, escalation, closure, approved real grievance/support contacts, service targets, notifications and retention/redaction remain open. No actual case submitted, hosted schema/configuration change, production promotion or provider integration.
- 41 focused local checks passed (new support API, actual route through native gateway, browser script, both native component profiles, Account, privacy and API regression) plus syntax/fixture guards. Added dedicated fresh isolated PostgreSQL tests in existing CI. Hosted Test deployment, live operational process and device acceptance remain required.

### 2026-12-25 — authorised staff support case lifecycle (Test only)
- Support intake checkpoint `871ba3b1e2d76cfcdb7062b5e551276765d8298c` passed isolated GitHub Actions [51844340057](https://github.com/vetitonline/vetit-online/actions/runs/51844340057). Extended that same default-off Test feature: trusted administrator web forms record acknowledgement, referral for further review, or staff-marked resolution, with a 10–500 character plain-text customer-visible update and explicit confirmation. Active/resolved bounded queues have separate cursor navigation; resolved cases are terminal in this checkpoint. Staff cannot handle their own cases. The customer sees current status and latest staff update in recent requests across web and native iOS/Android, with no staff actor or internal event token exposed. This is a recorded support decision, not proof of any underlying transaction or actual grievance resolution.
- Immutable append-only case-event chain enforces legal transitions and same-case predecessor constraints, uses per-case serialisation and exact expected latest-event token, returns the same current event for exact same-actor retries, rejects conflicting/stale submissions and direct forbidden writes. Separate NOLOGIN NOBYPASSRLS staff role, own-account projection, trusted admin check, same-origin bounded form and verified expected actor; no case/receipt overwrite, Auth contact access or commerce mutation. Private no-store display, refresh required on unconfirmed result, no automatic retry or message markup. No actual cases or hosted work performed.
- 34 focused local support, native Account and API-gateway checks passed, including actual staff route frontmatter, staff form tampering, customer status and update display on web and both native profiles. Syntax and guarded fixture checked. Existing isolated CI now exercises immutable concurrent staff actions, stale actor/event denial, cross-case constraints and owner-only projection, active/resolved queues and unchanged Auth/commerce data. Actual Test deployment, real signed-in/device acceptance, staff assignment/ownership and servicing process, customer follow-up/reopening, approved contacts/targets/retention, escalation ownership and outbound notifications still require work and release approval.

### 2026-12-26 — customer support follow-up and reopening (Test only)
- Staff-lifecycle checkpoint `964dda658d27e5f9f6492b80fc483530ae9f0c18` completed isolated CI [51849300495](https://github.com/vetitonline/vetit-online/actions/runs/51849300495). Extended the same Test-only support surface across web and native iOS/Android so a verified owner can reply to an acknowledged/escalated case or reopen a marked-resolved case with a 10–500 character plain-text explanation. Reopen uses the same case reference and returns the case to the active staff queue, no automatic refund, cancellation, order or appointment change. Customer replies require a new staff update before another reply; reopened cases require fresh acknowledgement/escalation before resolution. Each customer sees latest status and latest update, not staff identity or internal event ID.
- Dedicated NOLOGIN/NOBYPASSRLS customer-event role, owner-only case and event policies, same per-case transaction lock as staff, immutable chain and state constraints, exact expected version, idempotent current-event replay and stale action denial. Five follow-ups per owner per rolling 24 hours (separate from five initial cases); no blind retries, fresh readback and explicit retry only while the original version remains current. Queue filtering uses latest state so reopening is not hidden by older resolved events. No production/test hosting configuration or real data updated.
- 39 focused local tests passed across support API, actual native gateway and web/admin route harnesses, browser and both native profiles, Account regressions and private lifecycle. SQL proposal fixture guard and syntax checked; existing isolated CI includes customer-versus-staff authorization, concurrent retries, reopened queue, stale/foreign actions, quota and unchanged commerce data. Full conversation-history display, staff assignment, approved service and escalation ownership, outbound notifications, retention/redaction, actual Test activation and physical-device operational acceptance remain needed.

### 2026-12-26 — private paginated support case conversations (Test only)
- Follow-up/reopening checkpoint `6553eca47f56812a03c8d9ea98a82653f3157ea5` completed isolated CI [51894702949](https://github.com/vetitonline/vetit-online/actions/runs/51894702949). Added a separate read-only support history screen on web and both native device profiles. Owner case index uses a 20-item, descending timestamp + UUID cursor for access to older cases, while an exact owned case reveals the original plain-text request, current status and up to 20 conversation events at a time with a stable generation cursor. Every historical update can be viewed via older-message navigation; no additional data is collected. The administrator queue links to a separate role-gated thread view with the same bounded history. The existing recent-case mutation path remains unchanged; older cases outside the recent 20 can be read but customer follow-up there still needs integration.
- Exact Test flag/origin and signed native GET-only path, independent identity checks, explicit owned-case predicate, trusted admin-only separate wrapper and private invoker helper, no staff actor, internal event IDs or client nonce exposed. Strict query/response projection, contiguous event-version validation, plain-text rendering, no-store/no-referrer, no persistent local history and clearing on background/account change. No new write actions, real cases, hosted schema/configuration or production promotion.
- 47 focused local support, history, native Account and gateway tests passed, including actual route/administrator frontmatter, web DOM script, both native profiles, stale/foreign or malformed responses and private lifecycle checks. The disposable PostgreSQL rehearsal adds same-timestamp older-case pagination, long 23-update history pagination, independent owner/staff access and denied direct helper/foreign access. Hosted Test/device acceptance, staff assignment and escalation ownership, operational notification delivery, approved contacts/targets and retention/redaction remain gated.

### 2026-12-26 — historical support case follow-up and reopening (Test only)
- Paginated history checkpoint `667fe57e819f02f74ecaa1b3087e0c2d98cb0085` completed the full isolated GitHub Actions rehearsal [51895527290](https://github.com/vetitonline/vetit-online/actions/runs/51895527290). Continuing the same Test-only feature, the customer can now reply to eligible acknowledged/escalated cases or reopen marked-resolved cases outside the recent 20, from their newest verified conversation on web and both native profiles. Older message pages must return to newest before sending. Explicit message and confirmation are bound to the rendered case ID and generation.
- Reuses the existing authenticated owner-only versioned support mutation, existing quota and immutable event chain; no new RPC, hosted write or commerce authority. Requires signed identity before and after calls, verifies the receipt and exact event generation, status, timestamp and message in a separate fresh case read (including when another staff event has arrived), and only then reports confirmed. Uncertain responses clear draft and private data with an explicit read-only same-case recheck; no automated resubmission. Lifecycle clears content and pending draft; stale inputs, foreign identity, unconfirmed or concurrent taps cannot publish another user's data or send to a different rendered case.
- 54 focused application regression checks passed (seven new), including actual browser and both native component profiles, native gateway and existing API, stale/ambiguous receipts, confirmation, cross-account and background handling. Focused native component TypeScript and guarded SQL-rehearsal fixture checks passed. Disposable PostgreSQL CI adds a second owner with >20 cases, historical reopen/retry, staff stale-action rejection and exact-thread reply verification while protecting commerce. Real Test authentication/device acceptance, staff assignment and escalation ownership, operational notifications, approved contacts and service/retention policy, production release and real payment activation remain gated.

### 2026-12-26 — exclusive staff case assignment and escalation queue (Test only)
- Historical follow-up checkpoint `1165aeb8d09b38f573a5780f9f3c9b903486a231` completed the full isolated GitHub Actions rehearsal [51896249782](https://github.com/vetitonline/vetit-online/actions/runs/51896249782). Added self-claim and self-release on the verified staff conversation page, with independent trusted supervisor release of a stranded claim and a required internal handoff reason. No arbitrary assignment to another user or automatic transfer. Staff queue now includes All active, Assigned to me, Unassigned, Escalated and Marked resolved with bounded cursor navigation and relative ownership labels.
- Staff status changes now require the current own claim and exact assignment generation as well as the existing previous conversation event token, all serialized under the same case advisory lock. Ownership is separate from customer-visible case history and survives resolution/reopening until released. Immutable private assignment events, no direct anonymous/authenticated/customer access or writer access to internal staff reason/actor, narrow non-login assigner role, same-origin confirmed forms and strict receipt/role checks. A supervisor release requires both trusted admin and supervisor metadata; no real users were granted that claim. No commerce authority or outbound communication is implied.
- 58 focused application checks passed (four new), including actual administrator route/form boundaries, queue scopes, stale/foreign claim receipts and role gates, existing web and both native customer profile regressions. SQL fixture guard and syntax checked; existing isolated PostgreSQL rehearsal now covers competing claims, idempotent retries, required assignment, audited supervisor handoff, stale assignment generations, escalated and assigned-to-me views, no customer-visible staff data and no Auth/commerce privilege. Actual Test activation, role roster/revocation and operational handoff governance, approved response targets, customer notification delivery and preferences, hosted/device acceptance and release remain gated. No hosted database migration, live role assignment, or production deployment.

### 2026-12-26 — private customer support notification inbox (Test only)
- Exclusive assignment checkpoint `1cb39319cc234f6fd8379ede14712f7a5075965b` completed the full isolated GitHub Actions rehearsal [51898239102](https://github.com/vetitonline/vetit-online/actions/runs/51898239102). Added customer in-app support notifications for acknowledged, escalated and staff-marked resolved conversation events, accessible from support on web and native iOS/Android. Paginated descending timestamp/case/generation cursor includes historical updates; opening a notification retrieves the exact owner-verified case conversation and does not automatically mark it read. Staff assignments/customer replies do not generate customer notifications.
- Exactly one notification derives from each existing immutable eligible event; no duplicated message/outbox, generated customer contact data or external delivery claim. New narrow non-login, owner-only notification role has no staff actor/message/assignment, Auth contact or commerce access. Explicit read marker is append-only with unique case+generation, concurrent idempotent retries and no effect on case status. Exact signed GET scopes, strict query/body/version and expected account validation, same-origin mutation, no-store/no-referrer, independently verified exact read receipt and refreshed page, no automatic resend and private lifecycle clearing. No staff audience or SMS, email, push or external processor activated.
- 68 focused tests passed (ten new), including real API/native gateway, web DOM, both native component profiles, exact historical navigation, malformed/foreign scope, competing taps, ambiguous read receipts and account/background handling. Focused native TypeScript and guarded fixture checks passed; existing PostgreSQL CI adds tied-timestamp pagination, one-per-staff-event projection, foreign/customer-event denial, concurrent immutable read marks and unchanged case/commerce data. Actual Test activation/device acceptance, approved contacts/role roster/service targets and retention, outbound delivery/preferences/retry and broader order/appointment communications remain release gates. Production remains untouched.

### 2026-12-26 — private customer order and parcel notification inbox (Test only)
- Support notifications checkpoint `8e138c9a0e9f377414539173155023d7927afec1` passed isolated GitHub Actions rehearsal [51899229170](https://github.com/vetitonline/vetit-online/actions/runs/51899229170). Added independently gated, private web/iOS/Android customer order inbox. Order-recorded notices derive only from persisted orders; packed/shipped/delivered/cancelled parcel notices derive from eligible recorded transitions, not current carrier or payment state. Source plus UUID key distinguishes order and parcel events; cursor preserves older pages and tied timestamps. Exact order navigation uses the existing signed order workspace, with explicit read action and no automatic mutation.
- Common signed no-store inbox lifecycle reused for support and order events. Dedicated no-login, owner-RLS notification role receives only required order/parcel/event columns; separate immutable order and parcel read markers; no payment, contact, address, tracking or commerce mutations. Same-origin body/query and account validation, independently verified exact receipt, safe recheck on ambiguous responses, no retries of write, and lifecycle clearing. No external notification channels activated.
- 97 focused local application regressions passed, including actual web DOM, gateway/API, both native profiles, existing support and account boundaries, exact direct order navigation and strict flag/scope checks. Focused native TypeScript and offline fixture guards passed. Fresh loopback SQL rehearsal added for exact owner-only event projection, no inferred status, tied timestamp pagination and concurrent read marks without commerce or PII privilege. Hosted Test activation, actual device acceptance, refund/payment event communications, approved retention and external delivery/preferences remain gated. No production changes.

### 2026-12-26 — verified order-linked payment and refund notifications (Test only)
- Order inbox checkpoint `981ed962d8fb82a2188f4af58d25c47d93f41d15` completed isolated CI [51902459204](https://github.com/vetitonline/vetit-online/actions/runs/51902459204). Added independently gated web, iOS and Android payment/refund inbox. The private capture ledger must join the verified order receipt, buyer, binding, amount and currency; only processed bound refund ledger entries for that exact order are projected. Per-refund recorded amounts distinguish partial and full processing without implying entire-order refunds or bank settlement. Pending/reserved, candidate-only, recovery-only and unconfirmed orderless payment events are excluded. Payment/refund notification IDs include source, order UUID and request UUID, never provider identifiers.
- Reused signed private inbox transport and explicit confirmation/recheck workflow. New owner-RLS NOLOGIN/NOBYPASSRLS role reads only required internal join/amount/state columns, no raw events, provider payment/refund references, bank/contact/address data or transaction mutations. Immutable server read markers cannot change orders/refunds. 72 focused local tests passed, including both native component profiles, actual web script and API/gateway, strict amount/identity validation and existing support/order/Account regressions. Focused component TypeScript and guarded combined fixture check passed; the combined PostgreSQL rehearsal now tests real paid-order and refund adapters, full/partial processing, pre-order/pending/candidate/foreign and orderless recovery exclusion, exact cursor and concurrent read marking. Hosted Test activation, real device acceptance, orderless recovery communication, appointment finance communications, privacy retention/approved notices and external/production delivery remain gated. No live Razorpay, banking or production action.

### 2026-12-26 — protected introductory commercial pricing drafts (Test only)
- Verified order/payment notification checkpoint `8c1b49f6d2473b9b7bb4e2e38aaa09de6a923aaa` passed isolated CI [51905313782](https://github.com/vetitonline/vetit-online/actions/runs/51905313782). Owner agreed in principle to a free introductory customer/seller/provider strategy before gradual monetisation. Added a separate protected web administration planning page, default proposed 90 days from launch (not a selected activation date), fixed zero launch platform/registration/listing/commission approach. Future proposed percentage and optional monthly subscription/daily advertising amounts default to undecided; no clinical veterinary fee field. No effect on customer website, Android/iOS prices or checkout/settlement. Exact terms, subsidy budget, duration/date and rates still require approval.
- A dedicated private NOLOGIN/NOBYPASSRLS draft-only role has no financial, customer, seller-payout or checkout grants; trusted app_metadata admin check at route and SQL/RLS, exact actor, request UUID, strict decimal/integer bounds, compare-and-append revisions with serialised concurrency and same-request idempotency, confirm through independently verified signed readback before redirect, no write replay on uncertainty. Immutable bounded history; no state/activation field or activation RPC. No live fee changes, external providers or production SQL.
- 61 focused local checks passed (including actual admin route, anti-tampering and readback, existing checkout pricing, payment notifications, support and native gateway regressions); guarded loopback rehearsal added for competing admin drafts, retry and version conflict, older revision pagination, non-staff denial, audit history and unchanged orders/payments/payouts. Actual Test deployment/admin access, approved category rule mapping, launch date, notices, tax/fee allocation, per-order binding, billing/settlement and approved future activation remain gated. Continue appointment finance and other launch-critical functions without activating charges.
