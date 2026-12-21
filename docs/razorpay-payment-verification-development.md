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
