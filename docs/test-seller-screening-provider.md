# Isolated seller screening gateway: integration contract

This module connects the existing moderation worker to an explicitly approved
evidence gateway for **one ordinary seller application in Vetit Online Test**.
It is not enabled, deployed, or scheduled by adding the code to the repository.
It does not create policies, edit reviewer permissions, change migrations, write
Production data, publish a listing, or confer legal approval.

## Preconditions before a real run

- Approve a specific trusted gateway and its content and legal evidence processes,
  data-sharing/privacy arrangements, scope, and costs (if any).
- Use a server-side Supabase client constructed against the exact isolated Test
  URL from `test-endpoints.js`, with the approved service-role credentials
  supplied securely at runtime. Never put a secret in Git, browser/mobile code,
  public environment variables, configuration in this document, or logs.
- Obtain the exact current case ID, business ID, revision, policy UUID and
  policy version from the authorised Test screening context. The run refuses
  different sellers, changed evidence, credentials-required/regulated cases,
  non-Indian markets, and non-pilot policies.
- Configure a public HTTPS gateway origin and two distinct approved paths with
  separate bearer tokens. Use a stable `test_...` issuer for audit correlation.
  Pass `config.enabled: true` only after the actual provider is approved.
- The caller invokes `runTestSellerScreening({projectUrl,client,target,config})`
  from `src/lib/moderation/test-screening-provider.server.js` on the server.
  No worker is started automatically and no new web or mobile endpoint exists.

## Approved one-shot operator execution

After approval and secure runtime configuration, the server operator may run
`node scripts/run-test-seller-screening.mjs`. It refuses implicit activation
and never reads a saved environment file or accepts arguments on the command line.

Required environment variable names (values must be configured securely):

- `VETIT_TEST_SCREENING_RUN_APPROVED` (exactly `YES` after approval)
- `VETIT_TEST_SUPABASE_URL`, `VETIT_TEST_SUPABASE_SERVICE_ROLE_KEY`
- `VETIT_TEST_SCREENING_CASE_ID`, `VETIT_TEST_SCREENING_BUSINESS_ID`,
  `VETIT_TEST_SCREENING_POLICY_ID`, `VETIT_TEST_SCREENING_POLICY_VERSION`,
  `VETIT_TEST_SCREENING_REVISION`
- `VETIT_TEST_SCREENING_APPROVED_ORIGIN`, `VETIT_TEST_SCREENING_ISSUER`
- `VETIT_TEST_SCREENING_CONTENT_PATH`, `VETIT_TEST_SCREENING_CONTENT_TOKEN`
- `VETIT_TEST_SCREENING_LEGAL_PATH`, `VETIT_TEST_SCREENING_LEGAL_TOKEN`

Exit 0 means both provider checks produced bound passed receipts; it does not
mean the seller is approved. Exit 2 means at least one required check did not
pass. Exit 1 means execution stopped; check the existing case status before
retrying. A partial evidence write is possible if a later check fails. The
runner prints only redacted check statuses and never outputs credentials.

## Provider contract (version 1)

Each check has a distinct configured HTTPS POST endpoint. Requests carry
`protocolVersion: 1`, `requestId`, `check`, `caseId`, `subjectId`, `businessId`,
`kind: "seller"`, `market: "IN"`, `policyId`, `policyVersion`, and `revision`.
Only the content check also receives the seller's actual text from the existing
screening context. The legal check receives identifiers only; the approved
evidence provider must resolve its own authorised verification evidence for the
exact seller and policy. Neither endpoint receives a Supabase credential or
private identity document from this module. If the provider cannot independently
evaluate the evidence, it must return unavailable or uncertain, never passed.

The gateway must authenticate requests, enforce the agreed scope, actually
perform its check, persist the trusted evidence under the request ID, and
return JSON echoing **every** binding field (except text). Additionally return:

- `status`: `passed`, `failed`, `uncertain`, or `unavailable`.
- `evidenceRef`: opaque gateway evidence identifier (8–100 letters, numbers,
  underscores or hyphens). The gateway retains the underlying evidence in its
  own appropriately protected audit record keyed by request ID.
- `validUntil`: future ISO timestamp no more than 24 hours away.

The transport requires a matching receipt and bounds JSON to 8 KiB, rejects
redirects, never retries, and strips raw responses and diagnostics. The existing
worker further caps validity to one hour and uses the same random request ID in
the protected database audit event. The database checks current case revision,
policy and authorization when accepting evidence. Missing/invalid evidence does
not pass. The raw receipt is not stored in the marketplace database.

An actual trusted provider and verified legal evidence are still required.
Do not use a dummy endpoint or scripted `passed` response against a real Test
case. Synthetic receipts in unit tests only exercise the contract in memory.
The ordinary seller requires independent reviewer approval after screening has
passed. Product images, professional credentials, and regulated cases remain
outside this pilot, and must have separately approved evidence sources.

## Targeted validation

Run `node --test tests/test-screening-provider.test.mjs` locally without secrets
or network access. The existing `test:moderation-session` script includes these tests. The
tests use an in-memory RPC client and mock fetch; they do not validate any live
gateway or modify the Test database.
