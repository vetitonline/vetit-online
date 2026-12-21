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
  of the signed body. The actual durable inbox adapter is still required.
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
2. Implement a private durable inbox with atomic uniqueness scoped to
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
