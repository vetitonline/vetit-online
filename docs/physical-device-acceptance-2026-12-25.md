# First physical-device acceptance — 25 December 2026 (proposed)
 
Use both the existing iPhone and Android phones. Start when the owner is available; allow approximately 20–30 minutes for the initial read-only pass once the Test environment is ready. This is a test plan, not a test result or a release approval.

## Before opening the apps

- Confirm the current head of `codex/development-readiness-2026-10-21`, the laptop's sync monitor and the verified D: backup. Record the commit used by the Expo bundle and the commit used by the Test API. Do not reset or overwrite local work.
- Run the existing `pnpm check:test-config` configuration check without exposing credentials. Configuration passing is not runtime verification. Confirm the device-reachable HTTPS native Test API, the isolated Supabase Test project `apfyfmokcynqiaxqvvxx`, and the approved protected website Test origin for explicit handoffs. Use the existing Test API origins and Test publishable key only; do not embed bypass secrets.
- Once the revision-aware Test API candidate has been separately built and approved for deployment, run `pnpm check:test-runtime` from the clean synced development checkout. This one-shot diagnostic checks the exact dedicated API origin, matching revision metadata and response headers, both catalogue contracts and all five representative species, service discovery, and four unsigned boundary responses. It sends no credentials or mutations and follows no redirects. A previous deployment without revision metadata is blocked, not certified. The API metadata is deployment configuration evidence, not cryptographic attestation or role acceptance. The existing cross-device Auth runbook still applies. Confirm that the build and API support the journeys being tested. If the API revision cannot be verified, perform only existing read-only smoke navigation against an independently verified Test configuration and record the mismatch; do not certify newer functionality. If isolation cannot be verified, stop.
- Start a single current Expo Test bundle using the existing approved tunnel workflow (`scripts/run-native-https-test.mjs`), then open it on both phones. In Account, the Test bundle label captures the first 12 characters of the clean checkout revision at launch. Compare with the diagnostic and laptop sync monitor; if files change while Metro is running, restart after syncing. A dirty checkout is explicitly labelled unverified. This label alone is not device acceptance. No new accounts or repeated setup are required. Do not clear device data or change Auth settings merely to make a test pass.

## Session checklist

| Journey | iPhone | Android | Evidence / expected behavior |
| --- | --- | --- | --- |
| Home | Pending | Pending | Single Vetit logo, readable images and touch targets; no duplicate branding. |
| Tabs | Pending | Pending | Home, Shop, Services, Cart and Account respond natively; browser handoffs are explicit. |
| Shop animal menu | Pending | Pending | All, Dogs, Cats, Aquarium fish, Cattle and Rabbits select and clear correctly; these exercise the five launch animal families. Try a category/subcategory and return to All. |
| Catalogue | Pending | Pending | Search and browse do not trap navigation. If approved published fixtures exist, check a product detail, photo and price; otherwise record populated-catalogue acceptance as blocked, not passed. |
| Services | Pending | Pending | Location/search and category filters are usable; if approved fixtures exist, inspect published provider details without booking. |
| Cart | Pending | Pending | A fresh empty Test cart has an understandable empty state. If already populated, record that separately. No purchase, hold or payment. |
| Account | Pending | Pending | Inspect signed-out account and back navigation. Native account sign-in/sign-out and identity isolation may be tested separately with an existing approved Test tester only after the Auth/runtime checks pass. Never capture codes, links or tokens. |
| App lifecycle | Pending | Pending | Background/foreground, return navigation, safe signed-out/private presentation and no unexpected browser redirects. |

Record the date, phone/OS, Expo bundle and API revisions, outcome (pass/fail/blocked/not run), and concise evidence for each step. Retest a failure only after identifying the cause. Use the existing Test seller/service fixtures when they have been approved; see [cross-device Auth and fixture plan](test-auth-cross-device.md). Do not create or publish fixtures during the read-only smoke. Do not perform actual orders, stock holds, provider booking mutations, charges or refunds until the required isolated database rehearsal and feature approvals are complete.

## Optional automation

The new fixture-free flow `mobile/.maestro/species-tabs-smoke.yml` uses the selected-option IDs to verify each launch animal family and the main tabs, without OTP, seller fixtures, orders or bookings. For a fresh empty Test cart, with Maestro and ADB already configured on a supported Android test device, use the existing Test tunnel URL:

```sh
maestro test -e EXPO_GO_APP_ID=host.exp.exponent -e VETIT_EXPO_URL=<existing-test-tunnel-url> mobile/.maestro/species-tabs-smoke.yml
```

For iOS automation use an appropriately configured macOS/iOS simulator environment; the physical iPhone session is manual. Existing catalogue/services flows require the corresponding live Test fixture readiness. The flow and its selectors have local contract coverage only; real device execution is pending.


## 25 December session evidence and follow-up

- Owner performed the initial physical iPhone walkthrough with screenshots of shop, services, cart and account; Android had initial shop navigation evidence, but the owner explicitly deferred repeating the remaining iPhone steps on Android today. Do not certify full Android acceptance or repeat the initial manual smoke solely to investigate these shared blockers. Exact Expo/API revisions and complete journey results remain unverified in this record.
- Native buyer authentication **blocked**. Two inbox deliveries were verified; latest was a link-only confirmation email, and the existing buyer remains unconfirmed. Fix both Test templates as specified in [the Auth runbook](test-auth-cross-device.md) before a fresh single OTP pilot. A delivery acknowledgment is not a device session.
- Populated service discovery **blocked**. A read-only aggregate on the isolated Test project found zero nonarchived service listings and zero published service listings. Empty results are expected until a dedicated verified Test provider publishes through the existing approval flow. This establishes the data blocker, not a failure of the search algorithm; neither a synthetic fixture nor actual publication has been performed.
- Regression tests distinguish loading, successful unfiltered empty, filtered empty, nearby empty, truncated and unavailable responses. Clear filters on mobile and web; never fabricate listings. Once approved fixture data exists, verify one India-based service appears unfiltered, matches its city or postcode, is absent on unrelated filters, and opens its provider profile. Booking writes remain separately gated.
- End today's physical testing. Remaining device acceptance should target the fixed Auth and populated-data journeys only once all Test setup prerequisites are satisfied. No replay of identical failed steps, no production changes.

## Targeted follow-up for the later development checkpoint

Allow approximately 30–45 minutes with the owner's two existing devices **after** prerequisites are met. No date/build is currently confirmed. Separate approval is required for Test deployment/configuration and any payment or other state-changing rehearsal. No production testing.

- **Before scheduling:** correct and verify the two Test email templates (existing buyer account, one fresh OTP pilot only); confirm Test API and native bundle revision with the existing diagnostic; make approved populated product and service fixtures and dedicated buyer/seller sessions available. Verify the individual feature gates and RPCs in Test. Do not claim that a successful disposable CI run proves hosted Test provisioning.
- **Buyer (both devices):** sign in to the intended Test identity, confirm private account/empty-state behaviour, inspect a known product and service fixture, check location filtering and native details. For available approved Test order fixtures, check parcel-specific support reference and reorder preview, without submitting a support ticket or placing an order. Verify sign-out/account-scoped content clears. Do not repeat successful initial Home/tab walkthroughs unless the revision changes those interfaces or a relevant failure occurs.
- **Seller (both devices, separate approved tester):** open private stock health, search a known exact SKU, clear it, confirm unrelated stock is absent and verify no stale results on account exit. No actual stock writes in this pass. If access or data is missing, record blocked.
- **Checkout:** inspect read-only review/status surfaces only when approved Test fixtures and the correct gate are available; do not create a hold or enter payment credentials as part of this review. Reserve payment sandbox, refunds, booking and write-path rehearsals for their own explicitly approved acceptance steps.
- **Language:** English/Hindi presentation and fallback are the only currently enabled checkout UI copy. Regional candidates are not activated. Final independently reviewed language/device acceptance is separate, including RTL, fonts, text scaling and accessibility on both target devices plus web.

Record exact revisions, role, journey and pass/fail/blocked/not-run; no screenshots containing credentials, customer addresses or tokens. Stop if isolation or identity is uncertain. No unnecessary replays of the 25 December failed OTP or empty-service steps.

## 28 December follow-up — unified browser and phone validation

The preceding provider correction API/web checkpoint `7691711f4df078016bff3d72ac56439b48f8fd42` passed isolated commerce workflow 52288062210 and directory workflow 52288062242. The subsequent native correction editor has five new focused controller/component tests passing locally, including iOS and Android component profiles, exact revision, explicit confirmation and account/background clearing. This is not an actual device run or a verified hosted Test release.

- Browser first: confirm protected website and native Test API use the intended revision, then validate corrected Test authentication, approved populated fixtures and read-only owner/role journeys. Run the consolidated device checklist only once the same prerequisites and matching native bundle are verified. Review the private provider correction screen only with a dedicated eligible Test owner/profile. Any actual correction save requires a separately approved Test write exercise; no production or real provider data.
- Owner expects to be available roughly two to two and a half hours after the 28 December discussion; this is tentative availability, not a confirmed validation slot. If Test sign-in, approved fixtures or exact builds remain blocked, do not ask the owner to replay the earlier unsuccessful steps. Browser validation can precede the 30–45 minute phone session.
- The official domain support mailbox is a separate business/outreach prerequisite, not proof of corrected Test Auth templates.

After the Test email template gate is resolved and an actual code is accepted, use the new **Retry session check** only if API session verification fails. It must not send another OTP or re-submit the original code. If deliberate local sign-out is needed, use the clear-local-sign-in option and confirm it before starting again. Do not intentionally reproduce a network failure on the owner's phone during the first successful Auth pass; the simulated regression covers that path.

## 2 January 2027 — remaining device acceptance

The latest verified code is `3476ef4c8ce558e61879f4ea55822ea2aa01c2d1`; full commerce CI `53286835258` passed, and the prior isolated product pilot `53286531268` passed. No physical-phone acceptance has been performed against that revision. The 25 December walkthrough remains historical evidence, not a pass for changed surfaces or for both devices.

**Do not repeat completed development, migrations, fixture rehearsals, or email delivery tests.** Both signup and existing-account sign-in mail actually delivered a labelled code option on 28 December; the existing dedicated buyer's email was confirmed and direct isolated Auth session independently verified. That does not prove native typed OTP, current app role, session restoration or sign-out. Do not rewrite both templates or send another email merely to reproduce delivery. Recheck only if evidence of drift or an actual new failure appears.

### Readiness gate before involving the owner

| Gate | Status at this checkpoint | Action |
|---|---|---|
| Shared revision and development CI | Verified | Reconcile the clean laptop checkout and native/API build against the chosen verified source revision; no reset or overwriting. |
| Private Test recovery | Blocked; 28 December recovery expired | Authorized operator takes a new encrypted private Test export and verifies its isolated restore using the existing recovery runbook. |
| Protected web and device-reachable Test API | Unverified for chosen revision | Obtain separate approval for exact Test deployment/configuration; run the existing one-shot configuration/runtime diagnostics. For the explicitly approved product-only pilot, use `pnpm check:test-runtime --scope=initial-products` (seven bounded requests, no service request); the default command still requires product and service samples. Do not disable Preview protection. |
| Initial fictional marketplace products | Blocked | Review the exact seven-product seller/contact, independently scoped reviewer and six missing moderation-policy proposal; after recovery, exact Test-only approval, and identity/role checks, use the existing workflows to upload and publish seven sample products. Preserve the unrelated business/two existing policies; verify real image bytes. |
| Service provider and availability | Blocked separately | Complete approved provider workflow, role/category/slot prerequisites and independent publication/readback. Do not seed fake visible data or delay the already prepared product-only pilot on this prerequisite. |
| Actual device sessions | Pending | After matching Test runtime and browser smoke, use the existing Expo bundle and accounts on both phones. Verify fresh existing-account typed OTP only when a device session actually needs it; never resend merely to reconfirm delivery. |

### Owner session (target 30–45 minutes combined, after readiness)

1. Browser first (assistant/operator): verify matching web and API runtime, approved fixture data and private role boundaries. No device setup until these are known good.
2. One matching Expo Test bundle for existing iPhone and Android. Check the revision label and same Test API on both. Avoid account recreation, unnecessary reinstall/QR loops and duplicate initial Home/tab walkthroughs. Only recheck changed interfaces or an observed problem.
3. Buyer on both: type a fresh OTP only if needed on that device, independently verify account/API role, relaunch, and verify sign-out clears private state. Use Retry session check after successful OTP if needed, not another email. Use known approved pet and livestock listings to check image, price, animal/category filters, detail and cart/checkout preview without purchase.
4. Seller on both (separate approved existing role): check owner-only onboarding/contact UI, status/readback, known SKU stock visibility if an approved stock fixture exists, and no stale/foreign data after exit. A contact save is a separately scoped Test write: if approved, perform it once against an eligible blank-contact synthetic draft, verify the receipt and readback on the second device; otherwise inspect only. Do not create duplicate businesses or deliberately overwrite an existing contact.
5. Services: when published Test fixtures exist, check exact city/PIN, category, provider details, and availability read-only. If service readiness is still blocked, complete the product-only pilot/acceptance when ready and defer only the service slice; do not repeat the product pass just for services. No booking mutation.
6. Record one outcome per role, journey, platform and revision (pass/fail/blocked/not run), without private screenshots or tokens. Revisit failures only after resolving them. Payments, refunds, actual bookings, order creation and live operations are not authorized by this checklist. Release acceptance requires the separately approved remaining scope; this session is not production launch approval.

No physical testing slot is booked. The owner can keep both phones available when notified of actual readiness; no immediate phone action is needed.

For a product-only run, read `selectedRuntimeVerified` and `selectedSamplesVerified` together with `scope: "initial-products"` and `serviceScopeIncluded: false`. The full-scope `runtimeVerified` and `populatedSamplesVerified` remain false by design; service is not verified. The selected-scope exit code 0 only means read-only runtime/sample presence; exact published IDs/photos, protected web and real device acceptance remain separate. Run the full default probe only when the separate service scope is ready, and do not repeat the product-only pilot just because service readiness remains blocked.
