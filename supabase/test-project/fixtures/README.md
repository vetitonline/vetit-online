# Isolated India Test marketplace acceptance fixtures

`marketplace-acceptance-20261228.json` is synthetic input data, not a database seed or evidence that any account, listing, approval, photo or slot exists. Do not use in production, outreach or real payments.

## Activation sequence

- Follow the dated Test activation checkpoint and the existing recovery/release guards. Require a fresh private Test backup and verified isolated restore before hosted schema or data writes. Verify exact deployed Test revision, project and app roles.
- Resolve real Test category and species IDs from the current approved taxonomy by slug. The embedded taxonomy is a read-only 28 December snapshot, not a source of database IDs. Never use the offline unit test UUIDs on a host.
- Use approved dedicated Test identities for each owner slot; start with `pilot-seller` and `vet-provider`. Confirm ownership, reviewer scope and Test identity availability before creating any further business. Do not use real contacts, invent credential/verification evidence, share credentials, or directly insert/alter authenticated roles or approval states.
- Follow the seller/provider onboarding and draft flows. Map business and location IDs from those actual flows. Enter prices in rupees in seller forms; the seller parser converts to paise. The service draft normalizer expects integer paise. Add variants using the existing SKU path, then stock through the approved inventory workflow. A zero-stock variant must remain unavailable; if initial stock creation requires positive stock, leave that variant unstocked or use the supported stock adjustment flow.
- Each photo entry is a distinct filename and synthetic image brief, **not an existing image file**. Generate authorised sample product images, use the normal image upload/validation flow and verify the actual storage/object association and rendered images before declaring acceptance. Do not substitute real seller assets or fabricate upload receipts.
- Veterinary care is the only observed active service category. The five proposed categories are blocked pending approved admin/category activation, including their species links. Do not silently map them to veterinary care. Use provider location and category IDs only after real Test activation. Create slots at the specified day offset relative to the approved Test date, in Asia/Kolkata, through the approved booking workflow.
- Use the independent reviewer/publication flow. Check draft invisibility, publication visibility, availability and out-of-stock behaviour in the actual protected Test API and website. Do not manufacture approval or publication evidence.
- Run a single populated browser acceptance pass followed by the consolidated physical iPhone and Android review. Never send real payments, messages, fulfilment or service bookings to actual businesses from these fixtures.

Run the focused offline validation with `node --test tests/marketplace-acceptance-fixtures.test.mjs` from the repository root. It validates fixture shapes and pricing against existing application normalizers; it does not test a live browser, database, authorization, storage, or booking workflow.
