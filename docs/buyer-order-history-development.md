# Buyer order-history backend batch — 15 October 2026

## Scope and resource decision

Reviewed current API routes, buyer quote/cart flow, admin entry point, existing order schemas/RLS, appointment client/worker and the appointment validation reports. Preserved all pre-existing changes. Available memory was **255 MiB**, below the established 256 MiB SQL retry threshold; the isolated D: cluster was stopped. No PostgreSQL restart/recovery, Windows/pagefile change or heavy build was attempted.

Chosen batch: a missing **read-only buyer order-history/detail backend**, reusing existing normalised tables and authenticated Supabase query infrastructure. This does not enable order creation or payment processing. No Supabase connection or migration was performed.

## Completed changes

- `src/pages/api/buyer/orders.ts`: authenticated GET route using existing verified cookie/bearer authentication. Anonymous/unavailable authentication fails closed.
- `src/lib/buyer/order-history.js` and `.d.ts`: customer-scoped summaries and owned-order details. Explicit verified-user filtering supplements existing RLS; caller-supplied customer identities do not control scope. Child records are queried only after parent ownership. Foreign/missing orders return the same 404.
- `src/lib/buyer/order-contract.js` and `.d.ts`: bounded pagination (default 20, maximum 50), timestamp/UUID cursor validation, preserved PostgreSQL microsecond precision and deterministic timestamp/UUID tie-breaking. Saved totals use safe-integer validation and BigInt consistency checks; no repricing.
- `src/lib/buyer/orders-client.js` and `.d.ts`: shared web/mobile HTTP client with cookie/bearer options, cancellation signal, uncached reads, safe sparse HTTP-error handling and response validation. No native auth/token persistence introduced.
- `tests/buyer-order-history.test.mjs`: focused handler/query-contract and client tests using mocked authentication/query results; one in-process client-to-handler check.

Summary responses exclude address snapshots, payment records and customer profile IDs. Detail responses return saved items and fulfilment/tracking states, capped at 100 of each with a truncation flag. DTO projection strips unselected/extra fields. These are independent reads, not a transactionally consistent snapshot; status changes may require refresh. No new database write, service-role key, RPC, table or dependency was introduced.

Usage after local review: `GET /api/buyer/orders?limit=20`, then the returned `cursor`; detail `GET /api/buyer/orders?orderId=<uuid>`. Shared client: `requestBuyerOrders({baseUrl,...})` or `requestBuyerOrders({baseUrl,orderId,...})`. The endpoint supports persisted orders; an empty history is valid while order creation remains gated. No UI screen/account link was added in this backend batch.

## Validation

**Nine distinct focused tests passed** across the initial eight-test run and an affected-only two-test follow-up (one repeated after a validation simplification). Node heap cap 96 MiB, semi-space cap 4 MiB, no child-test process isolation. Checks cover:

- Authentication before any data query; verified-customer filtering despite supplied customer ID.
- Bounded queries, deterministic pagination and microsecond-preserving cursor/filter injection rejection.
- Ownership-first detail reads, 404 privacy boundary and capped child data.
- Saved totals/prices and fulfilment state preservation; malformed/mixed-currency rows fail closed.
- No private snapshot/raw database error leakage; no-store/nosniff responses.
- Cookie/bearer transport options, malformed/sparse HTTP errors and client-to-handler contract compatibility.

No failures in this batch. Git diff checking passed; index empty; commit `c8b12532dff381dfcac87a14f0013ae013b65eaf` unchanged. No test server was started.

**Not executed:** real Supabase/PostgREST requests, new endpoint browser/native tests, SQL/RLS integration for this endpoint, full Astro/TypeScript/build checks. Mocks verify query construction and response handling, not database permissions or actual sign-in. Existing order/customer RLS and selected fields were inspected in the normalised baseline. Earlier passing results are retained without rerunning.

## Remaining backend gaps

| Area | Remaining gate or gap |
|---|---|
| Buyer | Order-history UI wiring and runtime integration; addresses/cart depend on the reviewed commerce proposals and actual backend readiness. |
| Orders/payments | Quote computes an INR product subtotal. Approved tax/delivery rules, transactional order creation, inventory reservation, payment initiation/webhooks/reconciliation and refund execution remain gated; this batch enables none. |
| Seller | Existing product, business, image, inventory and fulfilment APIs retained. Runtime seller moderation/storage/commerce integration still needs approved validation; do not infer all proposed functions are hosted. |
| Admin | Trusted-admin read-only taxonomy entry point and proposed moderation functions exist. Taxonomy editing, category imagery controls and moderation UI are explicitly not enabled; complete workflow/role validation remains outstanding. |
| Catalogue | Existing browsing/contracts retained. Buyer history reads saved snapshots rather than mutable live catalogue prices. Native basket remains a preview, not a synced paid checkout. |
| Location/services | Existing city/postcode/distance discovery and coordinate-body privacy retained. Real location permissions, provider credentials and operational timezone/resource mapping need acceptance validation. |
| Appointments | Earlier composed operations SQL run passed 17/17. Final slot guards, bounded inventory and worker receipt changes still need the corrected affected-only SQL retry after safe cluster recovery. Original-price cancellation/rescheduling/FIFO logic remains unchanged in this batch. |
| Scheduler/notifications | Worker remains disabled; no cron or external delivery/payment activation. Receipt/backlog SQL, transport/hosting/retry monitoring and audit retention remain gates. |
| Historical data | Unknown holds stay untouched. Approved policy/evidence and resource/hold reconciliation are required before any non-synthetic migration. Legacy and normalised migration chains must not be blindly combined. |
| Mobile | Shared backend contracts preserved. Native execution/full TypeScript retry remains outstanding; Expo/RN version mismatch remains unchanged. No native order-history screen is claimed. |

India-first architecture is unchanged; saved market/currency identifiers are preserved for future multi-market order history rather than converted or assumed to be INR.

## Recommended next batch

After adequate memory/commit headroom is available, perform normal recovery of the preserved D: cluster and only the corrected appointment slot/inventory/worker SQL checks sequentially. Then run focused real-backend order-history ownership/pagination tests with synthetic data and a targeted web/mobile type check before adding UI links. No Windows setting, dependency installation, Supabase access, scheduler activation, commit, push, merge or deployment is authorised by this report.

## Verified-account consistency (22 December 2026)

The shared GET handler now checks an optional expected-user header against the
server-authenticated identity before any order query. The header cannot select
another customer's orders; actual ownership and RLS remain authoritative.
Existing clients that omit the header retain the prior API contract.

The web workspace verifies the cookie identity before and after every order
read (including pagination), binds the expected principal to the request,
hides previous records while verifying, and discards results on session
change or failed identity verification. Backgrounding and back/forward cache
navigation clear private data before a fresh load. Both native clients bind
their existing verified bearer identity to the same server-side guard.
No account ID is added to rendered order data. Seventeen focused tests passed
locally, including five new cases for cross-account pagination, request races,
background clearing, identity failures and both native request paths.
These are synthetic contract/controller tests, not browser/device or hosted RLS
acceptance. Payment rows are still excluded: the reviewed baseline has no
customer SELECT grant/policy for that table. Do not infer paid/refunded status
from client-side callbacks or bypass RLS. A reviewed owner-scoped payment
projection and actual provider Test integration remain prerequisites.

## Recorded payment status proposal (22 December 2026)

The read-only order detail now accepts an optional recorded payment projection.
The authenticated order must be found first; no projection is requested for a
list, foreign/missing order or unauthorized user. A read error or malformed
status leaves the legitimate order detail intact and shows status unavailable.
The shared client validates the matching order ID and projects only the state
and approved status. Web and native detail screens display the same separate,
read-only payment label; this is existing English/Hindi copy with English
fallback for untranslated languages, not global translation coverage. It does
not imply payment activation, live provider confirmation or partial-refund
visibility. No provider references, raw ledger fields or credentials are sent.

Default OFF: the Astro route only opts in under `import.meta.env.DEV` and an
explicit server-only `VETIT_TEST_ORDER_PAYMENT_STATUS=true`; existing config
independently rejects all non-Test Supabase projects. No settings changed.
The underlying RPC is a **disposable-only proposal**, not a hosted migration:
`offline/payment-buyer-status.sql` uses a dedicated NOLOGIN, NOBYPASSRLS
non-table-owner role, narrow column SELECT grants, ownership predicates and
RLS, fixed search path and authenticated-only function execution. Multiple
payment attempts, an amount/currency mismatch or a dual booking/order parent
require review; no visible records means no status was returned, not proof
that no money was taken. The result contains no payment provider identifiers.
It reads only locally recorded state; actual verified provider reconciliation,
partial refunds and recovery are separate.

`offline/payment-buyer-status-rehearsal.mjs` applies the proposal to a fresh
loopback PostgreSQL cluster with a minimal normalized schema, synthetic
authenticated identities and RLS. It exercises foreign/missing identity,
ambiguous/invalid payment evidence, anonymous RPC denial, direct payment
table denial to customers, provider/address column denial to the function
role, no write privileges, role membership and RLS. The simulated identity
function is only a fixture; actual hosted JWT, role grants, RLS and PostgREST
function execution still require approved Test validation. No hosted schema,
data, secrets, provider requests or production deployment are involved.

Local: 22 order-history tests pass (five additional projection checks).
The feature-branch CI adds a separate fresh PostgreSQL rehearsal and native
component regression. Neither Test nor production payment activation is
authorized by this checkpoint.

## Per-parcel contents (24 December 2026)
Web and native order detail now show recorded allocated quantities for each
shipment, using existing customer/child ownership and fulfilment RLS. The
server projects only minimal allocation identifiers and quantity, and the
client joins against the previously verified order items. Legacy or incomplete
allocation results are explicitly unavailable; a missing parcel allocation
does not invalidate the independent order history. Recorded tracking remains
seller-provided, not a live carrier lookup. No outbound delivery or payment
action is enabled. Run `npm run test:buyer-orders` and the seller fulfilment
regression suite; hosted Test RLS and physical-device acceptance are still
required.

## Selective Buy Again (1 January 2027)

Complete eligible India order histories now show all grouped previous product
and variant quantities selected by default on the order detail page and both
native platforms. Customers can keep the full selection or uncheck items before
requesting a new current-price quote. Existing individual Buy Again links and
the incomplete-history/cart-limit fallback remain unchanged.

Review requests send only the selected public product/variant identifiers and
quantities, not order IDs, historical titles or prices. An empty selection
cannot quote or add anything. Changing the selection invalidates the previous
quote; confirmation is bound to the exact displayed quote and verified account.
The local cart still merges all reviewed quantities or none, preserving
unrelated items, with no stock reservation, order or payment creation.
English and Hindi copy follow the existing single-language preference and
English fallback; other translations are not claimed.

Five new focused synthetic controller/browser/native-harness tests pass,
including stale confirmation refusal and both iOS/Android component paths.
Existing whole-order, return/cancellation and native order-detail regressions
also passed. Actual hosted Test catalogue, browser layout, role/session and
physical-device acceptance remain separate. No database, payment, provider,
production deployment or release flag changes are performed.
