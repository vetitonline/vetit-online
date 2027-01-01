# Return policy eligibility gate — 1 January 2027

Continuation of `55199517cf7e9d620887faeaa90d9398899781c2`. Private disposable preview only; no customer-facing terms, rejection, payment, stock, database migration or hosted configuration changes.

The payment rehearsal now separates purchase-policy eligibility from source inspection, risk, amount and quantity approval. A locked preview checks the immutable accepted purchase snapshot, exact current policy release, line and claim scope, eligible reason and return window before contacting the independent marketplace evidence reader. The full planner repeats the policy gate after the source read using the later database clock. Policy eligibility alone is not a candidate or execution authority. Batch summaries retain the exact manual-review reason without candidate monetary fields.

| Claim / policy situation | Current advisory handling |
| --- | --- |
| Ordinary item, change of mind, in exact accepted window, current matching release | May proceed to independent inspection, risk, capture, quantity and limit checks; not an approval |
| Damaged, wrong item or not as described, even with verified receipt | `reason_not_approved_for_automation`; staff review and appropriate remedy |
| Outside the accepted automation window | `return_window_requires_review`; staff review, not an automatic customer rejection |
| Explicitly disabled ordinary-item purchase automation | `purchase_policy_automation_disabled`; staff review |
| Sensitive, consumable or unclassified | Specialist/manual review; no routine approval, dispatch or restock |
| Unknown reason, conflicting or stale scope, missing policy, ambiguous delivery | Staff review |

The schema-v1 accepted policy projection permits only change-of-mind automation; marketplace corroboration currently covers problem claims only. Therefore **no currently supported marketplace-source reason has both live-source corroboration and purchase-policy automation eligibility**. The new gate makes that limitation explicit and does not expand eligible reasons, change customer rights, or substitute a synthetic inspection. Existing synthetic changed-mind successes remain rehearsal-only. Product problem claims retain their existing staff remedy route.

## Remaining activation prerequisites

1. Develop and review independent change-of-mind inspection criteria, including quantity, condition, safe disposition and binding to the exact accepted ordinary-item policy; no automatic restock.
2. Separately review reason-specific policy terms, localized disclosure, acceptance versioning and limits before adding any problem-reason automated lane. Do not reinterpret an existing v1 acceptance as a broader policy. Preserve existing customer support access.
3. Verify the complete approved-source / paid-order path in disposable environments, then obtain an explicit activation decision covering the target environment, review roles, budget, stop conditions, rollback and monitoring. Keep execution disabled until the exact capture, fresh source authorization, authoritative ledger reservation and idempotent provider reconciliation are connected and verified.
4. Continue other launch work independently; do not make manual-return capability or unrelated modules contingent on automated refund activation.

Focused unit tests cover all three problem reasons, exact window boundary, disabled or malformed terms, current release changes, missing inspections and batch triage. The combined PostgreSQL rehearsal additionally checks that out-of-policy problem claims never call the separate source reader or create financial/inventory records. The paired authorization rehearsal continues to verify the exact source receipt, withdrawal and replay protection.
