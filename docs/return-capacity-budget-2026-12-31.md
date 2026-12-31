# Routine return capacity — disposable Test rehearsal

The previous batch triage identifies advisory routine candidates. This
revision adds a separate internal **capacity hold**, not a refund or a
return decision. Only the explicitly opted-in synthetic rehearsal mode
of the existing disposable loopback adapter can request one using the
three exact request keys. No API, user action or hosted activation is
provided. The amount, quantity, purchase policy and inspection are
re-evaluated under the existing capture, order and item locks; the
current risk evidence must still be valid before insertion.

The cap is a separately recorded, immutable synthetic INR minor-unit
limit for one provider, Test environment, account and India calendar day.
India time, rather than laptop or database session timezone, determines
the rollover; missing daily configuration and a day change while waiting
fail closed. No real business limit was selected by this implementation.
Two captures compete for the same daily row lock; the after-insert
database trigger atomically increments the constrained held counter
only for a real newly inserted hold, and the adapter reconciles the
counter against the immutable rows. A failed insert or duplicate skipped
insert cannot leave the counter advanced. Exact matching paid order/item
scope and merchandise amount are rechecked by the database; duplicate
requests, captures, items and inspection IDs cannot create second
capacity holds. Replays return a historical hold receipt, not a new or
currently authorized financial decision.

The combined real PostgreSQL rehearsal explicitly blocks the day's
budget row and runs two separate qualifying captures concurrently
against one synthetic 50,000-paise cap. It checks only one hold is
accepted, no duplicate increment, cross-scope replay rejection, cap
exhaustion, direct over-cap insert rejection, immutable evidence, deny
for public client roles and unchanged return, refund and stock ledgers.
The focused offline tests cover midnight, exact key-only commands,
invalid environments, no evidence, opt-in gates, direct SQL contract
and regression of the existing batch preview.

This is not a monetary reservation. The staff-facing intake/inspection
store has not yet been connected to verified financial evidence:
the rehearsal supplies synthetic inspection and risk records only.
There is no capacity release or automatic retry across dates or
multiple payment accounts; any duplicate capture, item or inspection
requires reconciliation. A separately reviewed execution design must
link the actual independent staff evidence, approve per-account risk
limits and their rollover/reconciliation policy, revalidate current
policy, reserve real captured-order and shared risk budgets atomically,
and reconcile provider refunds before any customer-facing completion.
Production and hosted Test data, payments, stock and return status are
untouched.
