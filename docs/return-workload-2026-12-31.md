# Staff return workload dashboard

The existing staff return queue is paginated oldest-first, 25 rows at a
time. For high-volume operations the new optional workload panel gives
full-record counts for the seven existing durable stages, direct stage
links, oldest **request creation** time rendered in India time, and counts
of the signed-in staff member's own requests where another staff member
is required. It does not infer the age in a stage, customer eligibility,
provider settlement, refund payable amounts or a completed refund.

The new read-only RPC is a separate disposable-loopback proposal after
`customer-return-safety.proposal.sql`. It reuses the constrained non-login
return intake runtime role, the existing staff predicate and RLS. It
returns only aggregate stage counts, own counts and oldest timestamps,
never request, customer, order, payment or inspection identifiers. It
adds no underlying table privileges and performs no workflow, stock or
payment mutation. The web normalizer requires all seven stages, safe
exact counts, consistent total and timestamps. Missing or malformed
summary results do not disable the existing queue or its normal controls.
Counts and the queue page are separate reads and can change between
requests; do not use counts as an action decision.

The new flag `VETIT_TEST_RETURN_WORKLOAD=false` is disabled by default.
It requires the exact isolated Test origin and all four existing return
intake/decision/progress/safety flags. No production setting was changed.
The separate batch-review backend is still an internal disposable
candidate preflight; the stage dashboard does not expose or execute
automatic refunds. Connecting the authoritative locked review source and
atomic refund/budget reservation remains a separate approved task.

Focused Node tests cover the complete stage list, zero and large queues,
gating, malformed data, aggregate-only SQL and the page contract. The
existing isolated PostgreSQL marketplace test additionally compares the
full summary with the real seven-stage read, including 26 requests over
two pages, own counts under actual staff claims, anonymous/non-admin/
service role denials, and post-cleanup recovery of the initial counts.
The UI remains English like the existing staff return page; translated
admin copy belongs in the existing one-language-at-a-time rollout.
