# Routine return batch review foundation

For the requested low-staff / high-volume returns workflow, the internal
disposable Test product-return adapter now accepts a bounded batch of up to
25 exact request keys (provider order, order item, request identity). It
uses the established locked per-request preview, including the immutable
accepted purchase-policy link, current approved SKU policy, verified
inspection, quantities, captured payment and risk evidence. It does not
accept claimant-supplied monetary, eligibility or inspection fields.

Ordinary eligible claims are identified as **routine candidates** for a
later separately authorized execution path; sensitive, consumable,
unclassified, changed policy, inspection and risk cases retain distinct
manual-review reasons. Product problems are not automatically declined.
Candidates are read sequentially, never assumed to exist in a single
atomic transaction. Duplicate requests are rejected before reads.
Multiple candidates sharing a payment capture, a purchased item or
inspection evidence require reconciliation; a quantity outside the
existing disposable ledger's bounds needs manual review. An uncertain
or malformed preview ends the batch and marks remaining requests
unavailable. The result exposes counts by reason, not private provider
order identifiers, payment credentials or an aggregate amount authorized
for payment.

The existing return adapter is further constrained to the named disposable
loopback database with IPv4 loopback server identity, in line with the
refund ledger. There is no hosted customer or admin route and no provider
call, refund reservation, approval, restock or other action by this batch.
The daily policy/risk cap is **not** reserved by previews across payment
captures. A future separately approved execution path must reacquire
locks, independently verify approved claim/inspection/risk provenance,
reserve the exact captured-order and aggregate risk budget atomically,
record durable idempotent decisions, and reconcile actual payment-provider
responses before showing a customer refund as completed. Do not use
candidate rows as instructions to issue a refund.

The focused tests exercise bounded sequential reads, manual categories,
same-capture and inspection duplication, malformed and interrupted reads,
quantity limits and safe totals. The existing isolated PostgreSQL
payment-commerce rehearsal is extended to check a valid mixed batch,
same-capture/item conflict, and policy supersession while proving the
return/refund/stock row counts stay unchanged. No live Test or production
payment or database change is required for these checks. The admin
dashboard integration and hosted deployment remain behind the existing
release, policy/legal approval and recovery gates.
