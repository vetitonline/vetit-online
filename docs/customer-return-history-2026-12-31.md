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

A separately gated GET API and shared native client are prepared for the
iOS/Android screen. The native gateway requires a verified bearer route
and the server requires the exact expected account; the client verifies
the allowed Test API origin and returned account. The dedicated native
UI and matching physical-device acceptance remain to be implemented;
this revision does not advertise a new native screen. English website
copy follows existing order pages; shared English/Hindi labels respect
the one-language-at-a-time approach.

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
