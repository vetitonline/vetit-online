# Razorpay payment verification — shared server development candidate

The existing marketplace gateway remains disabled. This checkpoint is shared
server groundwork for all three clients (web, iOS and Android), not a customer
payment screen and not a hosted integration. No API credentials or customer
payloads were used. All network responses and inbox receipts in tests are
synthetic.

## Completed

- Server-only raw-body HMAC-SHA256 verification before parsing, constant-time
  digest comparison, bounded raw data, configured Test account binding and
  explicit previous-secret support for controlled rotation testing.
- Minimal normalized payment/refund event records, omitting arbitrary notes,
  contact information, raw payloads and banking/card/UPI metadata. INR only.
  A captured event is distinct from authorized, failed and unsupported events.
  Refund creation is not processed-refund evidence, even if its entity snapshot
  already has processed status. `order.paid` and transfers are not additional
  capture signals in this candidate.
- Read-only, explicitly enabled Test provider lookup for one payment or refund
  with fixed HTTPS paths, bounded response, timeout, no redirects, no retries,
  minimum data projection and matching identifiers. The caller must verify and
  configure the Test account/key association; the provider response itself
  does not attest that association.
- Inbox acceptance contract checks a storage-confirmed receipt; same event ID or
  same signed body must not be accepted twice. The header event ID is not part
  of the signed body. The durable inbox follow-up below adds the offline adapter; hosted validation is still required.
- Recorded-event worker loads trusted local order/refund records, independently
  checks provider resource and compares exact amount, currency, order, payment,
  refund identity, reservation expiry and previously recorded outcome. It returns
  an observation, manual-review reason or candidate decision. It executes no
  order, reservation, refund, settlement, stock or fulfilment write.

Provider references consulted 21 December 2026:
- [Webhook validation and test](https://razorpay.com/docs/webhooks/validate-test)
- [Payment webhook events](https://razorpay.com/docs/webhooks/payments)
- [Refund webhook events](https://razorpay.com/docs/webhooks/refunds)
- [Payment fetch example](https://razorpay.com/docs/payments/international-payments/accept-international-payments-from-indian-customers/standard-integration/build-integration/lrs)
- [Specific refund lookup](https://hdfcbank-vas-docs.razorpay.com/api/refunds/fetch-specific-refund-payment)

## Required before activation

1. Confirm merchant and Route eligibility, exact Test account, Test keys and
   separate webhook secret, agreed retention and operational support. Keep
   credentials in server-only secret configuration. Do not reuse the API
   secret for webhook verification. Confirm actual event deliveries and
   credential rotation against Test, including delayed/replayed events.
2. Rehearse and approve the private durable inbox candidate with atomic uniqueness scoped to
   provider/environment/account and both delivery ID and verified raw digest.
   Same delivery ID with a different digest is a conflict; same digest under
   another ID is not new work. Confirm committed receipt before acknowledgement.
   Persist only minimum normalized event facts; worker claims must be retry-safe
   and recoverable. Exercise concurrent deliveries and transactional rollback in
   a disposable database before considering a route.
3. Connect canonical provider order creation to a verified Vetit order/payment
   attempt with immutable amount, currency, buyer, market, shipping/tax and
   seller allocations. No payment attempt is created from client prices.
   Reconcile unknown or late captures, mismatched or additional successful
   payment IDs and expired/released holds through a reviewed support workflow.
4. Apply a candidate only inside an atomic, idempotent transaction that rechecks
   trusted order/hold status, provider identifiers and amount; no capture or
   refund candidate alone authorizes fulfilment. Prevent multiple credits,
   refunds over the original amount and stock release/confirmation races.
5. Verify signed callbacks, provider order/payment lookup, failed/late events,
   partial/full refunds, transfer reversals, settlement, sandbox order lifecycle,
   and web/iOS/Android checkout integration. Keep customer-facing order/payout
   status independent of provisional client success messages.
6. Add the live HTTP boundary only after Test verification and explicit release
   approval. Production payment processing, deployment, database migration and
   provider calls were not performed by this checkpoint.

Run: `node --test tests/razorpay-payment-foundation.test.mjs`.

This suite verifies parsing, signatures, lookup isolation, observation versus
candidate decisions, amount/state mismatches, mock inbox receipts and worker
connections. It does not prove a deployed webhook, actual payment/refund, real
database uniqueness, or hardware acceptance.

## Durable inbox development follow-up

The missing inbox now has a guarded PostgreSQL candidate in
[`docs/offline/payment-event-inbox.sql`](offline/payment-event-inbox.sql) and a
server-only adapter (`payment-inbox-postgres.server.js`) requiring an explicitly
enabled disposable Test pool. It has two private tables: a canonical normalized
signed-body digest and a separate delivery-ID alias per provider/environment/
account. Both inserts and verification run in one transaction. A conflicting
delivery ID rolls back the canonical insertion. Every alternate delivery ID for
an identical body is preserved, preventing a later conflicting replay under that
alias. A lost commit acknowledgement is not success; retry deduplicates.

The assessment runner acquires one bounded lease, validates the lease token and
expiry under lock before persisting a decision, retries transient reads with
bounded delay, and marks abandoned final attempts exhausted. Assessment stores
only a reviewed reason or a capture/refund **candidate**, not a ledger or stock
transition. No background scheduler, HTTP endpoint, account setup or payment
write is included. The configured server must supply the trusted database pool;
the adapter's mode string is not proof of database identity. The SQL independently
rejects databases other than the named disposable scratch database.

### Evidence

- `node --test tests/payment-inbox-durability.test.mjs tests/razorpay-payment-foundation.test.mjs`: 26 passing, including 10 new inbox/runner tests. The inbox tests run
  the actual parameterized adapter against a disposable **file-backed SQLite**
  transaction rehearsal with dialect adaptation (schema/privilege clauses,
  database clock, and PostgreSQL locking syntax). They verify persisted rows
  across close/reopen, rollback, lost acknowledgement, alias conflicts, lease
  reassignment, exhausted retries, and assessed candidates. SQLite serialized
  transactions do not prove PostgreSQL concurrent row locking or RLS.
- `node docs/offline/payment-inbox-race.mjs --check-fixture`: verified guard and
  uniqueness/foreign-key declarations without executing SQL.
- Real PostgreSQL rehearsal is ready but **not run**: PostgreSQL and the pg
  dependency are absent in this scratch environment. Only a fresh local
  `vetit_payment_inbox_scratch` on 127.0.0.1:53672, with dedicated local
  `VETIT_PAYMENT_SCRATCH_PASSWORD`, may run the harness. It refuses existing
  inbox schema and does not reset anything. The fixture intentionally does not
  target either hosted Supabase project.

Before activation, run the actual PostgreSQL race harness and independently
verify privileges with a least-privileged server role, no anon/authenticated
access, crash recovery, uniqueness, clock/lease boundary, retention and backup
restore. The eventual durable ledger transaction must recheck the candidate
under lock and bind it to an immutable payment/order/stock attempt. Do not
acknowledge provider HTTP deliveries before a durable receipt or enable a
scheduler/route without separate Test review.

## Checkout binding and capture evidence (22 December 2026)

The private disposable fixture `offline/payment-checkout-bindings.sql` extends
the inbox (apply only after the inbox fixture in the exact scratch database).
The server-only `payment-checkout-binding.server.js` adapter independently
checks the database name. A unique hold attempt binds to one scoped Test
provider order, buyer, checkout snapshot digest, subtotal, delivery, tax,
final total and hold expiry. Conflicting binding retries fail; a subtotal-only
quote or missing charges cannot be bound.

The trusted checkout orchestrator must supply an authenticated provider-order
snapshot, and a reader that obtains the actual authoritative hold and immutable
reviewed checkout snapshot using the **same database connection**, locking the
hold and payable/address revision until commit. The checkout digest must cover
all accepted lines, prices, address revision/snapshot, charge components and
market; the adapter deliberately does not accept a browser-generated digest.
No real provider-order reader, payable checkout/delivery-tax calculator or
authoritative hold reader is wired yet. Current public quote-only checkout
remains disabled for payment. There is no new API endpoint.

The inbox worker can read binding state. After an assessed capture candidate,
the adapter independently re-reads the provider payment, then rechecks the
persisted event, exact binding, current checkout snapshot, hold expiry and
amount before inserting evidence. Unique scoped provider order/payment IDs
and foreign keys prevent duplicate or unbound evidence. The provider read
occurs outside the transaction. A successful commit records
`capture_recorded_pending_order` only, not a paid/confirmed order; no stock
consumption, seller fulfilment, refund or settlement occurs. Subsequent
captures require further reconciliation; refund application is not implemented.
The existing standalone stock fixture intentionally creates subtotal-only
synthetic orders and must not be called for these captures.

Local evidence: 34 targeted tests pass (including eight new binding tests);
the same disposable SQLite transaction rehearsal tests exact checkout totals,
scope, mismatched/released/expired checkout, pending event rejection, provider
mismatch/refund, duplicate capture, database identity, unique constraints,
rollback and lost commit acknowledgement. The checkout reader and authenticated
provider snapshots are synthetic. Actual PostgreSQL row locks, independent
connections, privilege/RLS and provider Test integration are still unverified.
Before a payable checkout can be enabled, implement the transaction-bound
authoritative reader and final address/charge snapshot, a trusted Test
provider-order lifecycle, atomic paid-order/stock transition, refunds and
recovery for captures whose stock hold expires. No hosted database migration,
production route, real customer payment or production deploy was performed.

## Server-calculated payable checkout (22 December 2026)

`src/lib/commerce/payable-checkout.server.js` supplies the reviewed payable
shape consumed by the preceding Test checkout binding. It projects the actual
authoritative hold's inventory/listing/variant/seller/quantity/unit price
snapshot and verifies the authenticated buyer's selected India delivery
address and exact stored revision. It computes the line subtotal using safe
integer minor units. The charge request exposes only the required line
identifiers, destination state/PIN and amounts (no recipient, contact or street
and no buyer ID); an HMAC with a separately injected server-only key binds it
to the complete hold and normalized delivery snapshot. A changed recipient,
address revision, location, item, price, quantity or hold invalidates an old
charge quote.

The trusted charge engine must explicitly return current, reviewed Test
charges scoped to that request digest: exactly one serviceable all-in
shipping charge per seller and exactly one tax treatment per inventory line.
The server adds additional tax only, does not double count tax included in
the item price, and refuses missing/duplicate/mismatched/expired charge
quotes, unknown price treatment or unsafe totals. Zero charges must be
explicitly quoted. The final binding digest includes quote and policy
revision, item tax treatment and per-seller delivery charges, even if a
changed breakdown has the same total. The payable expiry is the earlier of
the stock hold and charge quote expiry (the binding's legacy
`hold_expires_ms` field therefore stores the effective payable deadline).

No tax law, rate, carrier coverage, shipping tariff or fee policy has been
inferred. The new contract is not a GST invoice or tax reporting implementation.
Actual per-market pricing rules and an approved authoritative charge engine
are required; the trusted reader must retrieve the persisted hold, address
and charge revision under locks on its existing transaction and reproduce
the same HMAC using a securely managed key. No raw address is stored in the
payment ledger, and no public route, payment, provider request or database
mutation was added. The current quote-only user interface remains unchanged.

Evidence: 42 targeted tests passed: seven new payable calculation cases
(with multiple malformed/changed-input checks) plus one integration case
running the calculated checkout through the persisted inbox and binding
against the existing file-backed SQLite Test transaction rehearsal.
A change in delivery/tax allocation with an unchanged grand total prevents
capture evidence until the original reviewed quote is restored. Fixtures
use synthetic tariffs, tax treatments, addresses and provider lookups only;
actual PostgreSQL, charge engine, live sandbox and device validation remain
open.

## Atomic paid Test order and inventory transaction

`paid-test-order.server.js` and `offline/payment-order-receipts.sql` extend the
disposable payment inbox rehearsal. The adapter requires the exact
`vetit_payment_inbox_scratch` database, Test scope, a server-only checkout HMAC
key and trusted transaction-bound review/catalogue readers. It locks the
committed capture evidence, checks the provider payment again outside database
locks, then locks the capture and authoritative hold and recomputes the payable
checkout from the actual stored hold and reviewed address/charge revision.
It rejects expired/released/consumed holds, changed checkout, mismatched
provider amount, already refunded payments and ineligible or changed catalogue
lines. The catalogue reader must lock owners/listings and eligibility/price
rows in consistent order using the existing authoritative inventory contract.

Within one transaction the adapter creates a confirmed **synthetic Test**
order with address and exact totals, decrements reserved and on-hand stock,
creates immutable order items, records inventory movements and the captured
payment, creates pending fulfilments per seller, consumes the hold and writes
a unique order receipt linked to the capture and hold. It checks the effective
checkout expiry before and after writes. Any failed conditional write or
commit rolls back all uncommitted changes; an ambiguous successful commit is
recovered by returning the historical order ID on retry without charging or
creating another order. The returned receipt is not a live order-status query.
No provider mutation, refund initiation, settlement, client route or
background worker is enabled. A provider lookup is a point-in-time observation;
refunds or external changes concurrent with the order still require subsequent
reconciliation.

The receipt fixture is guarded and requires the commerce baseline plus
authoritative hold and payment fixtures **in the same database**. Existing
`vetit_stock_scratch` order fixture is unchanged: its subtotal-only confirmation
must not be used for payments. The combined real PostgreSQL setup, actual
transaction-bound review and catalogue readers, least-privileged role and
concurrency acceptance are not yet wired. SQLite uses a minimal synthetic
commerce schema based on the baseline column/status contract, not the actual
PostgreSQL schema, deferred constraints, row locks or RLS.

Evidence: 48 targeted local tests passed, including six new transaction tests:
two-seller complete order, duplicate confirmation, no capture, released or
expired hold, changed address/provider payment/catalogue, second-item stock
failure rollback, commit failure and lost acknowledgement, Test mode and
database guard. The tests execute the adapter's individual SQL statements on a
file-backed SQLite database with dialect adaptation and synthetic trusted
readers. No hosted Supabase write or real Razorpay call was performed.
Remaining: persist reviewed charge/address selection under locks, integrate
authoritative catalogue reader and combined PostgreSQL rehearsal, safe refund
and cancellation/recovery ledger, Test merchant and physical-device
acceptance.

## Test refund reservation and reconciliation ledger

The guarded `offline/payment-refund-ledger.sql` fixture (apply after
payment-order-receipts) and `test-refund-ledger.server.js` provide an internal
Test-only ledger. The upstream authorized refund workflow must supply a unique
approved request UUID, reason and amount; this adapter is not an authorization
or customer cancellation policy. It locks the original committed capture
evidence before reserving the amount, counts both pending and processed refunds
against the captured total, and rejects a conflicting replay or cumulative
over-allocation. A captured but unplaced order can reserve only full payment
recovery; the paid-order adapter now checks the refund reservation under the
same capture lock and cannot confirm an order while recovery is reserved.
The paid-order rehearsal now requires the refund ledger fixture.

An existing Test provider refund ID is attached only after independent GET
lookup agrees with payment, amount, currency and account. No external refund
request is sent. The durable worker can read the bound refund for its signed
processed-event assessment. Applying the candidate rechecks the provider refund
and cumulative payment refund amount using independent GETs, then locks and
validates the persisted event, capture, exact request and remaining budget.
One unique provider refund ID is recorded once; both pre-commit failure and
lost commit acknowledgement are safely retried. A historical provider aggregate
greater than locally reconciled total is persisted as evidence and flagged for
reconciliation; it is not treated as authorization to refund another amount.

Partial refunds are represented in the private ledger because the current
commerce payment status enum lacks a partial-refund value. Only the full,
reconciled refund of a confirmed order atomically updates its Test payment
status to refunded. Recovery of an unplaced capture has no commerce payment
row and does not manufacture one. Refund evidence never automatically cancels
orders, changes fulfilment, releases reserved stock, restores inventory or
executes seller settlement. Those operations need separate, authorized
state/return workflows. Failed/ambiguous provider initiation, reservation
release, events assessed before the provider ID was bound, unknown external
refunds and captures received after expiry still require controlled recovery;
do not automatically repeat a provider mutation. Actual approved operation
policies, provider refund lifecycle, locked readers and PostgreSQL concurrency
are pending. No hosted writes, real payments or live refunds occurred.

Evidence: 55 targeted tests pass, seven new refund cases including amount
reservation concurrency (serialized SQLite rehearsal), duplicate request/ID,
partial/full evidence, unknown events, provider aggregate discrepancy,
recovery versus order confirmation, stock preservation and ambiguous commit.
These use a synthetic file-backed SQLite schema and local provider fixtures;
not a PostgreSQL or Razorpay sandbox integration test.

## Controlled unshipped Test cancellation

The new `offline/payment-cancellation-ledger.sql` fixture applies after the
refund ledger, and `test-cancellation.server.js` requires the exact disposable
payment database. The upstream authorized staff workflow must supply the
approved request UUID and actor profile. This is not a production cancellation
policy or an authentication endpoint.

Cancellation is deliberately two-stage. Under the same capture lock used by
refund and order confirmation, the adapter locks all seller fulfilments before
the order (matching the existing seller shipment lock order), verifies the
captured payment, original consumed hold and exact order/item/negative
inventory movement snapshots. It allows only a confirmed order with all
fulfilments pending and no shipment metadata or prior refund reservation.
All fulfilments and the order are cancelled atomically, with fulfilment audit
events and an awaiting-refund receipt. A paid order is therefore stopped from
shipping **before** the cancellation refund is reserved. Inventory is not yet
restored. The refund ledger now requires the same frozen cancellation request
UUID and full original payment amount for a cancellation refund; incompatible
refund reasons cannot use that budget. The combined rehearsal must include
the cancellation fixture even when testing other refund requests.

After full independently reconciled refund evidence and the matching Test
payment status, the second transaction rechecks the cancelled unshipped
fulfilments, consumed hold, original order lines and exact negative inventory
movements. It restores the original seller/variant/default-location on-hand
stock only, preserving any unrelated reservations; positive audit movements
and the completion receipt commit together. Any failure rolls back all
restoration, and retries return the existing receipt. Packed, shipped,
delivered, previously cancelled, partially refunded or otherwise inconsistent
orders are intentionally routed to manual review. No physical return,
inspection, carrier reversal, tax credit, refund initiation, seller settlement,
customer-facing request or automatic recovery is implemented. Pending
cancellations with uncertain provider outcomes must remain blocked until
reconciled. No live payment or hosted database changes.

Evidence: 61 targeted tests pass, including six new cases covering the two
stages, refund budget binding, concurrent duplicate requests in the SQLite
rehearsal, packed/shipped rejection, mismatched movements, preservation of
unrelated reserved stock, second-line rollback and ambiguous commits. The
synthetic SQLite fixture does not prove PostgreSQL row locks, actual seller
shipment race safety, RLS, staff authorization or true provider sandbox
acceptance. Those remain release gates along with product return inspection
and approved market-specific policies.

## Delivered product return and inspection

The private `offline/payment-return-ledger.sql` fixture (after the
cancellation fixture) and `test-product-return.server.js` protect item-level
returns. They require the exact disposable database, committed order/capture,
original consumed hold and sale movement, and delivered allocation rows for
the same order and seller. Approved quantities cannot exceed delivered
quantities across multiple requests. The authorized upstream staff decision
supplies a request ID, quantity and approved refund amount; this candidate
limits the amount to the corresponding merchandise subtotal, reserving the
approved budget across all returns and other refunds. Delivery/tax or goodwill
adjustments need independent policy review. The upstream authorization and
actual physical acceptance are not implemented.

A separate inspection receipt records exact received quantity, inspector,
unique inspection ID and disposition. The internal refund ledger now accepts
a `return_approved` reservation only for the exact inspected return and
approved amount; unrelated adjustments cannot spend its reserved budget.
Only independently reconciled processed refund evidence allows completion.
No-restock disposition closes the return without changing inventory. For
restock, a trusted transaction-bound policy reader must explicitly confirm
sealed nonregulated goods are eligible and return the exact policy revision,
at inspection and again before restoration. Live animals, regulated products,
damaged/unknown items and changed policy are never automatically restored.
This is a conservative Test classification contract, not an assertion of
market-specific legal rules or a real inspection.

Restoration uses the original stock ID and immutable sale movement, checks
prior return movements against completed return receipts, preserves unrelated
reservations, and writes one positive movement plus completion receipt in
one transaction. It does not modify the historical fulfilment state or issue
a refund. Duplicate completion, rollback and ambiguous commit are handled.
Combined refund rehearsal requires the return fixture. Existing cancellation
and refund flows remain compatible, and generic payment adjustment tests
now use their explicit price-adjustment reason rather than implying an
inspected return.

Evidence: 67 local targeted tests passed (six new return cases: inspection and
refund gating, delivery/quantity/budget limits, incorrect seller allocation,
non-restockable goods, multiple partial returns and commit recovery).
A synthetic SQLite fixture simulates delivered fulfilment allocations; the
previous paid-order transaction creates pending fulfilments but does not yet
allocate actual shipment items. Actual allocation, staff authorization,
approved return policies, provider Test lifecycle, PostgreSQL concurrency
and real acceptance remain launch gates. No hosted mutation or actual
refund/physical inspection occurred.

## Combined PostgreSQL commerce rehearsal and shipment allocation

The paid Test transaction now creates immutable fulfilment item allocations
for each order item's seller and quantity, in the same transaction as stock,
order, payment, receipt and pending fulfilment. The baseline column
`quantity_shipped` represents the planned allocation until a guarded seller
shipment transition; it is counted as delivered only after delivery evidence.
This removes the previous gap where a synthetic order could not pass the
existing shipment allocation prerequisite. Return regression now reads the
allocation created by the actual paid-order adapter, not a fabricated row.

The combined real-PostgreSQL rehearsal is
`node docs/offline/payment-commerce-rehearsal.mjs`. It requires an **empty,
dedicated local PostgreSQL 15+ database** named
`vetit_payment_inbox_scratch`, user `vetit_test`, fixed loopback port 53672,
the `pg` dependency and dedicated password in
`VETIT_PAYMENT_SCRATCH_PASSWORD`. It verifies loopback/server/database
identity and refuses any existing private schema or public relation. It never
resets/drops data, uses no hosted credentials and leaves the synthetic
database intact for review. Use a new empty disposable instance for another
run, not a reset. Do not run the older inbox-only rehearsal first on this
same database. Dependency-free verification:
`node docs/offline/payment-commerce-rehearsal.mjs --check-fixtures`.

The combined harness applies a minimal PostgreSQL commerce projection and
reuses the existing authoritative inventory and hold SQL unchanged, then
installs each guarded payment fixture in dependency order. It includes
transaction-bound SQL readers for the held checkout, exact address revision,
persisted reviewed charge quote, and current catalogue eligibility/price
under locks. It calls the real reservation function and server adapters.
It is designed to demonstrate an independent-session capture-row lock race
using PostgreSQL activity, identical order receipt after retry, correct
seller allocation, full cancellation refund and restoration, partial
delivered-item refund and inspected restoration. Provider responses, charge
policy, physical delivery/inspection and actor are synthetic; seller status
transitions are not tested through the actual API here. The minimal baseline
does not reproduce hosted triggers, full RLS or grants, or replace a verified
staging database. The eventual catalogue parent-lock coverage and least
privilege still need real integration verification.

Local results: all 68 targeted SQLite-rehearsal tests pass, including an
allocation failure that rolls back stock, orders, payment and fulfilments;
combined fixture ordering/guard and JS syntax checks pass without SQL
execution. PostgreSQL server, psql, container runtime and pg dependency
are absent in the current execution environment, so the **real combined
PostgreSQL run was not executed**. No production or hosted Test database
was changed. To reduce launch risk, run this combined rehearsal and actual
provider/device acceptance before enabling the customer checkout.

## Feature-branch PostgreSQL CI evidence (22 December 2026)

GitHub Actions run [51058032555](https://github.com/vetitonline/vetit-online/actions/runs/51058032555)
at commit `28a24d0587ae405fc6e0c1cbc15afd83f7abf350` passed all 68 targeted
regression tests and the combined real PostgreSQL 16 rehearsal. The runner
created a fresh loopback cluster, confirmed independent order-session row
locking, cancellation, refund, and inspected return, then stopped PostgreSQL.
The first run exposed the server's inet CIDR text representation; using
`host(inet_server_addr())` preserves the strict IPv4 loopback guard.
This supersedes the earlier combined-run-not-executed note, not the hosted
privilege, provider Test or physical device release gates.

The branch-only workflow now also runs the independent inbox race harness in
its own fresh loopback cluster before the combined rehearsal; neither database
is reused or reset. The same job includes the shared buyer order-history
contract tests. No hosted database, credentials, provider network or payment
activation is involved.

## Payment-aware checkout expiry and ambiguous order creation (25 December 2026)

The separate combined disposable database fixture
`offline/payment-aware-expiry.sql` now installs a private immutable checkout
intent **before** any future provider order creation. The trusted
`createTestPaymentExpiry.prepareIntent` adapter requires a transaction-bound
review of the exact payable checkout, buyer, amount and expiry. The marker
commits under the authoritative hold lock, stores only the digest/total/expiry
and internal hold/buyer references, and must match any later provider binding.
Only a newly confirmed marker permits the future orchestrator to make a
single initial provider creation attempt. An existing marker, lost commit,
changed review or unavailable checkout permits no automatic creation retry.
No provider creation or exposure of a payable provider order has been
implemented here; the future orchestrator must use this contract.

The hold and marker/binding guard triggers serialize with release through
the authoritative hold lock, preserve the original quote/buyer/expiry, and
reject direct/manual stock release for every marked hold. This includes an
intent with no provider order response or capture record. Legacy unpaid-only
expiry refuses execution in the payment-enabled fixture. The new drain has
independently bounded unmarked-stock and expired-marked-case queues (25
each per transaction, skip locked), so unresolved payment work cannot starve
unmarked stock. It releases unmarked expired reservations only, and records
one private first-observed review per protected expired hold: no order binding,
unverified payment, recorded capture without a consumed order, or inconsistent
order receipt. A shorter payable/charge expiry is allowed, but cannot exceed
the underlying hold expiry. No payment, refund, paid order, settlement or
stock for a protected hold is mutated by the drain.

The server adapter is opt-in, permits only the named local IPv4 loopback
scratch database, processes up to four batches and reports committed
aggregate counts, backlog and pending reviews. Lost commit acknowledgement
is never success and is not replayed in the same cycle. There is no public
case access, case resolution, deletion of markers, scheduler or automatic
release of protected stock. A separately approved recovery transaction must
independently verify provider order/payment state, reconcile any late capture
or refund, and restore/release the exact reserved stock as appropriate.
Until then protected inventory deliberately stays reserved. The customer-facing
unpaid hold bridge remains disabled and denies payment schema coexistence;
this fixture neither opens that gate nor replaces hosted inventory logic.

Local evidence: 89 focused checks passed (eight new adapter/SQL contract
checks and 81 payment, payable checkout and unpaid expiry regressions).
Combined fixture-order, disposable guard and script syntax checks passed.
The existing isolated PostgreSQL workflow has been extended to exercise
missing intent, digest mismatch, protected manual release rollback, captured/
unconfirmed/intent-only expiry, locked unpaid backlog, distinct case creation,
no duplicate cases and the existing paid-order/cancellation/return lifecycle.
Those updated real PostgreSQL scenarios have not run in this local
environment. No hosted migration, Test flag, provider request or deployment.

## PostgreSQL CI confirmation and late-capture recovery (25 December 2026)

GitHub Actions run [51771593220](https://github.com/vetitonline/vetit-online/actions/runs/51771593220)
for `04cae4c3ec87300d67b8234cb188077d78593278` completed successfully,
including the revised payment-aware expiry fixture on real isolated
PostgreSQL. Its job log reports 527 passing test executions (sum of the
individual Node test-step counts, which may overlap), zero failures, plus the
individual transaction rehearsal receipts for inbox, combined commerce,
buyer payment status, AI quota and appointment/provider marketplace. This
supersedes the previous payment-aware expiry real-integration-pending note.
It does not certify hosted privileges, actual provider Test payments or
physical devices.

The new `offline/payment-recovery-capture.sql` combined fixture and private
`expired-capture-recovery.server.js` adapter handle a known, payment-bound
checkout whose protected stock hold has actually expired. They require the
stored assessed signed capture event, exact Test account/order/payment and
amount, a queued expired-hold case and a new independent provider GET
confirming the captured payment is still entirely unrefunded. The adapter
does not hold database locks across the lookup. The transaction rechecks
the event and binding, locks capture/hold in the existing order/refund
sequence, refuses consumed/released holds or an order receipt, and stores
unique capture evidence and an immutable recovery-only marker together.
The marker independently blocks consumption and order receipts. Duplicate
records do not create a second capture; mismatches or unknown/previously
refunded provider outcomes stay in manual review. Provider IDs and private
diagnostics are not returned by the adapter. Lost commit acknowledgement is
not success. The normal binding reader now recognizes rejected/expired
payable reviews as unavailable, while propagating unexpected database or
configuration failures, allowing a late event to be assessed instead of
looping on an expired quote.

The recovery marker makes the capture eligible for the existing separately
approved full-value `payment_recovery` refund ledger (no original order).
It does not reserve or issue a refund automatically. Even after a verified
full refund, protected stock remains held here until the separate
transaction-bound release resolution is implemented. Intent-only cases
with no confirmed provider order and partial/previous refunds require
separate reconciliation. No provider creation, refund API, customer/staff
endpoint, hosted schema, flags or deployment is activated.

`npm run test:expired-capture-recovery` passed 59 focused local checks
(six new, 53 regressions). Fixture ordering and script syntax passed. The
updated real PostgreSQL combined workflow tests a late signed capture,
wrong provider amount, independent concurrent duplicate recovery,
automatic-order denial, approved synthetic full refund evidence and
continued stock protection. Those new scenarios have not yet executed in
the local environment; GitHub runs the new isolated candidate after it is
saved. All external provider responses in this rehearsal are synthetic.

## Verified late-capture CI and full-refund stock release (25 December 2026)

GitHub Actions run [51772537312](https://github.com/vetitonline/vetit-online/actions/runs/51772537312)
for `bbc353e597ce20ef2065ecceb26def3d3cab75cd` passed all steps, with 533
passing Node test executions (sum of step counts, potentially overlapping)
and zero failures. The isolated real PostgreSQL combined receipt explicitly
confirmed late-capture recovery as well as cancellation, refund, inspected
return and payment-aware expiry. No hosted/provider runtime or devices
were exercised.

Next, the private combined scratch-only
`offline/payment-recovery-resolution.sql` and
`refunded-hold-resolution.server.js` implement release of an unconsumed
expired hold **only** once its recovery-only capture has exactly one approved,
processed, full-value `payment_recovery` refund and a committed matching
signed refund-event assessment. The adapter reads the recorded payment and
refund, separately looks up the existing provider resources without holding
database locks, and requires the same Test account, payment/order/refund
identities, INR, full refunded payment amount and processed refund state.
No payment/refund creation or provider mutation is implemented.

The transaction rechecks the exact committed capture, refund and event under
the capture lock; checks the immutable binding, case and unconsumed hold;
locks each original seller/variant/default-location stock row in order; and
denies ambiguous reserved-count drift below outstanding authoritative hold
obligations. The immutable resolution receipt and release of reserved
quantity (not addition of sold on-hand units) commit together using the
existing authoritative release function. The payment protection trigger
allows only the null-to-released transition in the precise transaction that
created the private resolution, never a subsequent use of the receipt.
A successful retry observes the existing receipt; a lost commit is uncertain,
not success. The recovery capture marker permanently prevents order
confirmation. An unresolved/unknown or partially refunded payment remains
protected; no override based solely on missing events is available.

`npm run test:refunded-hold-resolution` passed 64 focused local tests
(five new and 59 previous regressions). The next isolated PostgreSQL
rehearsal additionally covers missing full refund, wrong provider amount,
reserved-count drift, rollback after resolution insertion, concurrent
resolution, preserved unrelated reservations and sold-on-hand quantity,
and rejection of a later release timestamp rewrite. Fixture order and code
syntax passed; these new real SQL checks await the branch CI run. No hosted
DB SQL, refund request, provider network, production feature flag,
deployment or physical test was performed. Production release still needs
least-privilege approval and the independently verified Test environment;
the separate unpaid checkout bridge remains closed.


## Correlating an unconfirmed provider order — disposable Test only

Before a future provider creation call, the private intent now commits the
configured Test account and a unique receipt derived from its random hold
UUID. This 35-character reference contains no buyer, address or cart data.
Only a freshly committed intent returns that reference to trusted server
code; repeat or uncertain intent creation remains recovery-only. Binding
requires the exact receipt, same Test account, INR and an unattempted
zero-paid provider snapshot; the combined database rejects cross-account
bindings even if a caller supplies the original checkout digest.

Razorpay's [order listing endpoint](https://razorpay.com/docs/api/orders/fetch-all)
supports filtering by receipt and [order detail endpoint](https://razorpay.com/docs/api/orders/fetch-with-id)
retrieves the corresponding resource. The reference is not treated as an
idempotency guarantee. The existing bounded Test HTTPS lookup makes only
GET requests: a two-item receipt query followed, only for one exact
nonambiguous candidate, by independent order retrieval. It checks identity,
scope, INR, amount, paid/due totals and status; it projects no provider notes
or customer information.

The new `unconfirmed-order-recovery.server.js` and disposable-only
`payment-order-observation.sql` read an expired unbound intent and its
existing unknown-order review, release all locks for the lookup, then
recheck the original hold and immutable intent under a lock before an
insert-once recovery observation. The row is immutable, account/order
identifiers are unique, and hold/provider-identity locks and binding guards
prevent concurrent reuse. A matching retry records no additional row; a
conflict or lost commit remains review-only. The snapshot is not a current
payment status or settlement confirmation. Missing, ambiguous, mismatched
or unavailable provider data never permits retrying order creation or
releasing stock. Even a verified observation has no authority to bind,
confirm an order, initiate payment/refund, or release inventory.

All provider responses in rehearsal are synthetic. Provider integration,
real Test credential/scope verification, subsequent reviewed settlement
or release of an unknown outcome, and normal checkout activation remain
gated. No production or Test database is changed by this fixture. No
provider network or payment creation is performed.
