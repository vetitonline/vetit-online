# Isolated India Test marketplace acceptance fixtures

`marketplace-acceptance-20261228.json` is synthetic input data, not a database seed or evidence that any hosted account, listing, approval, uploaded photo or slot exists. Do not use in production, outreach or real payments.

## Activation sequence

- Follow the dated Test activation checkpoint and the existing recovery/release guards. Require a fresh private Test backup and verified isolated restore before hosted schema or data writes. Verify exact deployed Test revision, project and app roles.
- Resolve real Test category and species IDs from the current approved taxonomy by slug. The embedded taxonomy is a read-only 28 December snapshot, not a source of database IDs. Never use the offline unit test UUIDs on a host.
- Use approved dedicated Test identities for each owner slot; start with `pilot-seller` and `vet-provider`. Confirm ownership, reviewer scope and Test identity availability before creating any further business. Do not use real contacts, invent credential/verification evidence, share credentials, or directly insert/alter authenticated roles or approval states.
- Follow the seller/provider onboarding and draft flows. Map business and location IDs from those actual flows. Enter prices in rupees in seller forms; the seller parser converts to paise. The service draft normalizer expects integer paise. Add variants using the existing SKU path, then stock through the approved inventory workflow. A zero-stock variant must remain unavailable; if initial stock creation requires positive stock, leave that variant unstocked or use the supported stock adjustment flow.
- Each product has a distinct fictional AI-generated studio image in `images/`, with byte size, dimensions and SHA-256 recorded in `images/manifest.json`. These small (313–314 pixel) images are for Test upload, rendering and navigation only, not real seller photography or production catalogue approval. Use the normal image upload/validation flow and verify the actual storage/object association and rendered images before declaring acceptance. Do not substitute real seller assets or fabricate upload receipts. The prior recovery, account and approval gates remain in force.
- Veterinary care is the only observed active service category. The five proposed categories are blocked pending approved admin/category activation, including their species links. Do not silently map them to veterinary care. Use provider location and category IDs only after real Test activation. Create slots at the specified day offset relative to the approved Test date, in Asia/Kolkata, through the approved booking workflow.
- Use the independent reviewer/publication flow. Check draft invisibility, publication visibility, availability and out-of-stock behaviour in the actual protected Test API and website. Do not manufacture approval or publication evidence.
- Run a single populated browser acceptance pass followed by the consolidated physical iPhone and Android review. Never send real payments, messages, fulfilment or service bookings to actual businesses from these fixtures.

Run the focused offline validation with `node --test tests/marketplace-acceptance-fixtures.test.mjs` from the repository root. It validates fixture shapes and pricing against existing application normalizers; it does not test a live browser, database, authorization, storage, or booking workflow.


## Exact published fixture API check (after activation)

Do not run this before actual independent reviewer publication and a matching, approved Test API deployment. The earlier `check:test-runtime` checks service reachability/sample presence, not identity. Use the targeted command below once the selected fixture scope is populated; do not rerun prior successful runtime checks solely to prove sample identity.

Prepare a private JSON receipt outside the repository from the actual approved listing IDs; do not guess IDs, copy unit-test IDs, or put account IDs, credentials or signed links in it. The only top-level fields are:

- `version`: 1 for listing details only, 2 for listing details plus exact public appointment times, or 3 for both plus exact approved fixture photo bytes (recommended for populated acceptance); `environment`: "isolated-test-only"; `projectRef`: "apfyfmokcynqiaxqvvxx"; `revision`: exact 40-character clean deployed commit.
- `scope`: "initial" (seven initial seller products and veterinary service) or "expanded" (all fourteen products and all six services).
- `products`: object mapping every selected manifest product key to its actual published listing UUID; `services`: the equivalent complete service key-to-listing-UUID object. Keys are the manifest keys; for the initial scope the product keys are bowl, litter-tray, sponge-filter, calf-bucket, willow-tunnel, dog-food and cat-food; the service key is vet.
- For versions 2 and 3, add only `approvedTestDate` (actual approved India Test date in YYYY-MM-DD format) and `slots` (every selected service key mapped to the corresponding real available slot UUID created through the approved provider workflow). The scheduled start is derived from the manifest day offset and India local time, with the manifest duration. Expired, outside-window, missing or duplicate slot evidence is rejected before requests.
- Review receipts and approvals separately. This file identifies published listings to check; it does not approve or publish them.

```sh
node scripts/check-test-published-fixtures.mjs /path/to/private-receipt.json
```

The command validates the receipt and clean revision before any request. It checks Test metadata and revision headers, then executes at most 9 requests for the initial scope or 21 for expanded: one exact public catalogue detail per product and one city/postcode/category-filtered service discovery query per service. Versions 2 and 3 add one exact availability lookup per selected service (maximum 10 requests total for initial or 27 for expanded); this checks the expected future India start/end and slot identifier only after the service details match. Version 3 also reads each matched product’s signed PNG through the exact Test storage origin and listing-specific path, capped at the pinned manifest size with timeout and no redirect, cookies or account credentials. It verifies PNG dimensions and SHA-256 against the approved fixture files in memory (maximum 17 total requests for initial or 41 for expanded); no image or signed link is saved or logged. It validates exact returned IDs, title, description, seller/provider, category, public product species and price/variant labels, INR, Test signed photo reference and alt text, service city, delivery mode, price, duration and appointment-required flag. It refuses redirects, stops the API pass on API transport or revision failure, and records bounded photo retrieval failures separately. Results expose fixture keys and bounded status reasons, never signed links, IDs or response bodies.

Exit 0 means only the selected public fixture **details** matched (plus exact public slot details for versions 2 and 3, and exact image bytes for version 3); 2 is incomplete/mismatched or blocked; 1 means no check started because input or checkout was invalid. Independent publication/review, photo rendering on browser/phone (and photo bytes if using version 1 or 2), stock/zero-stock behavior, actual slot capacity, conflict handling and appointment lifecycle, protected browser, authenticated role and matching native/device evidence remain separate required checks. No email, payment or hosted data write is performed.

The ten focused offline scenario tests use synthetic HTTP responses, with real committed fictional PNG bytes in the image verification cases: `node --test tests/test-published-fixtures.test.mjs`. They do not establish hosted availability.

## Prepare draft requests without retyping the fixture catalogue

After the recovery and reviewed Test release gates are met, obtain a new read-only snapshot of the approved active Test taxonomy (stable slug, actual ID, category kind/status and actual category-species links). Independently sign in as each dedicated fixture owner and read the private seller catalogue or provider services workspace through the existing authenticated application. Do not capture bearer tokens, cookies, account IDs, real customer information or private business fields in the snapshot. Do not use a service-role client as the seller.

The offline draft preparer accepts a private snapshot JSON file with these exact top-level fields:

- `version`: 1; `environment`: "isolated-test-only"; `projectRef`: "apfyfmokcynqiaxqvvxx"; `revision`: exact clean development/Test build SHA reviewed for this Test activation; `scope`: "initial" (seven product drafts plus veterinary service) or "expanded" (fourteen products and six services).
- `taxonomy`: `animals` array of objects with only `id`, `slug`, `active` (boolean); `categories` array of objects with only `id`, `slug`, `kind`, `status` and `speciesIds` (array of actual category-linked animal UUIDs). Use the approved Test taxonomy and IDs from a fresh read, never the synthetic UUIDs in offline tests. Inactive species, non-active categories and missing links block candidates.
- `owners`: an object keyed by all fixture owner slot keys in the selected scope. Each seller entry has exactly `businessId` and `catalogue` (the private `data` object from GET /api/seller/catalogue with its business, category, animal and existing product records). Each provider entry has exactly `businessId`, `locationId` and `provider` (the private `data` object from GET /api/seller/provider-services). The dedicated Test seller workspace must have only the exact fictional business, and the provider must have the fictional business and one exact approved city/state/PIN location. No shared/multi-business operator or guessed ID is accepted.

Use private encrypted storage outside the Git checkout with access restricted to the operator (Windows: verify restricted ACLs). The command refuses to overwrite an existing file:

```sh
node scripts/prepare-test-fixture-drafts.mjs /private/test-read-snapshot.json /private/new-draft-plan.json
```

It resolves actual IDs against both the taxonomy snapshot and each role-scoped workspace and reuses the actual seller and provider input validators. It prepares native seller `save` and provider draft-create payloads; no network client or apply mode exists. Exact existing draft/product details are recognised without generating a duplicate command. Ambiguous SKU/title matches, changed category/species, unavailable provider location or an existing service without verifiable editable details are blocked rather than overwritten. Stock targets, photo filenames/alt text, and slot instructions are separate follow-up information, not executable operations or receipts. Zero stock is preserved in the desired stock target and no availability is inferred.

Exit 0 means the offline preparation is complete for the selected scope, 2 means some candidates are blocked, and 1 means the private plan was not generated. Output is only counts and status; the private plan contains the selected business/listing IDs and synthetic draft payloads. Use the actual verified seller/provider session, re-read current state and review every intended command before one submission through the existing app, then independently verify its receipt. Do not auto-retry, bulk apply from the file or treat it as permission, actual hosted activation, publication or approval. The existing reviewer, image, stock, slot and recovery gates remain authoritative. Four focused offline scenario tests: `node --test tests/prepare-test-fixture-drafts.test.mjs`.
