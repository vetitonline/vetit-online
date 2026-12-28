# Vetit Online launch requirements and readiness

Use the [marketplace roadmap](marketplace-roadmap.md), [customer data requirements](customer-marketplace-data-requirements.md), and [Test release plan](browser-acceptance-and-test-release-plan-2026-10-21.md) as the historical requirements baseline. This checklist tracks current evidence and what must pass before launch.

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


- [ ] Community, safety and moderation. Owner approved the free community pilot on 26 December. Web and native home/Account entry points are default-off, exact-Test-only; members must verify email, accept pilot guidelines, and submit text discussion/reply for separate staff review. Species/topics include pets, fish, livestock, products and veterinary service experiences. Reporting hides the item for the reporter, queues staff review, and supports removal; owners can withdraw. No paid promotion, media, messaging, adoption or professional-credential badges. Isolated permission tests, real Test website and physical-device acceptance, moderation staffing, retention and approved policy/consent are required before enabling. See [community pilot](community-pilot.md).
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

### Appointment payment and cancellation review — 26 December 2026
- Continued from branch checkpoint `f6a91c8f2ab6bc49679e57ec394d49866aed3553`, whose isolated commerce rehearsal [51910668668](https://github.com/vetitonline/vetit-online/actions/runs/51910668668) succeeded.
- Added disposable-only finance projection, conservative cancellation refund proposals and a least-privilege staff review queue. Multiple attempts, wrong owner/currency/amount and late capture remain manual review; no refund or bank transaction executes. Web and native customer surfaces share exact booking ID/revision/currency validation and fail closed against older dashboard responses.
- 83 focused local tests passed; focused native TypeScript check passed. Real PostgreSQL composition, late-capture and staff-role tests are wired into CI and must pass before acceptance. No hosted SQL, external provider calls, payment activation, production deployment or physical test. Actual provider booking payment and refund settlement remain release gates.

### Appointment payment intent and signed capture evidence — 26 December 2026
- Continued from checkpoint `2a5ab089ab5782031c9e887cde9c30cdd79a5703`, whose [isolated commerce CI 51916001098](https://github.com/vetitonline/vetit-online/actions/runs/51916001098) passed.
- Composed a private disposable-only booking payment intent, opaque receipt, verified Test order binding and atomic capture observations. The server adapter validates the signed body and independently fetched captured payment before the database rechecks immutable booking identity, agreed amount and revision under the cancellation lock. A matching record creates one local payment record; duplicates, wrong amounts and changed bookings do not manufacture new payment records or confirm appointments. Late capture stays a financial review, and active booking discrepancies appear in the protected paged review queue.
- 124 focused local test executions passed. New real PostgreSQL tests exercise the actual server adapter, parallel preparation/capture, wrong actor/amount, late capture, review visibility and restricted privileges; CI verification is pending. No hosted schema, payment provider network call, order creation, refund execution, deployment or physical-device change. Actual durable webhook routing including unknown order recovery, provider refund evidence/settlement and sandbox activation remain release gates.

### Appointment refund evidence and customer status — 26 December 2026
- Continued from checkpoint `fac813a17efaad9d17fed078303d54a237c80dfa`, whose [isolated commerce CI 51926736361](https://github.com/vetitonline/vetit-online/actions/runs/51926736361) passed.
- Added separate internal reviewer/worker roles, immutable cancellation refund intent/binding/observation ledgers, positively matched signed and independently verified processed refund plus aggregate-payment checks. Exact full refunds mark the local payment refunded; exact partial refunds preserve the original capture. Refund review records never reopen slots or issue money. Unknown refunds, changed totals and inconsistent/replayed evidence are retained for review rather than automatically resolved; verified provider-reported status is distinct from bank settlement in the shared web/mobile and protected staff display.
- 122 local focused test executions passed; an additional 17-test native/refund rerun (including two new iOS/Android UI harness cases) passed, as did focused native TypeScript. Real PostgreSQL composition now exercises exact full/partial, concurrent replay, changed aggregate, unknown refund, visibility and role isolation. New CI verification is pending. No hosted SQL, real provider calls, refund creation, banking, production deploy or physical test. Actual connected Test payment/refund orchestration, unknown-event resolution, secure staff provisioning and final settlement/launch approval remain gates.

### Durable appointment payment inbox and review recovery — 26 December 2026
- Continued from checkpoint `b71bd3437c5573b1442a0c0d3d880f659a86d6c5`, whose isolated commerce CI [51927794830](https://github.com/vetitonline/vetit-online/actions/runs/51927794830) passed.
- Added private disposable-only normalized event intake, digest/alias deduplication, separate intake/worker roles, lease recovery and bounded retry. One worker verifies independent payment/refund snapshots, rechecks the stored event and current lease, then atomically records existing capture/refund evidence, privacy-minimal in-app notices and outcome. No external notification delivery; outbox is disabled. Unknown provider orders are correlated only by exact paid Test appointment receipt, immutable intent and owner/provider, and remain review-only without binding or re-creation. Unlinked exceptions and exhausted work appear in the protected staff queue.
- 124 local focused tests and focused native TypeScript passed. Real PostgreSQL composition exercises concurrent replay, alias conflicts, atomic capture/refund notices, transient retry, expired final lease, correlation and permission boundaries; new CI verification pending. No hosted schema, provider network call, real payment/refund, email/push activation, production deploy or physical test. Shared merchant ingress routing across product and appointment ledgers, actual unknown-outcome resolution, scheduled worker and Test/live integration approval remain prerequisites.

### Customer item return intake (26 December 2026)
A default-off, exact-Test-only buyer return intake is integrated into web and native order details. The disposable proposal derives recorded delivered quantities from consistent owned order/item/parcel allocations (including split deliveries) and rejects foreign or inconsistent links; only product-variant lines with India/INR order evidence are supported. One immutable request per item with exact quantity and reason, safe retry and matching readback, plus an independent staff referral queue. A request or referral is not return authorisation, delivery verification by a carrier, pickup, inspection, refund, or inventory restoration. Actual policy, additional quantities/exceptions through support, carrier instructions, locked ledger handoff, customer notices, operational inspection and payment/refund evidence, and populated Test/web/physical-device acceptance remain launch requirements. Do not activate hosted SQL or flags without review and approval.

### Shared customer favourites (26 December 2026)
A default-off Test-only implementation adds private product and verified provider favourites to the website and both native account workspaces. The same scoped RPCs serve all platforms. The disposable proposal retains existing product favourites, adds a private provider table, restricts direct access, serialises explicit save/remove operations and enforces a combined 100-item limit for new saves. Lists use bounded keyset pages. Unpublished/withdrawn entries are generic, cannot be opened, and remain removable; no price, stock or appointment hold is represented. Before activation, reconcile existing direct-table consumers and legacy counts, review deletion/export handling, verify hosted Test migrations, and prove signed-in web/iOS/Android persistence and visibility with populated fixtures. No hosted schema or release configuration is changed here.

### Verified customer experience reviews (26 December 2026)
Default-off Test-only verified product and provider reviews add signed-in entry points from delivered order items and completed appointments, My reviews, and an independent staff moderation workspace. The disposable proposal verifies the exact actor, a consistent fully delivered item with recorded matching full capture/refund history, or a completed elapsed appointment; no seller-supplied evidence or customer-selected target association. One active review per account and target, one per evidence, optional 10–500 character screened comment, 1–5 rating and manual review. Submission, moderation and withdrawal create append-only revision events. Public ratings aggregate only published rows for currently visible targets; the projection omits customer, purchase/booking and staff identifiers. Authors can withdraw, staff can reject or hide, support reports use the public reference. Refunded genuine purchases may remain represented; completed appointments are not represented as paid. Prior legacy review rows are retained, not certified or publicly projected; reconcile direct consumers before applying the proposal. A signed-in populated Test and moderation/reporting/appeals, retention and physical-device acceptance remain release gates. Full translation, editing/replies, automated abuse detection and dedicated report queue are not part of this pilot. No hosted database or production deployment changed.

### Private pet and livestock profiles (26 December 2026)
The default-off Test-only account workspace now uses the authoritative active animal taxonomy for individual pets and animal groups (e.g. herds, flocks or fish populations). Customers can save a name, animal type, individual/group count, sex, optional breed and estimated birth month for an individual; edit and explicitly remove profiles across website and native iOS/Android. A private no-login RLS runtime provides actor-scoped list and commands; sellers, providers and staff have no cross-customer profile access. Explicit account-bound receipts, revision checks, request-key retry protection and a per-account transaction lock protect against duplicate writes and stale edits. Removal clears all animal fields and keeps only a minimal owner-scoped replay tombstone, cascading when the profile account is removed. Pilot limits: 50 active profiles, groups up to 100,000 animals, 100 new profiles/day and 1,000 lifetime replay records before support review; active taxonomy bounded at 500 species. An inactive species remains represented as unavailable and can be replaced or the profile removed. No photos, tags, microchip details, precise birth dates, medical records, veterinary sharing or reminders are part of this proposal. Before activation, review taxonomy growth, replay retention, actual data rights/account deletion, language coverage and populated signed-in cross-platform behavior. No hosted schema or production deployment changed.

### Private animal care reminders (26 December 2026)
A default-off Test-only account workspace builds on private pet/livestock profiles. Customers choose a date (India standard time), a general care category, optional short label and one-time, daily, weekly or monthly recurrence. The in-app reminder list shows due/overdue/upcoming/completed status with explicit completion, edit and removal. Completing a recurring occurrence advances to the next date strictly after both today and the previous due date, skips missed occurrences and preserves the monthly anchor with month-end clamping. Dates are user-chosen, not clinical recommendations or treatment schedules. Each owner mutation is scoped and revision-checked, using the same account lock as animal profile commands. Profile removal atomically erases all linked reminders including replay records; standalone removal clears all reminder content and retains only a minimal replay record until parent/account removal. Initial pilot limits: 100 open, 200 visible, 100 new/day and 2,000 total replay rows before support review; new due dates up to five years ahead. No external push/SMS/email scheduler, automatic clinical advice, dosage records or sharing. Confirm retention, anti-abuse, real signed-in Test cross-platform behavior, notification preference/transport design and qualified clinical/privacy review before any future health or external alert functionality. No hosted schema or production configuration changed.


### Item-by-item repeat purchasing (26 December 2026)
Continued from private care reminders checkpoint `7606ffb493e04bffaa37b17185358b12ebfe31df` and successful isolated commerce rehearsal 51963310781. Confirmed, processing and fulfilled India order items expose Buy again on the web and in native iOS/Android order history. Only the public listing and previous variant identifiers travel to the fresh catalogue detail. Current published product, option and price are reviewed; retired/missing/unpriced options get an explicit warning and a missing listing cannot silently resolve to another product. No historical price, quantity, address, order ID or payment details are carried into the new purchase. The customer explicitly selects and adds a current option through the existing cart path; stock/delivery quote, holds and checkout remain authoritative. No automatic repurchase, bulk basket restoration, cart overwrite, stock reservation or payment. Native detail responses are keyed to the requested product to avoid flashing unrelated catalogue data during navigation. 57 focused local tests passed, including actual native order component callbacks on both platform mocks, stale-account isolation, catalogue option contract and web/native route source checks. Hosted populated Test and physical acceptance remain pending; production unchanged.

The focused web page-script rehearsal now checks the only allowed Buy again anchor, preserves text-only untrusted product/tracking rendering, verifies explicit variant navigation and language switching, and clears the link on backgrounding. All 13 web page-script tests passed locally (70 distinct focused tests including the initial 57).


### Whole-order repeat purchasing (26 December 2026)
Continued from successful checkpoint `170b9c234010384bdaf54a3559c06562d757e78d` (isolated CI 51964591409). In addition to per-item Buy again, eligible complete India order histories now offer a whole-order review on web/iOS/Android. The existing authenticated, read-only checkout quote receives only grouped listing/variant IDs and original quantities (not old prices, order IDs, payment details or addresses). Exact response validation checks every selection and quantity, current price and subtotal; advisory stock, where enabled, is shown. Insufficient stock or missing/unpriced options block whole-order addition; no silent substitutions or skipped items. When stock is unverified, it is explicitly labelled and must be checked during the subsequent checkout review. Customers explicitly confirm a short-lived review before an all-or-none merge into their existing **local preview cart**, adding quantities and preserving unrelated selections. Existing cart and order limit (50 distinct selections, 99 per selection) are enforced without silent clamping. Truncated, ineligible or oversized histories fall back to individual Buy again. Sign-in is rechecked at review and confirmation; stale responses, duplicate taps and background/account changes cannot trigger a new merge. No payment, stock reservation, saved account-cart mutation or automatic repurchase. A successful added message is shown only after the local merge/storage succeeds. The current account checkout workflow remains authoritative for the combined cart. 80 distinct focused automated tests passed across the first and additional UI checks; hosted signed-in/physical acceptance and production release remain pending.


### Seller stock-health and low-stock thresholds (26 December 2026)
Continued from the whole-order repurchase checkpoint `c68030275bfcc331bef0152787ae21a9549729e0` and successful isolated CI 51965816411. A separate paged stock-health workspace shows recorded inventory for active product variants and stock locations, using **unreserved = on hand − reserved**. Out of stock is always flagged; low stock uses an explicitly configured per-row threshold, rather than imposing an arbitrary default. The All recorded stock view allows threshold changes (0–10,000,000 units, blank clears). Only active owner/admin/fulfilment-manager roles in active, non-archived businesses are admitted; the private RPC rechecks product/business/membership before locking and comparing the stock revision and previous threshold. Changes update only threshold metadata and revision, not quantities, reservations or inventory movement; a private audit event records the previous/new threshold, actor and revision. Attention and all views use bounded, ID-based keyset paging (25 rows, max 100 business memberships) with supporting indexes; this is not a historical snapshot or a measured capacity claim. Inactive, archived, mismatched-tenant and unrecorded inventory is excluded; unconfigured thresholds are visible in All. Stock-health is a dashboard advisory, not a public stock promise or external notification. Default-off Test exact-origin gates `VETIT_TEST_STOCK_HEALTH` and `EXPO_PUBLIC_VETIT_TEST_STOCK_HEALTH` (verified Test revision) remain disabled until approved and rehearsed. 58 focused automated tests passed locally; the full isolated CI includes genuine PostgreSQL scope, paging, stale/concurrent threshold change, audit and quantity preservation. Hosted configuration, actual seller/device acceptance, external alerts, threshold audit retention, index build/query plan and load checks remain pending. Production and hosted database unchanged.

### Seller reviewed bulk inventory adjustment (26 December 2026)
Continued from stock-health checkpoint `d6d779691c94c1bb9a9fee5aad3d750d3917e1b5` and isolated CI 51967303115. The web stock-health page and native seller workspace allow an explicit review of changed on-hand quantities on the current page (1–25 existing rows, blank/unchanged skipped). Review shows SKU, business, location, prior/new quantity, unchanged reservations and resulting unreserved quantity. The single authenticated Test-only batch RPC calls the established locked reviewed inventory function in deterministic variant/stock ID order; duplicates, scope mismatch, invalid amounts, stale quantities/revisions and insufficient on-hand stock fail the whole transaction, including its inventory movement entries. Neither reservations nor thresholds are changed. The server advertises the native capability only when all three exact Test flags are enabled: `VETIT_TEST_STOCK_HEALTH`, `VETIT_TEST_INVENTORY_ACTIONS`, and `VETIT_TEST_BULK_STOCK` (default off). The proposed SQL requires the reviewed single-stock function first. The signed, queryless API validates complete per-row receipts; an uncertain result requires refresh and review rather than automatic replay. 63 focused local automated tests passed (including actual native component review/confirm interactions on platform mocks and authenticated API boundary). The isolated PostgreSQL CI test covers atomic rollback, scope, reservation preservation, movement entries and racing reversed batches. This is not a catalogue import, new stock-location setup, warehouse routing, or unlimited bulk workflow. Hosted migrations, flags, real seller/device acceptance, capacity and operational review remain unapproved and pending. No production or hosted database changes.

### Reviewed item-return decisions (26 December 2026)
Continued from successful reviewed bulk-stock checkpoint `834942349b987aa9fab01934ac775892aa544160` and isolated CI 51971409011. The existing staff return queue supports a separately reviewed immutable decision only for a request already referred for return validation, against exact item/order/request, requested quantity/reason and referral timestamp. Active staff authorization comes from trusted application metadata; the requester cannot decide their own request. An explicit staff confirmation and approved policy version reference are required. Approval means **arrange instructions for the specified return**, not approval of a refund, pickup or inspection; decline records a bounded policy-ineligible or previously-resolved reason with support/re-review guidance. The established item advisory lock serializes concurrent decisions; identical retries return the recorded outcome, conflicting decisions are rejected. The current recorded delivered allocation is rechecked before approving arrangement; a subsequent operational check of delivery, policy, payment and prior-return budget remains mandatory. The immutable private decision record captures actor, policy reference and time; RLS and column-level grants limit the no-login runtime, and the customer projection excludes actor and policy reference. No commerce-table privileges are added; no payment, order, fulfilment or stock changes occur. The web staff queue sees audit policy reference; web/iOS/Android buyer order details display the recorded status, including refreshed decisions over stale local request receipts (English/Hindi fallback). 80 focused local automated tests passed, including actual order page script and native component harness tests. The isolated database suite includes scope, stale review, delivery evidence, conflicting decisions and absence of monetary/stock side effects. The proposal is disposable-loopback-only and requires the existing intake SQL, existing exact Test intake gate and additional default-off `VETIT_TEST_RETURN_DECISIONS` gate. There is no automated policy determination, invented return window, refund promise, operational instructions, collection, inspection, seller settlement, execution or claim of legal compliance. Approved India terms, support appeal/correction procedures, staff-role freshness review, return/refund ledger linkage and real hosted/device/sandbox acceptance remain launch gates. Production unchanged.

### Return instructions and physical inspection evidence (26 December 2026)
Continued from successful decision checkpoint `3ea1d25b2f1209e5576e81e9eb02b400f895520a` and isolated CI 51977726050. Staff can record two immutable, ordered milestones in the existing admin return queue: (1) actual collection/drop-off instructions already issued via verified support for an approved item return, with unique internal instruction evidence reference; (2) full requested quantity physically received and inspected, with separately unique inspection evidence reference, approved inspection policy reference and bounded stock-review candidate / do-not-restock / specialist-review disposition. No instructions are sent by this code and no carrier event, pickup, delivery or inspection is independently verified; staff must attest actual evidence. Partial quantities, uncertain evidence and corrections go to support. The exact request/order/item/actor and previous milestone timestamp, approved decision, full quantity and current recorded delivery allocation are rechecked inside the existing per-item advisory lock. Identical retries return durable recorded milestones; conflicting records or reused identifiers are rejected. The private tables use the existing no-login no-BYPASSRLS runtime, RLS, foreign keys and column grants, with no update/delete or additional commerce-table privileges. The staff queue shows the evidence and policy references/disposition; the buyer gets only method, recorded milestone dates and received quantity, with clear no-refund wording on web/iOS/Android (English/Hindi). The separately default-off `VETIT_TEST_RETURN_PROGRESS` requires exact Test origin, enabled intake and decision flags, and the guarded disposable-loopback proposal after the earlier two. 85 focused local automated tests passed, including page rendering and both native component simulations. The isolated database suite includes approval/inspections in sequence, role isolation, stale evidence, conflicting concurrent writes, unique evidence references and absence of money/stock changes. Actual secure delivery of instructions, carrier/warehouse operations, approved inspection policies and independent return/refund/settlement ledger execution, hosted Test, physical and production acceptance remain pending.

### Sensitive-item return screening and automatic refund preflight (26 December 2026)
Continued from `bcb3b911b335fe7161f513baa9d9e9abad7f56a7` and successful isolated CI 51978723557. Owner approved exception-based automation and identification of items unsuitable for routine returns. The shared exact-slug category screening uses consumable (pet food, feed, treats, supplements), health/hygiene/special-handling, ordinary-category candidate, and unclassified/mixed signals. It never infers safety from a seller title, labels sensitive goods universally non-returnable, or automatically rejects defective/wrong/misdescribed claims; product-level reviewed policy and remedy handling are required. Test-only product-detail advisories on web/iOS/Android and a separately guarded staff queue show the category review lane (current category is NOT the terms accepted at purchase). The staff-only SQL uses exact order-item/listing/business/category joins, least-privilege scoped reads and no commerce writes; no buyer payload includes the current staff category signal. `VETIT_TEST_RETURN_SAFETY` and `EXPO_PUBLIC_VETIT_TEST_RETURN_SAFETY` remain default off, with exact Test project and verified native revision. The staff safety extension is disposable-loopback-only after the progress proposal.
The existing locked disposable payment return adapter now offers a **read-only routine candidate preflight** using only exact order/item/request identifiers and a trusted locked evidence reader; missing reader fails closed. The existing capture/order/fulfilment/stock ledger validation and budget are reused. No client-supplied claim, amount, policy or risk flag may be used; the synthetic rehearsal supplies explicit trusted evidence. The candidate requires an immutable, checkout-accepted, exact variant/business/line India policy snapshot, approved ordinary nonregulated product classification and explicit automation limit, matching current SKU review and enabled policy, eligibility and timing, exact verified physical inspection/reason, fresh clear risk evidence and aggregate allowance, full merchandise-only amount within captured/remaining-delivered/refund budget and current limit. Sensitive, consumable, mixed or unknown categories, specialist review, changed policy, inconsistent evidence, other/unclear claims, split-delivery timing, prior request/refund, risk or limits route to manual review. A candidate preview never reserves budget, executes a refund, moves stock, or guarantees entitlement. The future worker must recompute with real locked authority and atomically reserve the existing ledger before any verified provider operation. No real snapshot source, admin approved per-SKU policy/threshold registry, risk worker, carrier/warehouse verification, cancellation automation or provider execution has been activated. 98 focused local tests passed; the full isolated rehearsal includes actual PostgreSQL candidate/blocked-sensitive/no-side-effects and existing returns checks. Hosted and physical acceptance, qualified terms review and approval remain launch gates. Production unchanged.

### Exact-variant return-policy candidate registry (26 December 2026)
Continued from e1e4cfe. The default-off `VETIT_TEST_RETURN_POLICY_REGISTRY` workspace at /admin/return-policies is restricted to trusted non-anonymous administrator sessions against the exact Test endpoint. The disposable-only proposal records private append-only draft and independent approval/rejection records with exact variant, seller, listing, category, India market and catalogue revision evidence; per-variant serialisation, expected revision and scope token reject stale/conflicting mutations. A later catalogue change or new draft makes the prior review non-current; no approval is inherited by another SKU. No window, refund limit, actual terms or release date is assumed. Change-of-mind automation is a **candidate only**, explicitly off by default; only approved ordinary-category/ordinary-classification candidates with an explicit bounded window and cap may propose it, and only for change-of-mind. Sensitive/restricted/unclassified goods route to support/specialist review; explicitly sealed-only consumable candidates remain manual. Product-problem reports remain available regardless of this registry. Independent policy review requires a second authorised administrator and a qualified policy reference; a reference is an attestation, not verification of the governing documents. This implementation does not publish, activate, return, restock, charge, or refund anything and does not yet capture terms accepted at checkout. Before using any policy in a purchase, complete the authoritative purchase-time acceptance snapshot and immutable storage, actual qualified legal and safety approval, latest catalogue/evidence verification under the financial lock and a separate controlled activation flow. The initial planning interface loads an exact variant UUID; catalogue lookup and scalable policy administration remain follow-up work. No hosted database or production change.

### Purchase-time return policy acceptance (26 December 2026)
Continued from b60d283 and successful isolated CI 51995982944. The **disposable payment commerce rehearsal only** now includes a server-owned all-line India/INR return policy manifest. A configured trusted release reader has to return exact locked catalogue/variant/seller scope, separately released Test terms (not an approved draft), qualified policy, review, release and scope references, explicit terms and digest of the actual plain-text disclosure. The manifest is bound to the authenticated buyer, hold, reviewed payable checkout digest, expiry and exact quantities/prices. Review returns the exact displayed text, no defaults. Explicit acceptance re-resolves the release and rejects a mismatched digest; same acceptance retries preserve its original database timestamp. Once accepted, stale terms require a new checkout before payment preparation. The new gated payment intent and binding integration rechecks current terms before binding, and the immutable binding carries the accepted digest. The paid-order transaction links every exact order item to that historical acceptance; after binding a later release withdrawal does not rewrite accepted terms or prevent otherwise valid paid-order confirmation. Missing or invalid accepted evidence fails closed; no fabricated retroactive terms for legacy orders. The read-only routine refund preview now reads the private purchase link/manifest rather than trusting a policy object returned by the inspection/risk reader; changed current SKU review or sensitive evidence still blocks automation.
The new private RLS-enabled scratch tables have no client grants and immutable triggers; acceptance must precede the payment intent, and DB linkage validates the exact hold and order item. The combined rehearsal uses a separately labelled synthetic release table and fixtures; no actual release is approved and no actual policy text, window or caps have been selected by the owner. Legacy sandbox flows without accepted evidence remain available for existing recovery tests and cannot qualify for routine automation. The integration requires a trusted authenticated server caller and explicit configuration; no hosted route or web/iOS/Android consent UI is live. Follow-up: owner/qualified review and authoritative versioned release/withdrawal plumbing from the exact-variant registry, shared verified checkout consent presentation and endpoint, complete terms/locales and Test acceptance across devices, production-safe schema/RLS with narrow worker role, real risk/inspection and provider/refund ledger reservation. No hosted DB, payment provider or production changes.

### Exact disclosure release and customer preview (26 December 2026)
Continued from 5cf5ff9 and successful isolated CI 52002805392. The separately default-off `VETIT_TEST_RETURN_POLICY_RELEASES` candidate adds the admin exact-text release workspace, append-only release staging, independent release/reject attestation, withdrawal and exact current catalogue verification. Staging requires a current independently approved policy candidate and eligible published SKU in India. It records the exact English (India) plain text supplied from a reviewed document, SHA-256 digest and document reference; no policy terms were selected on the owner's behalf. A different administrator with trusted `app_metadata.vetit_policy_release` must approve that exact digest and reference. The existing per-variant lock and revision/scope checks protect concurrent or stale edits; supersession, rejection, changed catalogue, inactive seller/market or withdrawal withhold the preview rather than falling back to old wording. Withdrawal is available even after catalogue changes; all historic release records remain private, with no update/delete grant.
A distinct no-login read-only RLS runtime exposes only current exact published listing/variant disclosure text, locale, release ID, policy revision and digest through the authenticated bounded preview RPC; no seller/admin identities, internal refund limits, private drafts or unpublished text. The existing authenticated current-price quote API includes the optional preview for exact variants only on the Test endpoint. Web/iOS/Android use the same fail-closed response normalization and render plain text, explicitly labelled Test preview; missing/unavailable releases prompt product-specific review and retain support. An actual checkout still requires full reviewed payable charges and the immutable accepted-manifest flow from the prior scratch rehearsal; no acceptance is claimed or button provided on a subtotal-only quote. The release registry and payment rehearsal are separate disposable databases; connecting the real locked release reader, authenticated payable acceptance API and shared consent UI (including qualified language versions) remains pending. No release claim granted, hosted schema applied, published business terms or financial/provider action taken. Initial admin form requires exact variant ID; SKU search and release history pagination remain follow-up.

### Combined released-policy / payable acceptance rehearsal (26 December 2026)

Continued from b367409. In the fresh loopback payment rehearsal, use the actual immutable candidate/review/release/withdrawal proposals, not the former mutable synthetic release table. The registry's original marketplace-database guard remains; the only additional permitted target is the exact disposable combined payment database with its private compatibility marker. Candidate author and independent release reviewer use synthetic identities and the real staff RPCs; the actual text, policy choices and amounts remain test fixtures. The private reader locks variants in stable order with the registry's advisory lock, checks exact active catalogue/price and scope, independent approval and latest nonwithdrawn release, and refuses missing/stale/partial results. The immutable manifest now includes exact release identity, independent release approval, text digest, locale, title/SKU and the complete reviewed subtotal, delivery, tax and payable total. Automatic refund preview also requires the same exact currently released scope and disclosure; a superseding release of the same policy revision routes to manual review rather than retroactively changing purchased terms.

A default-off, unmounted disposable payable-policy handler and shared client data contract require a verified nonanonymous customer, matching expected account, same-origin cookie or verified native bearer, bounded explicit review/accept command and exact checkout/manifest digests. It returns only customer-visible line identity, quantities, final amounts and released text; an acceptance must be durably re-read before reporting success. The combined rehearsal exercises the handler with synthetic verified identity, stale release, duplicate submissions, post-acceptance supersession and sensitive withdrawal after binding. No real policy selected, hosted route mounted, actual hosted identity integration or native/web consent screen enabled, payment/refund triggered, release published to customers, or production database changed. Next: wire approved final charges and real server authentication into guarded Test routes, web/Android/iPhone consent UX and physical acceptance, then narrow hosted worker grants and review/approve business policy terms.

### Shared payable-policy consent client (27 December 2026)
Continued from recovered checkpoint `75fe33888055ae86f7b025bd4f469ac0139c3f07`, whose isolated commerce CI 52055727119 passed, including the real PostgreSQL combined registry, acceptance and payment rehearsal. This step adds one platform-independent, typed, default-off client transport and controller for the future web and native payable-policy consent screen. It accepts only an explicitly configured matching non-production Test origin, binds cookie/browser or bearer/native requests to the expected verified account and hold, checks the full reviewed payable amount, released wording and exact acceptance digests, and requires an explicit acceptance action. Account changes, expiry, aborted/background context, changed terms, inconsistent readback and uncertain writes clear the review; an uncertain result requires a fresh explicit read and cannot automatically repeat an acceptance. Five focused tests passed, including actual Request/Response round-trips through the disposable handler for cookie and bearer clients, no duplicate writes, changed terms and corrupt results, and clear/timeout handling. No mounted route, native/web checkout activation, real customer data, financial action or production changes. Next: approved charge authority, server authentication and route provisioning, actual shared screen wiring with session/cart/destination invalidation and physical-device acceptance.

### Shared web and native payable review panels (27 December 2026)
Continued from `7712ab94b06d6c67a5c997db3adaad77489a329b`, whose isolated commerce CI 52056045055 passed. Added a shared amount/terms presentation model, browser DOM host and native React Native panel (same component for iOS/Android). They render only an explicitly enabled verified payable hold context, display item prices, exact released English (India) terms as plain text, policy revision, subtotal, delivery, additional tax and final payable total, with explicit acceptance and durable-result status (English/Hindi UI labels; released wording is not translated). Account, cart, delivery revision, hold, background/pagehide, expiry or uncertain acceptance invalidates the previous display; detached controls cannot submit the old review. No charge, payment, order or external refund action is included. Five focused offline browser/native component tests passed, alongside a focused TypeScript check. The panels are intentionally not mounted on quote-only checkout; admission requires authoritative reviewed charge generation, authenticated guarded server route, verified session and hold context, and real-device acceptance. No hosted schema, flags, policy publication, payment activation or production deployment.

### Authoritative payable charge review (27 December 2026)
Continued from `5e0965195ace34559eaa818b5cadf87f2fdffba8`, whose isolated commerce CI 52057077310 passed. Added a private, loopback disposable-Test charge authority that replaces direct reviewed-charge fixture inserts in the combined payment rehearsal. It binds a verified buyer, active hold, saved India delivery address and exact address revision under locks; sends only the minimised digest-bound charge request to a server-configured trusted calculator outside the transaction; bounds calculator wait; and re-locks/rechecks the complete request before writing the final reviewed charge snapshot. Existing exact reviews are reused; different or expired scope, incomplete/unserviceable charges and unconfirmed outcomes fail closed. The new disposable SQL makes reviewed charges immutable with active unpaid hold, buyer and address checks, foreign key, RLS and no public grant. The combined PostgreSQL test now exercises concurrent exact review, single record, private access and immutable writes before the existing policy acceptance and payment paths. Seven focused local tests and fixture guards passed; actual PostgreSQL CI pending. Only synthetic rates and the isolated Test DB are used; no real tariff, qualified tax policy, carrier quote, hosted schema, mounted route, payment, deployment or customer-facing activation. An approved charge calculator and authenticated guarded route composition remain prerequisites to mounting the shared checkout panels.

### Guarded payable checkout preparation and consent routing (27 December 2026)
Continued from `4f0ffab937708c0ac82c1c22528324398aa43dcb`, whose isolated commerce CI 52059266930 passed including the new charge-authority PostgreSQL path. A default-off disposable loopback Request router now joins exact saved-address/hold charge preparation and the locked policy registry/acceptance backend. A verified nonanonymous buyer (expected-account cookie or native bearer request) submits only hold ID and the saved address ID/revision. A prepared context is issued only if the authoritative complete charges and currently released policy manifest/digests, expiry and exact line wording agree; it contains just the opaque manifest revision, hold and expiry, not private addresses, seller records, internal pricing or payment credentials. Separate review and explicit acceptance remain mandatory; no payment permission is implied by preparation. The shared typed web/native client and preparation controller verify account before/after request, reject stale/malformed contexts, clear on invalidation or expiry, and do not automatically retry. The combined isolated PostgreSQL rehearsal now uses real Request routing to record charges, reject unreleased policy, prepare the shared context after release and proceed through separate review/accept and existing payment-intent gates with synthetic rates and identities. Six focused tests, declaration typecheck and fixture guards passed; combined SQL CI pending. Only a loopback disposable Test router exists: no hosted Astro endpoint, real Supabase user auth invocation, approved calculator/tariffs, production schema, real financial/provider action or physical-device activation. Those reviewed configuration and permission boundaries remain prerequisites to mounting the checkout panels.

### One-shot accepted checkout synthetic order orchestration (27 December 2026)

Continued from `6dac657979be609e527df512eadcc0a6dc057e8d`, whose isolated commerce CI 52062142732 passed. Added a private, default-off synthetic-only order orchestrator. Its stricter intent method verifies the exact caller-displayed checkout and manifest digests under the same transaction as the authoritative payable review and current accepted policy, and returns a minimal internal order instruction only after a new committed marker. Duplicate, ambiguous and failed attempts cannot repeat provider creation; the receipt is not treated as an idempotency guarantee. A bounded synthetic creation acknowledgement must agree with a separately observed same-account Test order (amount, currency, receipt, zero paid and attempts); only a fresh independently confirmed binding can report success. Lost acknowledgements, timeouts, mismatches and binding errors require recovery. The combined rehearsal now exercises wrong manifest rejection and concurrent creation through the actual locked registry/acceptance, marker and binding path, using only an in-memory synthetic provider. Seven new focused tests and eight existing modified-adapter regression tests passed locally, plus the fixture guard (no SQL locally); isolated PostgreSQL CI pending. No browser or native payment session, external gateway request, production data, deployment, actual financial operation or hosted route is enabled. Next: finish guarded recovery/approval reconciliation and authenticated Test-only checkout composition before mounting the shared web/iOS/Android payment UX.

### Read-only checkout confirmation and recovery status (27 December 2026)

Continued from `96bd9882856be51ffa935cd2175ad9c96be34088`, whose isolated commerce CI 52064880543 passed. Added a default-off, loopback disposable-only checkout-attempt projection for the gap before a normal order exists. An exact verified buyer and hold are required; a single read-only transaction observes the durable local intent, matching Test binding/capture/receipt, consumed order, expiry review and completed recovery resolution, returning only five coarse status values and the customer's hold reference. Unknown/foreign holds are indistinguishable; provider references, amounts, recovery reasons and staff data are not exposed. No status authorizes retry, new checkout, payment, refund or stock changes, including absence of a recorded intent. The separate guarded Request route and typed shared web/iOS/Android transport use verified account checks before/after the read, exact Test origin, bounded wait, no caching, no automatic poll/retry and fail closed on abort or changed account. Five new focused tests and six existing changed-router regression tests passed locally; fixture guards passed without running SQL locally. The combined PostgreSQL rehearsal now checks capture-without-order, actual durable order, foreign buyer, no intent, unknown creation and both bound/unconfirmed completed refund recovery states. New CI pending. No hosted route or UI mounting, real identity/provider requests, hosted database mutation, policy publication, payment or deployment. Next: present these coarse recovery states in the shared guarded checkout UI and complete the remaining authenticated Test composition and approval gates.

### Shared customer checkout recovery display (27 December 2026)

Continued from `436a94f4852a7bd667279923979aff83d8069fb4`, whose isolated commerce CI 52065180573 passed, including the actual PostgreSQL checkout-attempt projection. Added unmounted browser and React Native (iOS/Android) checkout recovery components and typed shared controller. A trusted Test host must supply the exact verified account/attempt context, separate from the current cart; expiry does not prevent checking an old attempt. A customer can explicitly check the current durable status; no automatic polling, payment, checkout creation or refund action is included. All five states, including not-recorded and recovery-resolved, display conservative wording; neither an absent marker nor recorded recovery guarantees money was not taken or has arrived at the bank. English/Hindi UI copy, accessible status announcements, one read at a time, account/context/background invalidation and stale response rejection are included. Six new focused web/native component/controller tests passed locally; full CI pending. The panels remain unmounted until authenticated guarded Test checkout host integration, real provider/approval configuration and physical acceptance. No production, hosted database, gateway call or financial action.

### India multilingual checkout launch requirement (27 December 2026)

Continued from `7099b7b15393ca18a4ac4cbf967051b3e77943b0`, whose isolated CI 52069291071 passed. Owner reconfirmed all 22 scheduled languages plus English across web/iOS/Android, not Hindi-only. Registry inclusion does not mean translated UI. Added a per-surface checkout language resolver and explicit 23-language review inventory for checkout consent, recovery and separately released legal wording. The existing English/Hindi interfaces now resolve region tags (e.g. hi-IN), clearly announce English fallback and set the actual rendered language/direction; the released policy terms remain English (India), unmodified. Added complete initial recovery-copy drafts (all 12 strings) for Tamil, Telugu, Kannada, Malayalam, Bengali, Gujarati, Marathi, Punjabi (Gurmukhi), Urdu (Arabic script) and Nepali. These are unreviewed linguistic candidates, NOT available to customers, and structural checks are not linguistic certification. Eleven scheduled languages still require recovery drafts: Assamese, Bodo, Dogri, Kashmiri, Konkani, Maithili, Manipuri, Odia, Sanskrit, Santali and Sindhi. Twenty-one require consent-copy drafts beyond English/Hindi. Other product, account, seller/provider, admin, notification and service surfaces require their own coverage and linguistic review plus device/script checks, including RTL and font support. No translation of accepted policy text may be fabricated at runtime; each released legal version requires separate qualified review and exact digest/locale linkage before acceptance. The new inventory is a progress measure, not a launch approval or proof that existing copy has undergone independent language review. Three new locale tests and eleven modified-panel regressions passed plus focused strict TypeScript checks. Full CI pending; no hosted or production changes.

### Checkout language review handoff and additional regional drafts (27 December 2026)

Continued from `0a65070d2bea0eb9d7e218dd421dce692149e935`, whose isolated CI 52074781328 passed. Added five complete initial recovery-screen candidates for Assamese, Odia, Maithili, Sanskrit and Sindhi (Arabic script). Fifteen scheduled languages now have recovery draft copy (12 strings each), English/Hindi have existing interface copy, and six remain without drafts (Bodo, Dogri, Kashmiri, Konkani, Manipuri, Santali). Candidates remain inactive and require competent linguistic review; script selection, specialist vocabulary and right-to-left rendering must be verified. Added a read-only local translator handoff command, for example `node scripts/export-checkout-language-review.mjs sat`, for every one of the 23 language codes. It exports the exact current English recovery and consent UI source strings, per-string and per-surface SHA-256 revision identifiers, candidate or explicit null, suggested script and direction, and essential payment warning meanings that must survive translation. It deliberately excludes legal disclosure text, customer data and network translation. No file is treated as approved merely because it exists; approval/release and device acceptance remain necessary. Consent UI drafts outside English/Hindi remain outstanding, as do other surfaces and qualified legal releases. Four focused inventory/export tests passed locally (including all 23 packet builds); previous surface tests were not repeated because only source export functions were added to the existing panels. Full CI pending. No payment, production, hosted DB or customer-facing activation changes.

### Checkout consent translation candidates and stale-source protection (27 December 2026)

Continued from `a3f89511e75edf5291c26c96f8e95a84e5eacfaf`, whose isolated CI 52075241661 passed. Created complete initial drafts of all 23 checkout consent UI strings for Tamil, Telugu, Kannada, Malayalam, Bengali, Gujarati, Marathi and Urdu (Arabic script), including final charges, test-only notice, policy acceptance, no-payment wording, stale/uncertain acceptance and current review instructions. These are linguistic candidates only; they are not legal disclosures, customer-visible or approved. English/Hindi remain existing UI copy. The inventory and review export now include consent candidates, leaving 13 scheduled consent languages without drafts. Recovery coverage remains 15 drafts, two existing languages and six missing. Both draft catalogues now pin the exact current English source revision SHA-256. If the English source or candidate key coverage changes, the offline export explicitly marks the draft stale and withholds its values from current review (prior drafts remain preserved in source). This prevents a translation drafted for older financial wording from silently being represented as a current candidate. Six focused inventory, review export and source-drift tests passed (all 23 language packet builds). Customer runtime was unchanged, so prior component tests were not rerun locally. Full CI pending. No payment, policy release, hosted DB, production deployment or translation activation. Remaining regional drafts and independent language/script/device validation are required across every launch surface.

### Disposable authenticated checkout host composition (27 December 2026)

Continued from `4f255467666ff4fd1a7324f6ee9d326c30be622b`, whose isolated CI 52075667914 passed. Consolidated the existing locked checkout/catalogue readers, charge authority, exact approved-policy acceptance reader and owner-scoped recovery projection into a single explicit, default-off loopback disposable Test host. The host requires the precise Test Supabase origin, scratch database, server secret, synthetic-only calculator and trusted request verification; no provider-order action is exposed. The identity adapter rejects missing/malformed/mixed bearer-cookie credentials, anonymous users, account mismatch and provider outages, returning only the verified nonanonymous user ID to checkout. A request-scoped Astro bridge connects the host to the existing Supabase Auth getUser verifier for browser cookies/native bearer tokens; it is not mounted in hosted routes or the device API allowlist. The combined actual PostgreSQL rehearsal now uses the new host for charge preparation and consent through cookie and native bearer paths with synthetic verification; direct worker tests still use the underlying services. Four focused new host tests passed plus fixture guards (no SQL executed locally); full PostgreSQL CI pending. The Astro bridge was not independently executed against hosted Auth or physically tested; no actual Supabase Auth calls, hosted route, schema permissions, external provider action, or money movement. Real approved charge configuration, role grants and verified test-device host acceptance remain launch gates. All multilingual drafts and their remaining review/coverage requirements are preserved.

### Prepared checkout review flow composition (27 December 2026)

Continued from `7596033a3e5fc8f029249a162dd8a7fa7a258289`, whose full isolated commerce CI 52081116104 passed, including the combined PostgreSQL rehearsal. Added a shared default-off Test checkout flow requiring verified owner, exact hold, saved delivery address revision and cart revision before explicit charge preparation. The resulting manifest digest and expiry bind the subsequent policy review and explicit acceptance; mismatched or expired terms fail closed. The browser and React Native shells compose the existing consent and read-only recovery panels and clear stale preparation and review state on account, context, session or lifecycle changes. Recovery remains independent of payable hold expiry. Four new focused flow integration tests and ten affected policy-client/panel regression tests passed, alongside a focused strict TypeScript check. Full CI pending. The shells remain unmounted on quote-only web/native checkout until trusted live Test host, hold/address context, approved charge configuration and device verification are provided. No automatic payment, policy approval, hosted schema changes, production deployment or translation activation. All outstanding language drafts and independent linguistic review gates remain intact.

### Verified basket, stock hold and delivery admission (27 December 2026)

Continued from `a031697619e827c3d63e8e92234493ea193f551d`, whose isolated commerce CI 52083774608 passed. Added a shared explicit read-only admission controller that refuses anything other than the configured Test Supabase and matching nonproduction API origin. It re-reads the exact owner-bound hold through the existing hold status API, matches all listing/variant/quantity selections to the current cart, checks that the hold is active and unexpired, re-reads the saved India address via the owner-bound address-book API, verifies the exact selected address revision and rechecks identity before emitting a minimised context. No address content, token or client-derived charge is included in the emitted context. Changed cart/address, missing hold, account switch, timeout or lifecycle invalidation cannot admit the payable review; no automatic retry, reserve, release, acceptance or payment. Added unmounted browser and React Native admission shells that forward only verified contexts to the existing guarded checkout flow. Five new transport/controller tests and two browser/native shell wiring tests passed; focused strict TypeScript check passed. Full CI pending. Browser and native component tests are offline harness tests, not physical device acceptance. No existing route is mounted/activated, no hosted DB or production changes, no provider configuration. A trusted Test route and actual checkout controllers must still supply the current cart and address/hold input; server-side locked final-charge and policy verification remains mandatory. English/Hindi admission UI copy is provided; this additional UI surface and previous regional-language draft gaps require independent linguistic and device review before customer availability.

### Regional checkout consent candidates and complete stage inventory (27 December 2026)

Continued from `0f62da8471064f532dc0092829a35f9abe5c54f3`, whose isolated commerce CI 52087257803 passed. Added all 23 current consent UI string candidates for Punjabi (Gurmukhi), Nepali, Assamese, Odia, Maithili, Sanskrit and Sindhi (Arabic). Consent and recovery now each have existing English/Hindi UI copy, 15 regional language draft candidates, and six missing regional candidates (Bodo, Dogri, Kashmiri, Konkani, Manipuri and Santali). Drafts are not approved translations, customer-visible content or legal terms; their source hash is pinned as before. The newer verification/admission and final-charge preparation stages are now separately tracked for every one of the 23 languages, each with existing English/Hindi UI copy and 21 missing candidate languages. The version 2 local review packets export exact source keys and hashes for both added stages (seven and ten strings respectively), without any policy disclosure or private data. Browser and native shared screens explicitly state when English fallback is used; no regional drafts were activated. Seven focused inventory/export tests and seven affected admission controller/shell tests passed, plus focused strict TypeScript. Full CI pending. Independent linguistic, script/direction and device validation, further surface coverage and separately approved legal releases remain required. No hosted checkout activation, financial action, hosted DB change or production deployment.

### Parcel-specific delivery support handoff (27 December 2026)

Continued from `d912214b52809828ad23b64e7403c22f30843a97`, whose isolated commerce CI 52088687025 passed. While translation candidates remain pending final linguistic review, advanced the delivery exception requirement: the existing owner-scoped order detail now offers a parcel-specific support action for complete India order records and noncancelled parcels, only behind the existing Test support-intake gate. Web links carry only order/parcel IDs in a fragment, never tracking references or address data; the native Account navigation passes an ephemeral account-bound reference to the same in-app support workflow, clearing on departure or account switch. The buyer must explicitly verify the reference through the authenticated order API (current owner before and after, exact visible parcel, nontruncated result), then describe the issue and explicitly confirm sensitive-information review before submitting the existing general delivery support request. No automatic submission, cancellation, refund, carrier notification, delivery status change, or verified financial entitlement. The reference is customer-supplied case text, not a new structured parcel foreign key; staff still verify facts before action. Eight focused new tests cover target validation, account/lifecycle isolation, both native device profiles, native Account navigation and actual web scripts. The impacted 76-test batch gave 75 passes and one older test harness missing the new import/elements; corrected the harness and reran only that failed test successfully. Focused strict TypeScript for NativeSupport and NativeBuyerOrders passed; the broader NativeAccount check encountered unrelated missing local modules/declarations and a seller condition diagnostic, so it is not claimed clean. Full CI pending, no physical device or carrier-provider acceptance yet. English/Hindi action copy added, regional coverage remains a launch gate. No main merge, hosted database or production changes.

### Assigned staff parcel context (27 December 2026)

Continued from `895f4200bd0fe1c043d5b1e25a1215b7e7e48418`, whose isolated commerce CI 52090940809 passed. Added a read-only staff support-case context for canonical parcel references in the immutable original delivery request. Only the current assigned administrator (not the case's own customer) is eligible. A separate disposable loopback SQL proposal accepts only the case ID, independently verifies current exclusive assignment, exact India order/customer match and parcel/order match, and returns the recorded order and parcel statuses plus the matching IDs. A dedicated no-login/no-inherit/non-bypass role has column-limited read grants and row policies scoped to assigned delivery cases and their matching references. No access to address, tracking reference, money, payment, or mutation authority. The admin case page requests this only for a claimed delivery case and checks exact IDs and allowed statuses; missing, mismatched, forbidden or unavailable context does not suppress the conversation or claim physical delivery or financial entitlement. Four focused new helper/actual admin route tests and one affected existing route regression passed; strict TypeScript for the RPC contract and model, fixture guard and rehearsal syntax checks passed. Added actual PostgreSQL isolation assertions for owner scope, assignment release, wrong parcel/order, ordinary cases, denied private columns and writes. PostgreSQL execution remains pending CI (no local server used). The UI is dependent on a separately reviewed and provisioned Test RPC; hosted and production schemas unchanged. Customer web/iOS/Android parcel-reporting handoff remains unchanged; administrative view is web. Regional-language review remains a prelaunch requirement.

### Exact seller SKU stock lookup (27 December 2026)

Continued from `c4872bbca5af0aecf2286248589abc46f377f506`, whose isolated commerce CI 52100375850 passed, including the disposable PostgreSQL rehearsal. Seller stock health now supports an explicit exact, case-sensitive SKU filter across web/iOS/Android, retaining view and keyset pagination; clearing and switching account discard the prior scope. The private API validates the query and response scope, retains the unchanged unfiltered RPC contract, and calls the new read-only search RPC only for a valid filter. The disposable Test SQL proposal restricts results to active seller-owned inventory with the existing membership authorization, literal SKU comparison and bounded pagination; an index candidate supports exact lookup. No changes to write permissions or automatic stock mutations. The web threshold-save flow retains its existing return to the unfiltered view. English/Hindi copy is implemented, regional linguistic review remains outstanding. Five new focused contract/API/actual web/native tests and eight directly affected existing tests passed; focused strict TypeScript and PostgreSQL test syntax passed. Added actual PostgreSQL assertions for pagination, exact/case-sensitive and literal wildcard SKU matching, foreign/inactive inventory exclusion, malformed input and denied anonymous access. Isolated CI must execute these assertions; query-plan performance, hosted Test provisioning and physical device acceptance remain unverified. No hosted database, production deployment, main merge or external financial action.

### Regional verification and final-charge preparation candidates (27 December 2026)

Continued from `88f78d94c6f5585f1b0f7e5688633aeb810b10b6`, whose isolated commerce CI 52106311450 passed including the PostgreSQL SKU search rehearsal. Added eight draft language pairs (Tamil, Telugu, Malayalam, Kannada, Bengali, Marathi, Gujarati and Urdu in Arabic script) covering all seven checkout admission and ten final-charge preparation source strings: 136 new linguistic candidates. Each stage now has existing English/Hindi copy, eight regional draft candidates and 13 missing regional candidates. Existing recovery and consent coverage remains at two existing, 15 drafts and six missing each. The version 2 local review export now includes these candidate strings and pinned exact source hashes; changes to source invalidate stale drafts. Review instructions distinguish verifying checkout data from confirming orders or payment, preserve explicit terms acceptance and prevent interpreting charge review as payment. Eight focused language inventory/export and runtime fallback tests passed, including one new stage-candidate contract test. No customer-facing activation, translated legal disclosure, provider action, hosted schema change, main merge or production deploy. Independent local-speaker review, script/direction and physical-device checks, remaining language candidates and separate legal release approval are launch gates. Full isolated CI pending.

### Seven further regional verification and final-charge candidates (27 December 2026)

Continued from `0766a95653ea1301a6020eac386c77cd24806ca5`, whose full isolated commerce CI 52106885165 passed. Added all 17 admission/preparation strings for Punjabi (Gurmukhi), Nepali, Assamese, Odia, Maithili, Sanskrit and Sindhi (Arabic), adding 119 initial linguistic candidates. All four tracked checkout surfaces (recovery, consent, verification/admission, final-charge preparation) now have English/Hindi existing copy, 15 regional draft languages and six missing regional languages: Bodo, Dogri, Kashmiri, Konkani, Manipuri and Santali. The original exact source hashes and draft-only export are preserved. Eight directly affected review tests passed; strengthened the existing candidate contract with expected-script checks for every new and prior stage string and reran only that test successfully. No customer-visible activation, legal disclosure translation, provider credentials or financial action. Native/web review and qualified linguistic/script/direction verification remain required, particularly for the lower-resource language candidates; code tests do not certify translation accuracy. Hosted Test/production untouched and no main merge. Full isolated CI pending.

### Offline regional review return and targeted device follow-up (27 December 2026)

Continued from `ed8a24ff4dc908b2215570675598392d3e17fe17`, whose full isolated commerce CI 52115188324 passed. Added offline per-language reviewer templates and a local return validator for all 21 regional languages other than Hindi, including the six missing candidates. Validates all 52 keys against current source/notes/hashes/candidate text, explicit accept/revise/translate decisions, suggested script, metadata and bounded text; disallows stale, incomplete, duplicate or mismatched rows and implicit activation. Returned text is never written to runtime or echoed by validation. A structurally valid return is not linguistic, legal or release approval; the six missing candidates remain missing pending qualified translation, and existing English/Hindi copy requires final review separately. Four new focused validator/CLI tests plus eight affected language tests passed. Documented the targeted next physical device review (estimated 30–45 minutes once revision-matched Test, OTP and approved fixtures are ready), without redoing prior smoke tests or requesting fresh OTPs while blocked. No hosted Test deployment/configuration, credential request, live financial action, main merge or production change. Full isolated CI pending.

### Explicit saved-account basket restore (27 December 2026)

Continued from `21163d18b5ce57d0d07ed4611d8826480f7933ab`, whose isolated commerce CI 52124599085 passed. Web/iOS/Android saved account baskets now expose an explicit reviewed restore under the existing Test-only saved-cart action gate. The customer sees saved quantities and current quoted unit prices, confirms separately, and the shared workspace rechecks authenticated account, saved cart/row IDs/revisions/quantities and exact quote scope/current prices/advisory stock before touching local cart. A changed or unavailable quote, explicitly insufficient stock, stale identity, malformed/over-capacity local cart or unavailable storage blocks copying. The merge uses max(existing quantity, saved quantity) per listing/variant, never adds the saved quantity on top or reduces an existing quantity; unrelated rows remain. Repeated restore is quantity-idempotent; current cart still needs full checkout verification, including quantities already above saved quantities. No saved server basket writes, order, payment or reservation. Browser cart display refreshes via a local event; native updates the shared preview-cart state. Six new focused tests (shared lifecycle, merge, actual native UI for both profiles and web wiring) and 20 directly affected tests passed, as did focused strict native TypeScript. CI now includes saved-cart tests on relevant changes; actual browser/physical devices, hosted Test persistence and approved feature provisioning remain pending. English/Hindi action copy; regional review still outstanding. No main merge, hosted database or production deploy.

### Native order/payment notification detail isolation (27 December 2026)

Continued from `96f35eecb29eee24cb8680a9161d185b965325c4`, whose full isolated commerce CI 52126883120 succeeded. Hardened iOS/Android order and payment notification screens to retain an independent identity and app-lifecycle subscription even while an order detail replaces the inbox. Visible inbox records and selected order references are scoped to the current session, actor, Test origin and foreground state; account switch, sign-out or background closes the detail and clears private presentation. Old controls cannot mark or open another account's reference; foreground again reloads the current account only. No API, database, notification delivery, order/payment mutation or web interface change; existing web authentication gates remain unchanged. Ran only four new targeted actual-component harness tests (order/payment on both device profiles), all passed; focused strict native TypeScript passed. Existing regression suites left to automated CI rather than repeating locally. Physical device/app-switcher acceptance remains pending; this is not OS-level screenshot blocking. No main merge, hosted database or production deployment.

### Recorded customer order summary export (27 December 2026)

Continued from `07c378371bd513cf0d1d05d1aefb1f734d491d72`, whose isolated commerce CI 52127362149 passed. Added explicit browser local text download and native iOS/Android share-sheet action for complete, owner-scoped India/INR order details. The export validates the exact historical item subtotal and recorded order amounts (integer paise), unique item IDs, supported market, bounded titles and complete detail; refuses partial/inconsistent records. The minimal plain-text summary contains only order reference, recorded date/status, product titles, quantities and recorded amounts; no addresses, tracking references, payment identifiers or payment status. It prominently states it is not a tax invoice, payment receipt, current balance or payment proof. Explicit action rechecks the verified actor and exact currently displayed detail; account changes, backgrounding, stale detail, unavailable identity or failed handoff cannot start a new export. The customer chooses where to save/share; no automatic transmission or hosted mutation. English/Hindi copy provided; separate regional review, formal seller tax invoicing/settlement and actual physical browser/share-sheet acceptance remain outstanding. Seven new targeted model/authorization/web/native tests and focused strict native TypeScript passed; prior suites left to CI. No main merge or production release.

### Staff stage-filtered returns queue (27 December 2026)

Continued from `79f47b48be4c554e7711819000e4db1d3d4c3533`, whose isolated commerce CI 52128190589 passed. Added staff web return-queue filters for awaiting initial review, support referral, awaiting policy decision, awaiting instructions, awaiting physical inspection, inspection recorded/separate follow-up and declined. The new disposable Test SQL RPC derives workflow stage from durable review/decision/arrangement/inspection evidence before bounded (25-row) oldest-first keyset pagination. Existing unfiltered read and all write paths remain unchanged. Only authenticated administrators through the existing Test gate can request filtered pages; client verifies the exact echoed stage and every row's derived stage. Pagination and refresh retain the filter; after an action, the existing confirmed redirect returns to all requests. The stage is not an eligibility determination, refund approval, stock decision, or case closure; current category and delivery uncertainty warnings remain. Two new targeted model/actual admin route tests and focused strict RPC TypeScript passed, with PostgreSQL test syntax checked. Added isolated PostgreSQL assertions for all seven stages, role denial, malformed/partial cursors, exact projections and 26 same-time synthetic requests across two pages; actual database execution pending CI. Customer web/iOS/Android return intake and visibility unchanged; admin queue is web. Hosted Test provisioning, real operational acceptance and external refund execution remain pending. No main merge, hosted mutation or production change.

### Correct return-stage rehearsal fixture isolation (27 December 2026)

Isolated CI 52129013827 for `9147a8c43dc6e73321aca9bacca2de61801a6561` failed after the new filtered stage and 25+1 pagination checks had executed successfully: the 29 earlier-timestamp synthetic queue rows displaced an original fixture from the unfiltered first page, causing the existing category-change assertion to fail before restoring its category slug. The following policy test consequently saw the changed category. Corrected the disposable PostgreSQL test sequence so the original first-page and category assertions complete before adding the extra records; category restoration is in a finally block, and only the successfully seeded synthetic order and dependent test rows are cleaned in finally after the stage assertions. All pre-existing safety assertions and new stage checks retained. No runtime logic changed. Checked test syntax only; no local PostgreSQL executable available, so fresh isolated CI must verify the fix. No hosted data changes, main merge or deployment.

### Shared seller registration and pre-launch readiness (27 December 2026)

Continued from `e70362a47976522a269788ecca21af962d1e7c89`, whose isolated commerce CI 52129523669 passed. The web onboarding page now checks the same actor-scoped ownership status as the existing iOS/Android flow, rather than loading the entire dashboard and always presenting a create form. Existing owners can return to the workspace and verification application; restricted ownership is referred for administrator review, and failed reads do not offer a replacement profile. New web creation now uses the existing shared `onboard_seller_business_v2` transaction with verified owner readback and a form-bound expected user, without fallback to the legacy creation RPC. Existing profile edit route and permissions are unchanged. A recovered profile does not claim a new write. Ten focused actual route tests and two page frontmatter/state tests passed locally; full Astro rendering, actual Test migration/RLS/transaction provisioning and authenticated web/iOS/Android acceptance remain pending. No hosted change, main merge, or production deployment.

Commercial milestone clarified with the owner: private seller/partner pre-launch (working registration, verification, catalogue uploads, pricing, stock and dashboards; restricted buyer ordering) precedes a coordinated nationwide public launch, with outreach to major metros and state capitals in parallel, then suburban/rural expansion. These are release readiness targets, not a claim that seller access is live. No launch date, seller invitations, public catalogue exposure or production activation has been approved. Verify signed-in seller onboarding, draft visibility, moderation, product images, inventory, seller terms and payment/settlement readiness before inviting sellers; review translation and physical-device acceptance at the appropriate release gates.


### First product draft and commercial introductory offer (27 December 2026)

Continued from `9cb7fb9197701d0561bbeaca9da813d2140b89ad`, whose isolated commerce workflow 52131626669 succeeded. Seller dashboard now derives catalogue-capable IDs from the scoped active memberships and active business records, shows first-draft links for eligible businesses rather than the first arbitrary business, and provides a role-access explanation when no eligible business exists. Existing owners are directed to profile and verification rather than an additional profile invitation. iOS/Android distinguish a genuinely empty catalogue from a filtered result, with English/Hindi first-draft guidance; the existing native reviewed draft creation and website photo handoff remain unchanged. This is presentation only: server/RLS write authority is unchanged. Three focused tests passed (dashboard helper and actual native component on both device profiles); full Astro rendering, actual hosted seller flows, native photo handoff and physical device acceptance remain pending. No production deployment, main merge, hosted mutation or financial action.

Recovered commercial decision from the 26 December 2026 owner discussion: first 90 days after public launch, free registration for customers and sellers, free listings/profiles, 0% Vetit commission, no mandatory subscriptions; customers still pay for goods, services and delivery. Future proposals only, not approved or active: essential products 3–5%, accessories 5–8%, grooming/boarding/daycare 5–10%, optional seller subscription INR 299–999/month, veterinary bookings free initially, optional sponsored listings. Payment gateway fees and taxes are separate; provider promotion, eligibility, limits, exclusions and fee allocation must be verified before a commitment. No launch date has been confirmed. Do not start the 90-day clock at private seller onboarding or enable charges automatically on expiry; final fee schedule, seller terms, payment/settlement calculations and any paid option require review and explicit approval. No billing rules or fee configuration were changed.

### Explicit business selection for new seller drafts (27 December 2026)

Continued from `a6592bda36a4594bf2918e1f8bb87b3818a8df54`, whose isolated commerce workflow 52132749212 succeeded. The protected web new-product route now uses the same active catalogue-capable business set as the seller dashboard; a malformed, duplicate, foreign, inactive or no-longer-authorised business link is rejected without silently substituting another business. Sellers with multiple eligible businesses must choose explicitly, while a sole eligible business can be selected automatically. The resulting form receives only the chosen business, and a valid deep link is preserved through the login redirect (authorization is rechecked on return). Taxonomy is loaded only for a current selection; auth/read failure returns unavailable. Private no-store and Vary response headers added. Native already selects an eligible business before opening the editor; no native mutation, shared write authorization, fees or database changes. Three focused actual frontmatter tests passed covering business selection, stale/ambiguous links, auth redirect, access and taxonomy failure. Full Astro rendering, authenticated hosted Test and actual device/browser acceptance remain pending. No main merge or production deployment.

### Service directory research and conversion foundation (27 December 2026)

Continued from `0a4d8b4b8cb588d520b4fe27c9eef617208fb9a7`, whose isolated commerce workflow 52134414050 succeeded. Owner agreed the free contact-only directory → claimed business → independently verified provider → configured bookings and future approved revenue strategy, retaining the agreed 90-day free introductory offer and separate post-offer approval. Added offline, bounded candidate preparation with provenance, India market/canonical research locations, public business contact attestation, explicit reuse annotation, conservative duplicate clues and exclusive-create private review output. Strict allowlist rejects price, verification, publication and booking controls; every accepted candidate is still research-only, unpublished, unverified and not bookable. Four focused model/CLI tests passed with synthetic data. See `docs/service-directory-development.md` for input schema, offline command and remaining release gates. This is a private preparation foundation, not the admin registry, claim flow, public directory, analytics or booking integration. Existing verified-only provider discovery and hosted schemas remain unchanged. No real contact records imported, stored in GitHub, published or contacted. No production deploy or main merge.

### Offline service directory review handoff (27 December 2026)

Continued from `ea886c43511a66411e8d3de5a2f91d26d11c68e5`; the prior offline-only commit had no triggered commerce workflow, and its four focused candidate tests passed. Added exact-batch and row-fingerprinted private reviewer templates and return validation. Every row requires an explicit intake/hold/exclude decision, note, duplicate disposition and review checks. Only rows with all source/contact/current/location checks, non-discovery source and reviewed reuse annotation can be marked ready for staff intake; unresolved duplicate rows cannot advance. Validates the full prepared projection against the original normalization and requires exact snapshots, order and dates. The exclusive-create receipt remains private, omits contact fields, and always marks publication, booking and ownership verification unapproved. Four new synthetic model/CLI tests passed. This is offline reviewer handoff, not authenticated admin review, a durable registry, public directory, legal approval, actual claim verification or booking integration. No real business data was ingested, no contact/outreach, hosted schema change, main merge or deployment.

### Private staff intake database foundation (27 December 2026)

Continued from `a87f9649c1e2a05b660cc06a594fd78ab9aa7506` (four targeted offline review tests passed). Added unapplied loopback-guarded private-schema directory intake SQL with explicit admin app-metadata and expected actor, no-login writer with SELECT/INSERT only, RLS, exact input field allowlist, immutable same-request replay, and duplicate/conflicting row rejection. Public invoker wrappers reach only limited private routines; no provider/profile, claim, publication, booking, fee or payment write exists. Added dedicated branch-only GitHub workflow running directory tests and separate disposable PostgreSQL rehearsal; unlike broad commerce workflow this only triggers on directory changes. SQL and permissions execution pending CI (no local PostgreSQL). No admin UI, authenticated application integration, actual publication, provider contacts or live data changes; prior marketplace, seller, language, payment and mobile acceptance gates remain. No main merge or deployment.

### Separate introductory offer preview from pricing drafts (28 December 2026)

Continued from `e0e553dd22235b44a1bad3c7f802ba3ec6169394`, whose isolated directory and commerce workflows 52268902827 and 52268902802 passed. Added a private, Test-gated, read-only admin preview of the agreed 90-calendar-day introductory offer, counting the hypothetical Indian public launch date as day 1 and displaying day 90 inclusive and the day-91 review date. No date is stored or approved, and seller onboarding never starts the clock. Draft duration and price proposals remain non-binding; the preview has no billing, booking, payment, database-write or activation path and rejects duplicate or unexpected parameters. Four focused tests passed locally (date boundaries, input validation, no-write contract and actual admin route authorization/method handling); full Astro rendering and fresh isolated CI pending. Shared web/iOS/Android pricing and booking behaviour unchanged. No owner launch date or later prices approved, no hosted mutation, main merge or production deployment.

### Seller catalogue work queues (28 December 2026)

Continued from `9f4b53e2e00cf5764872b24e0e25099869a987a5`, whose directory and payment-commerce isolated workflows 52278160361 and 52278160252 passed. The shared seller catalogue filter now supports a combined draft/rejected queue, and the web and native seller workspaces expose counts and quick filters for drafts/changes requested and awaiting review, maintaining current business and search selection. The counts reflect loaded results, not full database totals, stock, publication eligibility or launch readiness. Unknown statuses are excluded from the combined queue, and existing read-only, dirty-editor, moderation and server-side write/role controls remain unchanged. Added the missing TypeScript declaration for the existing scoped catalogue-business helper. Three focused tests passed locally (shared filter, actual native component, web link contract); fresh CI, browser render and actual devices remain pending. No schema change, merge or deployment.

Official company email remains a launch/outreach prerequisite. No confirmed mailbox setup was found in available project records. Proposed low-cost arrangement: one monitored domain mailbox with appropriate aliases for support, sellers, partners, privacy and accounts, subject to owner/provider approval and verified inbound/outbound delivery and role access. Verify domain email configuration without altering website hosting. Do not publish placeholder addresses or enable the directory privacy contact until an approved monitored mailbox and review process exist.

### Protect unsaved provider service drafts (28 December 2026)

Continued from `965137f0e9489c45708ae58c6237cb77cf2d7c6c`, whose isolated commerce workflow 52278906159 passed. On iOS/Android, attempting to switch listings or manually refresh a ready service editor now requires saving or explicitly discarding the current form, including an unsubmitted new service. Re-selecting the current category no longer clears chosen animals. Explicit recovery refresh after an ambiguous write remains available, and existing authentication/background clearing is preserved. The web editor registers a browser navigation warning for edited or dispatched-but-unconfirmed details and clears it only after the existing verified write receipt. This is an in-memory safeguard, not persistent draft autosave; browser warnings are best-effort, and background/account changes remain subject to the existing security clearing. Four targeted actual browser script and native component checks passed locally (including no duplicate writes and both device profiles); fresh CI and physical device/browser acceptance are pending. No new database, payment, publication or verification behavior. The owner plans to arrange an official domain mailbox/aliases within the next one to two days; no email service, DNS or hosting change has been made. No main merge or production deployment.

### Guarded initial provider setup corrections foundation (28 December 2026)

Continued from `85e5d74a0c7a13bbc7d7fa227754cda5b316c13a`, whose isolated commerce workflow 52279370132 passed. Added a forward-only, explicitly loopback-disposable proposal for an owner to preview and correct a single initial private India provider profile/location before service creation and verification. It uses the same owner/profile/business/moderation lock order as initial setup and service creation, requires the active sole owner, pending/rejected business, private draft profile with pending credentials, exact active private location, and no service history or active verification review (returned corrections/rejected cases allowed). A SHA-256 revision over the locked current profile and location rejects stale competing edits; update is atomic, limited to setup details, never changes verification, public flags, business identity, bookings, service, payments or charges. More complex, previously reviewed, multi-location and public-provider updates stay in independent staff review. Added strict shared Test feature predicate, query/command/receipt projection and exact independent-readback contract; three focused tests passed locally. The composed disposable PostgreSQL test syntax passed and now includes competing same-revision edits, denial, no-op, invalid fields, exact readback and review blocking; no local PostgreSQL executable, so actual SQL execution is pending isolated CI. HTTP route, verified actor binding, web/iOS/Android editor, actual hosted Test and physical acceptance are still pending; no feature flag has been set or route exposed. No hosted mutation, main merge or deployment.

### Provider setup correction API and web editor (28 December 2026)

Continued from `9b4a905814903f04811f3cc7499e5c77c09b3e2d`, whose isolated commerce workflow 52280258640 succeeded including the new disposable PostgreSQL provider setup corrections rehearsal. Added the exact Test-origin/server-only `VETIT_TEST_PROVIDER_SETUP_CORRECTIONS=true` opt-in (default false, not enabled), private GET/PATCH `/api/seller/provider-setup-correction` with exact target query or bounded explicit revision command, mandatory expected authenticated actor, same-origin browser mutation or verified native bearer, fresh same-account auth and independent exact readback after the one write. Ambiguous saves/readback failures lock the operation and require a current read; no automatic replay or legacy fallback. Native gateway admits only exact method/query and bearer; shared client omits native cookies, rejects production origin, checks the projected result. The eligible private provider setup page links to a separate cookie-authenticated no-store web editor, whose RPC independently rechecks eligibility, with prefilled private details, review/confirm, no enabled fallback form, best-effort navigation warning, and locked explicit refresh after confirmation/conflict/uncertainty. No published listing, credentials, service, payment or booking changes; more complex/previously verified profiles still need staff review. Five focused API/client/gateway and actual browser script tests passed locally. Fresh isolated CI, full Astro rendering, native editor and physical/hosted Test acceptance remain pending. No hosted configuration, main merge or production deploy.

### Native private provider setup correction editor (28 December 2026)

Continued from `7691711f4df078016bff3d72ac56439b48f8fd42`, whose isolated commerce and directory CI workflows 52288062210 and 52288062242 succeeded. Introduced the optional native editor for an eligible private India provider setup, with a separate default-off Expo flag requiring the exact Test Supabase origin and a full build revision. The existing owner flow exposes an eligibility-check entry only for a draft, pending credentials, pending/rejected business and a single active private location; the protected API remains the independent authority. The editor uses fixed business/location identity, verified same-account session before and after the request, strict revision-bound review and confirmation, coalesced in-flight saves, no automatic retry, and explicit refresh after success, conflict or uncertainty. Background and account changes clear private data and abort outstanding requests. English/Hindi interface; no persistent draft storage, no permission change, no publication, booking or payment action. Five new focused controller and iOS/Android component checks passed, plus four affected existing native Account and initial provider setup checks; these are simulations, not physical device runs or a full native build. Hosted Test provisioning, typed OTP, approved populated product/service fixtures, revision-matched protected website/API/native builds, browser and device acceptance remain pending. See the 28 December addendum in the [physical device acceptance record](physical-device-acceptance-2026-12-25.md). No hosted configuration, production deployment or main merge.

### Distinguish API reachability from populated validation prerequisites (28 December 2026)

Continued from `434695799370d36c05fb23616368f164e765fd93`, whose isolated commerce workflow 52289813481 passed. The existing eight-request credential-free API readiness command now reports each of the two catalogue and service sample states independently, and does not treat a healthy but empty marketplace as a populated acceptance candidate. Exit 2 indicates runtime blocked, 3 runtime healthy but missing samples, and 0 runtime plus all three public samples verified. The output explicitly leaves exact approved fixtures, protected browser, matching native build, authenticated roles and physical devices unverified. No extra network requests, credentials, deployed changes, or OTP sends. One new focused scenario-matrix test passed locally (empty, partial, populated, metadata blocked); it uses synthetic HTTP responses, not the actual hosted Test service. The earlier hosted prerequisites remain unresolved until verified. No main merge, hosted mutation or production deployment.

### Recover native sign-in after accepted OTP without another email (28 December 2026)

Continued from `9ff3b35eab6f9544534cb9ab06cdf8ab2848c505`. The native Test sign-in screen now separates accepted email OTP from independent API session verification. When the latter fails, the code and email are removed from the form and the user can retry only the session check, without another code request or replay. An explicit local sign-out must confirm before the form reopens; no private access is granted by the UI. Existing OS-protected auth, verified session host, Test scope and account lifecycle remain unchanged. English/Hindi UI; three focused actual native component simulations passed (iOS and Android retry, Hindi local sign-out failure and subsequent success). The isolated commerce workflow now includes the new checks. Hosted Test template updates and actual typed OTP/session/role acceptance, populated fixture and revision-matched device/browser gates still remain pending; no actual OTP was sent, no hosted settings or production state changed, no main merge or deployment.

### Bind existing seller business edits to the form's verified account (28 December 2026)

Continued from `514ba116cc9887c43bea6777bee57b03235b8260`. The protected browser seller dashboard now includes the same expected-account binding on existing business edits as first-time seller creation. The server rejects missing, mismatched or ambiguous actor fields before membership lookup or writes, including a stale tab submitted after switching between two accounts that both administer the same business. Same-origin, active membership, owner/admin role, active business state, permitted field allowlist, RLS and mutation confirmation remain authoritative and unchanged. The onboarding page now varies its existing private no-store response on Cookie and Authorization. No new native mutation or business type/verification changes; native creation already binds the verified actor through its separate API. One new actual route regression and two specifically affected existing tests passed locally. Full hosted/browser acceptance remains pending; no hosted data or configuration change, main merge or deployment.

### Bind web seller draft, review and photo requests to the verified form account (28 December 2026)

Continued from `4815ac892d690d06b76cb7a47b16f4831073528f`, whose isolated commerce workflow 52298427032 passed. The protected product editor now supplies the verified expected account on first draft saves, existing revision saves, submission, photo reservation and incomplete reservation cleanup. Each API refuses mismatched/missing actor before catalogue reads or mutation, while existing revision, membership, role, published-state, same-origin and storage RLS checks remain unchanged. Browser draft saves distinguish a session-change conflict from an ordinary revision conflict; no auto-retry, and no further photo uploads after detection. The browser independently checks its current authenticated user before each direct Storage upload; this is a best-effort client guard, not an atomic identity binding of the storage request. Existing Storage policies remain authoritative; no cleanup of ambiguous uploads. The private product editor now returns no-store and appropriate Vary. Native catalogue uses its separate verified actor API and existing protected handoff, unchanged. Seventeen directly affected route and synthetic browser-script tests passed locally across the four groups; the listed regression files join the existing isolated CI workflow. Real authenticated browser/upload and physical-device acceptance, hosted Test setup, and production activation remain pending. No live writes, main merge or production deployment.

### Hosted Test activation prerequisites rechecked (28 December 2026)

At `5e33151086afc49e6e02634f9c45cb8bac4a206f`, isolated commerce workflow 52299313938 passed. The actual hosted Test project is healthy but still has one unconfirmed dedicated buyer, zero active businesses, zero nonarchived product/service listings, zero listing-image objects, and all nine checked seller/provider workflow function names absent. Its seven ledger version/name pairs match the historical recorded checkpoint; payload hashes, schema fingerprint and recovery freshness remain unverified. See the [consolidated Test activation checkpoint](test-activation-checkpoint-2026-12-28.md) for the exact read-only evidence, approvals and dependency order. This is a go/no-go record, not hosted release approval. No further test email, hosted writes, configuration changes, main merge or production deployment.

### Synthetic acceptance data prepared (28 December 2026)

The [activation checkpoint](test-activation-checkpoint-2026-12-28.md#synthetic-marketplace-fixture-preparation--28-december-2026) records the seven matching hosted migration payload hashes and 15 matching frozen release file hashes, plus the synthetic fixture package and three passing offline validation tests. Actual Test publication remains blocked on fresh verified recovery evidence, activation, dedicated authorised identities, category approval and image uploads. Do not repeat already completed checks unless their inputs change or their freshness expires. No hosted writes or deployment.
