# Return inspection evidence — private disposable marketplace candidate

The existing marketplace return intake, decision and inspection records are not
the disposable payment rehearsal records. No cross-database bridge is installed.

The new proposal runs only against the named loopback disposable marketplace
database after return progress. It introduces an append-only evidence review with
a distinct evidence ID, request/order/item identity, the exact reported reason,
received quantity, inspection reference, inspection timestamp, inspection
disposition and both inspection and decision policy references. A reviewer
must hold both trusted admin and explicit boolean return-evidence app metadata
claims. The customer, original decision actor and inspector cannot record
this review. Retrying the exact review by its original reviewer returns the
same receipt; conflicting retries are not accepted.

A qualified reviewer must actually corroborate a damaged/wrong-item/
not-as-described claim before marking it `claim_corroborated`. Specialist
inspections, changed-mind or other reasons are excluded from corroboration and
must remain manual review. The record preserves the reported reason even for
manual review; it does not establish medical, legal, financial or product
eligibility. These are conservative rehearsal rules, not a new customer
returns policy or a requirement for staff review of all future routine returns.

The dedicated no-login, no-BYPASSRLS owner cannot read payments or mutate orders,
inventory, existing intake records or its own committed attestations. The
customer's existing history does not expose staff evidence IDs or references.
No UI or hosted feature flag is introduced here; the app does not call these
test-only RPCs. No real reservation, repayment, refund, stock movement or payment
provider action is possible. Historical corroboration remains distinct from
current delivery evidence, purchase-snapshot classification, accepted policy,
payment capture, capacity and financial eligibility checks.

Next: private staff workspace and separately authorized exact-contract mapping
to the payment rehearsal, including current delivery and approved policy checks.
Do not copy return evidence into payment tables or generate financial inspection
IDs from these IDs without that explicit contract. Do not apply this disposable
proposal in hosted environments.
