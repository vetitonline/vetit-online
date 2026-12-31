# Customer return history — isolated Test foundation

The website Account page now offers a Return requests entry when
`VETIT_TEST_RETURN_HISTORY=true` and the existing intake, decision and
progress flags are enabled on the exact isolated Test origin. The new
page reads at most 20 own requests newest first, with a timestamp and
request-ID keyset cursor for older pages. It shows the recorded reason,
quantity, request date and customer-safe workflow status, with an exact
link back to the corresponding order. No return progress is represented
as money returned, a shipment event or a refund approval. No external
notifications are sent.

A separately gated GET API and shared native client serve the iOS/Android
Account Return requests screen. The native gateway requires a verified bearer route
and the server requires the exact expected account; the client verifies
the allowed Test API origin and returned account. The native Account entry is default-off and requires the exact Test
project, opt-in flag and verified clean-build revision. It paginates
through the same owner-only API and opens the exact order in the existing
native order view, without a website handoff for a verified signed-in
native account. History and selected detail are discarded on account or
foreground changes; cancelled or late responses cannot repopulate the
previous account's list. The controller independently re-verifies the
session before and after reads. Matching live Test and physical-device
acceptance remain pending. English website copy follows existing order
pages; shared English/Hindi labels respect one language at a time.

The additive read-only RPC and owner-history index are disposable
loopback proposals, not a hosted migration. It explicitly filters to
`auth.uid()` even for staff, reuses the existing constrained role and
customer request projection, does not grant any additional underlying
table permissions, and never returns internal policy, reviewer,
inspection-reference or payment data. The history request and RPC
cannot mutate a workflow, payment, inventory, parcel or refund record.
Role tests cover cross-customer and privileged staff isolation, anonymous
and service role denial, original customer receipts, 31 records across
two deterministic pages with timestamp ties, and restoration after
synthetic fixture cleanup.

Release remains gated on exact Test migration packaging, recent verified
database and Storage recovery, authorised fixtures/deployment, and
populated browser/native acceptance. No live Test or production
settings, data or deployments are changed by this code.
