# Seller operations: web and native development checkpoint

- Existing web dashboard now exposes available shipment carrier and tracking reference.
- Signed-in iOS/Android Account > Seller workspace uses the same RLS-bound inventory and fulfilment read as web, with an authenticated versioned GET endpoint. It presents on-hand/reserved/unreserved stock, SKU or variant ID, business label or ID, and shipment status/tracking. No buyer address or payment details are returned.
- Only active owner/admin/fulfillment_manager membership grants application access; each read is capped at 25 records with a partial-list indicator. Label lookup failure falls back to identifiers. No local persistence. Sign-out, background and session changes invalidate private results. English/Hindi copy follows the current native locale selection; additional locale translations remain part of the global rollout.
- New endpoint and screen are read-only. Stock mutations, fulfilment transitions, payment integration and carrier integration remain separate work; no proposed SQL has been applied by this change.

Validation: `node --test tests/seller-operations.test.mjs tests/seller-operations-native.test.mjs`.
The native account component harness requires TypeScript and the repository dependencies. Run the full repository checks and signed-in Test-only web/iOS/Android acceptance with owner, operations manager, catalogue-only and unrelated user accounts before release. Verify labels, shipment reference, denied access, refresh and background/sign-out on physical devices. Do not use production for acceptance.

## Forward shipment status development follow-up

Web and native seller workspace now share explicit review and confirmation for
pending → packed → shipped → delivered. Shipping requires a carrier and tracking
reference; these are seller-recorded facts, not a carrier booking. The existing
locking RPC remains unchanged. The HTTP command now requires a confirmed adjacent
forward state and the intended authenticated actor; cancellation is deliberately
not exposed by this command, because stock release and refunds require a separate
reviewed workflow. A duplicate same-state RPC acknowledgement is safe under the
existing SQL contract. No automatic mutation retry, optimistic status, or success
receipt for another fulfilment is accepted. Unconfirmed responses require a fresh
read before another attempt.

The server opt-in `VETIT_TEST_FULFILMENT_ACTIONS=true` only enables the controls
for the exact Vetit Test Supabase origin; it is false in the template and must
remain unset/false during development. The existing GET stays read-only and
reports this capability to native. No environment settings, database migration,
shipment, payment, refund or production deployment were changed.

Before enabling, verify the applied RPC contract and Test restore/fixture
readiness, then exercise operations membership denial, confirmed order
requirements, shipment quantities, tracking immutability, concurrent and repeated
commands, account switch and network loss. Use actual web and both native
platforms, confirm the buyer's tracking view, and keep live carrier/payment
integration and cancellations separate. The JS tests mock database execution;
they are not evidence of hosted or physical-device acceptance.

Run `node --test tests/seller-operations.test.mjs tests/seller-operations-native.test.mjs tests/seller-fulfilment-actions.test.mjs`.

## Allocated packing lists
The seller workspace now joins verified visible fulfilments to their allocated
order items using the existing RLS-bound reader, and displays title/SKU snapshots
and allocated quantity for each parcel on web and native. No buyer contact,
address, payment or other seller data is added. Incomplete, inconsistent or
unallocated lists do not enable forward actions. Review reads are checked before
and after the existing Test-only status request; the database RPC retains its
existing transaction contract. No new permissions or outbound shipping calls.
Run `npm run test:seller-fulfilment` (35 local checks) and the hosted Test/physical
device acceptance gates above before enabling the existing flag.

## Reviewed stock adjustment
The existing-stock review form on web and the shared iOS/Android seller screen
shows on-hand, reserved and unreserved quantities; it requires a changed whole
number at or above the reservation and an explicit review before dispatch.
Account-bound reads compare the full stock revision, seller/variant/location and
reservation before requesting a mutation; a matched receipt and fresh readback
are required before showing the verified outcome. Network errors, account
changes and uncertain outcomes do not cause automatic retry.

The new `supabase/test-project/seller-inventory-review.proposal.sql` is an
**unapplied** Test candidate. It locks the active business, product and eligible
membership, compares the exact existing stock row under lock and inserts the
movement audit in the same transaction as the quantity change. The
`VETIT_TEST_INVENTORY_ACTIONS` flag is false by default and requires the exact
Test database origin. The former unreviewed HTTP inventory command is refused;
the existing database RPC is not altered by this proposal. Before any enablement
review remaining direct legacy RPC callers and permissions, and plan the
approved transition for initial stock creation (not handled here).

Run `npm run test:seller-inventory` (30 local checks, including 11 new checks)
and `npm run test:seller-fulfilment` (35 regression checks). Focused strict
TypeScript checks cover the extracted web form script, shared native seller
screen and inventory component, and proposed RPC types. These tests exercise
actual handlers/components with simulated auth, network and database
responses; SQL checks are static. No PostgreSQL runtime was available. Before
Test activation execute the proposal in an isolated restore, verify permission
denials, stock bounds, audit rollback, concurrent reservation/adjustment and
stale-revision conflicts, then run authenticated web and physical iOS/Android
acceptance. Preserve the flag-off state until approved; no hosted database
change, flag activation or deployment was performed.

## First default-location stock record
The gated operations workspace on web and the shared native screen now lists
only active product variants of eligible sellers that have no default-location
inventory row. A separate Test-only candidate RPC returns at most 25 choices
plus a continuation indicator; after creating a row, refresh to see further
eligible variants. An explicit quantity review is required; see the 1 January 2027 zero-initial-quantity revision below for the updated zero-inclusive candidate. No
existing stock row, named warehouse, reservation, buyer information or payment
is modified.

The unapplied `seller-initial-stock.proposal.sql` candidate authenticates and
locks the eligible business, variant and membership. It inserts the first
default-location row under the existing unique NULLS NOT DISTINCT constraint
and records a movement in the same transaction. A concurrent or repeated
creation returns conflict without changing the existing row. The shared
account-bound readback must match exact stock ID, count, zero reservations and
revision. No automatic retry; uncertain outcomes require refresh. The new
`VETIT_TEST_INITIAL_STOCK_ACTIONS` flag is independent of the stock adjustment
flag and defaults false; the read RPC is not called when disabled.

Local evidence: `npm run test:seller-initial-stock` passed 11 new tests;
the 30 stock-adjustment and 35 fulfilment regressions passed. Focused strict
TypeScript passed for both web scripts, the native forms/screen and RPC type
contract. SQL checks are static; full Astro build and actual database execution,
concurrent creation and audit rollback in an isolated restore, authenticated
Test role acceptance and real-device acceptance remain pending. No hosted
change or deployment. Review legacy RPC permissions before any enablement.

## On-demand dispatch address (unapplied Test candidate)
A separate read-only shipment reveal is available in the web and shared iOS/Android operations screens for allocated pending/packed shipments. It requests a single parcel only after explicit action and returns just the name and address required for dispatch from the confirmed order's immutable snapshot. It never includes contact phone, coordinates, customer IDs, payment or other sellers' orders. The ordinary packing list remains unchanged; the view auto-hides after one minute and clears on close/background/account change/navigation as applicable. The exact isolated Test origin and independent `VETIT_TEST_DISPATCH_ADDRESS=false` default gate apply. Review and execute the disposable-only proposal and real hosted least-privilege acceptance before activation; it does not book a courier or generate a courier-specific label.

## Explicit out-of-stock initialization — 1 January 2027

The prepared initial product pilot includes a deliberately zero-stock Large litter tray variant. The previous first-stock path required a positive number and the buyer availability query correctly distinguishes a missing record (unverified) from a recorded zero (insufficient). Rather than invent positive inventory and immediately adjust it, the existing seller web and shared iOS/Android form, account-bound API, and first-stock proposal now accept a reviewed whole number from 0 to 10,000,000. Blank, negative, fractional, out-of-range, unauthorized and stale requests remain rejected. Explicit selection/review/confirmation and exact receipt/readback are required; a duplicate cannot replace either a zero or positive existing row.

The revised, still **unapproved** `seller-initial-stock.proposal.sql` retains the original role and stock constraints, and refuses anonymous Auth identities. It preserves the nonzero-delta constraint on `inventory_movements`: a zero initialization records a private `vetit_initial_stock.zero_initializations` audit event in the same transaction as creating the exact default-location stock row; a positive initialization keeps the established movement entry. There is no direct table access for anon, authenticated or service_role and RLS is enabled. No existing movement may be rewritten and no reservations or orders are created. The audit event stores the stock, business and variant identifiers, actor profile (nullable upon separately authorized profile deletion) and exact recorded revision; its retention must be included in the reviewed privacy and operations policy. The previous positive-only source remains in Git history, not as a second active feature.

The existing focused seller-initial-stock suite (12 checks) passed locally, including zero/positive confirmation, invalid input, real web form script, iOS/Android component harness, account-scoped API and controller with exact readback. The new isolated loopback PostgreSQL workflow is intended to execute the actual revised stock and existing buyer availability proposals against the relevant synthetic schema and original inventory constraints, including missing-versus-zero, audit failure rollback, positive movement, role boundaries and duplicate refusal. No live database, feature flag, payment, production deployment, or physical device testing occurred. Until the PostgreSQL rehearsal passes and fresh verified Test recovery, schema and authorized release scope are approved, this remains development-only and the flag stays off. Recheck legacy direct RPC permissions before enablement as previously required.

## Seller fulfilment workload queue — 1 January 2027

The previous seller operations workspace returned at most 25 most recent
fulfilments with no next page. Follow-up of an older pending/packed/shipped
parcel could therefore be blocked even with correct records and permissions.
The same web and native workspace now provides all/outstanding and each
recorded status filter, bounded 25-row descending pages keyed by exact
creation timestamp (including PostgreSQL microseconds) and UUID, and a first
page link. The default view remains all fulfilments. There is no total-count
claim, automatic carrier event, or automatic dispatch. New rows after the
cursor are seen when returning to the first page; concurrent status changes
may change filter membership, so refresh before acting.

The authenticated existing read endpoint accepts only the typed filter/cursor
or exact parcel ID. New scoped requests require the verified expected user
header. Business membership and RLS remain authoritative; callers cannot
choose business IDs or supply a raw database filter. The only query expression
is server-constructed from a validated, double-quoted timestamp and UUID.
Private no-store/no-referrer responses, field projection, and bounded packing
list queries are preserved. The web/native queue can open one exact parcel
separately if the bounded page packing-list projection is unavailable; an
unavailable allocation still prevents a status update. Both action paths
re-read the exact selected parcel before sending the existing explicitly
confirmed transition, then verify the exact status afterwards even if it
leaves the selected queue. Native refreshes the selected page after that
confirmation, distinguishing a verified change with unavailable queue refresh
from an uncertain mutation. Account changes/background clear the private
controller; no automatic retry, permission expansion, or database DDL.

Local evidence: 38 affected seller operations/fulfilment/initial-stock checks
passed; eight new queue checks passed, including 100 synthetic parcels with
35 outstanding across pages, same-time cursor ties and microsecond boundaries,
foreign-business denial, scoped request/receipt refusal, exact post-transition
readback, web form and iOS/Android component harness, and the project's actual
Supabase client URL encoding against mocked fetch (no network). The existing
isolated commerce workflow includes the new suite. This is not real Test
PostgREST/RLS, scale or physical-phone acceptance. At populated acceptance,
verify the current authenticated membership, actual query plan/index suitability
and the exact multi-page response; no extra index or database change is
authorized merely by synthetic workload size.
