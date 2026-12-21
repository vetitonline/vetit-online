# Seller operations: web and native development checkpoint

- Existing web dashboard now exposes available shipment carrier and tracking reference.
- Signed-in iOS/Android Account > Seller workspace uses the same RLS-bound inventory and fulfilment read as web, with an authenticated versioned GET endpoint. It presents on-hand/reserved/unreserved stock, SKU or variant ID, business label or ID, and shipment status/tracking. No buyer address or payment details are returned.
- Only active owner/admin/fulfillment_manager membership grants application access; each read is capped at 25 records with a partial-list indicator. Label lookup failure falls back to identifiers. No local persistence. Sign-out, background and session changes invalidate private results. English/Hindi copy follows the current native locale selection; additional locale translations remain part of the global rollout.
- New endpoint and screen are read-only. Stock mutations, fulfilment transitions, payment integration and carrier integration remain separate work; no proposed SQL has been applied by this change.

Validation: `node --test tests/seller-operations.test.mjs tests/seller-operations-native.test.mjs`.
The native account component harness requires TypeScript and the repository dependencies. Run the full repository checks and signed-in Test-only web/iOS/Android acceptance with owner, operations manager, catalogue-only and unrelated user accounts before release. Verify labels, shipment reference, denied access, refresh and background/sign-out on physical devices. Do not use production for acceptance.
