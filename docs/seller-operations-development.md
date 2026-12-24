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
