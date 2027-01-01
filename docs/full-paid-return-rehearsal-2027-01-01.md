# Full paid-order authorized return preview — 1 January 2027

Continuation of `e047ad27678cc41793908d84056bc6af7c3a33c2`. Isolated development only.

The previous paired proof used a minimal payment identity scenario. In the new opt-in CI path a second, fresh loopback payment cluster reuses the complete existing reviewed checkout, return-policy release, customer acceptance, provider binding, signed synthetic capture and paid-order adapters. It deliberately does not run unrelated cancellation/refund operations in this second cluster.

The paid order's exact IDs, buyer, business, listing, variant, amount, quantity and recorded delivery times are mirrored into the separate disposable marketplace fixture. The real marketplace RPCs record a change-of-mind request, staff review/decision, return instructions, full requested-quantity condition inspection, independent corroboration and release. The source request receipt supplies the claim time. An independently approved payment binding pins the exact source authorization and accepted release.

The locked payment preview then reads actual order, capture, immutable purchase acceptance, current reviewed policy, delivery and remaining quantity/amount records. Its separate source reader must return the fresh exact authorization. The test proves no candidate before proposal approval, one eligible advisory candidate after approval, an advisory-only batch, refusal to reserve capacity or invoke return mutation methods, and denial after source or policy withdrawal. Payment, return, refund, stock and capacity snapshots must remain unchanged.

Limitations: both databases are disposable, the payment provider/capture and delivery are synthetic, the source order is a mirrored test fixture rather than a live synchronization service, and the risk and merchandise-only attestations remain synthetic. No actual provider refund is initiated. This is a full adapter integration rehearsal, not hosted launch approval or a production-ready cross-database claim transport. Operational condition criteria, approved risk/merchandise evidence, least-privilege deployment and financial execution gates still require controlled approval and verification.
