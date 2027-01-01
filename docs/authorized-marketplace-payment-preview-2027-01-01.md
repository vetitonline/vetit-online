# Authorized marketplace evidence in locked advisory preview — 1 January 2027

Continuation of 7f4c63a126cb7b8a317d284c6a1ab6d222d094f5.

The disposable payment identity registry now distinguishes the original synthetic fixture (null authorization pair) from a marketplace-source authorization (unique authorization ID plus exact source receipt fingerprint). Both fields are immutable within the independently reviewed proposal, and the existing separate canonical receipt digest, source instance and evidence/payment inspection identifiers are still required. The legacy reader explicitly excludes marketplace-authorized rows.

A new private locked reader looks up only the exact approved payment binding, independently queries the source database's authorized-evidence function on every assessment, and verifies scope, fingerprints, approval chronology and identities. A withdrawal, missing read, conflict or uncertain transport cannot fall back to old evidence. The source remains a separate named disposable loopback marketplace; the existing hosted configuration is unchanged.

The new opt-in `authorized-marketplace-preview-rehearsal` mode uses a dedicated reader callback, never the synthetic inspection or corroboration returned by the claim/risk reader. It disables all fixture mutation methods and capacity holds. The usual purchase/current policy, delivery, risk, quantity, capture and budget checks remain independent; the currently accepted policy only permits changed-mind automation. A verified damaged-item claim still gets manual review. No reason coverage or customer policy changed.

The paired PostgreSQL rehearsal uses the actual previously recorded and independently authorized marketplace evidence in the existing marketplace test database with a second fresh payment **identity** fixture database; it tests approved mapping, exact digest and source, duplicate authorization prevention, the existing reason-specific policy gate, and re-read after withdrawal. The separate existing combined paid-order rehearsal exercises the new preview mode's no-fallback behavior. This is not a live cross-database bridge, real capture, or proof of payment execution. An in-flight advisory read is a snapshot; a future execution design must recheck current source authorization and handle concurrency before money can move.

Next: policy reason eligibility and a separately approved activation plan; no automatic financial execution, provider action, stock changes or hosted migrations are authorized.
