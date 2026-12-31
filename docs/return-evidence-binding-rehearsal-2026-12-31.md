# Disposable cross-database evidence binding rehearsal

Continuation of 3c223f67f31a7c6172cf448d22291ad229798124. This is **synthetic-only**, not a marketplace bridge or hosted migration.

The payment scratch database now has a proposed identity-to-receipt-digest registry and an independent approval table. Proposal and approval rows are append-only, role-separated, and unique by request, evidence and payment inspection identity. The proposal is scoped to an actual synthetic paid order/item; the approved row references the exact immutable proposal and digest. Client roles cannot read or write the registry. No raw inspection receipt or customer information is copied into the registry. The reviewer role is a rehearsal boundary, not a claim to implement individual staff verification.

A second, fresh loopback database holds an immutable synthetic receipt and separately pinned source instance identity. The private read-only adapter checks both database names and loopback addresses, the exact approved scope and review chronology, the source-instance identity, and the canonical receipt digest. It exposes only the existing advisory preview contract, never an approval, capacity hold, refund, stock update, or provider call. Missing or uncertain data fails closed. There is no cross-database write, FDW, dblink, real marketplace credential, or real staff data.

The combined PostgreSQL rehearsal checks an unapproved mapping is invisible, proposer/reviewer separation, exact digest approval, source immutability, replay rejection, wrong scope/instance, and the existing policy gate under payment locks. The approved synthetic damaged-item mapping remains manual because the purchase snapshot authorizes changed-mind automation only. No policy coverage has been changed.

Next: review the genuine marketplace evidence reader authorization and individual reviewer separation, and define an approved reason-specific customer policy before real evidence can be considered. Do not deploy, run against hosted databases, or activate any financial operation.
