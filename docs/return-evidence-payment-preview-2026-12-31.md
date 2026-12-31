# Corroborated return evidence: disposable advisory preview contract

Continuation of f3ec467e874efac9bb315cdeecbcb02c66b7832b. No hosted activation, migration, schema bridge, customer route, payment provider call, refund, inventory change or production change.

The existing Test product-return preview now accepts an explicit server-only
`automationEvidenceMode: 'corroborated-preview-rehearsal'`. The usual locked
capture, delivered-item verification and accepted purchase-policy read are
still required. This mode must not be combined with capacity holds and never
falls back to the pre-existing synthetic inspection. No real marketplace
reader or payment mapping has been installed.

The trusted reader contract must supply the exact independently recorded
marketplace receipt (`corroboration`) and a separately reviewed binding
(`inspectionBinding`) to an independently assigned payment inspection
identity. The binding matches account, provider order, order/item/request,
evidence identity, canonical receipt digest, policy revision, release, scope
and disclosure digest. It must not be reconstructed from a client request,
generated from the marketplace evidence ID or self-issued from arbitrary
receipt data. The digest checks integrity of an already trusted receipt;
it is not a signature or proof of provenance. Future work must establish
an authorized reader and durable, unique mapping across the separate
disposable databases before actual evidence is consumed.

Only an independently corroborated damaged, wrong-item or misdescribed
claim may be mapped. Specialist review, missing or conflicting evidence,
incorrect quantity, timestamps or policy identities fail closed. Risk must
be checked after corroboration; the existing planner independently checks
delivery, current classification and policy, accepted eligible reasons,
payment/quantity and monetary limits. A candidate is advisory only.

**Policy constraint:** the current accepted purchase-policy mapper permits
only changed-mind automation. Corroborated problem claims therefore remain
manual under the existing policy. A hypothetical explicitly approved problem
reason is used solely in a unit fixture to exercise the positive contract.
No expansion of purchase terms or customer entitlement is proposed or made.

Existing synthetic capacity tests are unchanged. The payment rehearsal adds
a regression that a synthetic fixture inspection is not accepted as reviewed
marketplace evidence in the opt-in mode. A new focused test suite checks
the explicit preview gate, receipt binding, chronology, policy/current-review,
risk and payment fail-closed cases.

Next: independently review policy reason coverage and design the authorized,
durable one-to-one reader/identity mapping with provenance, replay protection,
and separate disposable database tests. Do not enable in hosted environments.
