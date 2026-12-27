# Vetit Online: directory-to-provider conversion

## Agreed launch model (27 December 2026)

Prepare nationwide business-directory coverage in major cities and state capitals, then expand geographically. Basic directory visibility and public business contact are separate from a verified provider account and online appointments. Let owners claim or correct/remove a listing, verify ownership and credentials independently, set their own prices and availability, then enable booking/payment only after the established provider gates. A contact click is not a booking, call outcome or sale. Report these measures separately, with privacy review and aggregation. Keep the free directory as a discovery and acquisition channel; demonstrate registered partner value with convenient booking, reminders, calendar and reporting, confirmed appointments and repeat business.

The agreed introductory offer is 0% Vetit commission and no mandatory subscription for 90 days after public launch. Later service and product commission proposals and optional subscriptions are not approved or active. No automatic expiry-to-paid transition. Gateway costs, tax, commercial notices, fee calculations, provider settlement and refunds require separate approval. A free directory entry creates no obligation to pay.

## Offline candidate preparation (implemented)

This tool prepares private research only, without accessing a network or database. It does **not** generate listings, verify business contact or source rights, invite businesses, authorize public use, claim a profile, or enable appointment booking.

1. Gather from a source for which public business contact can be independently established; record the original source and date. Do not scrape or bulk copy third-party listings where reuse is not permitted. Use `directory-discovery` only for a provisional lead with reuse still unreviewed. Confirm against an authorized source before further use. Use a publicly advertised business contact, never a private/home contact or identity document. For individual dog walkers, obtain appropriate authorization before publication.
2. Keep input and output outside the shared repository, in appropriately protected local storage. Provide an array of up to 500 records (under 1 MiB). Example below uses synthetic values, never a real listing:
   ```json
   [
     {
       "name": "Synthetic Groomer",
       "category": "grooming",
       "city": "Chennai",
       "state": "Tamil Nadu",
       "businessPhone": null,
       "website": "https://example.invalid/",
       "sourceUrl": "https://example.invalid/contact",
       "sourceType": "business-website",
       "checkedOn": "2026-12-27",
       "publicContactConfirmed": true,
       "reuseBasis": "not-reviewed"
     }
   ]
   ```
   Categories: veterinary-clinic, animal-hospital, grooming, daycare, boarding, dog-walking, pet-training, livestock-veterinary. Source types: business-website, business-provided, licensed-feed, directory-discovery. Reuse basis: not-reviewed, business-authorised, license-reviewed. These are research annotations, not Vetit verification or legal approval. URLs use HTTPS without query, fragment or credentials; the preparer does not visit them. State uses canonical app research spelling, and location/category mapping to production taxonomy is a later gate. Use Indian public business phone (+91/ten digits) or public business website.
3. Run `node scripts/prepare-service-directory.mjs INPUT.json OUTPUT.json YYYY-MM-DD` with today's research review date. Output is exclusive-create, owner-only on POSIX, never overwrites a prior export; on failure, inspect local files before another attempt. Possible duplicate row numbers flag exact normalized name/city/state, phone or website matches. Shared switchboards and branches can be legitimate; no automatic merging. A valid batch is marked research-only, unpublished, unverified, not bookable.
4. Run only the new targeted checks with `node --test tests/service-directory-candidates.test.mjs`. Tests use synthetic records and disposable files.

## Remaining release gates

- Review authorized-source use, retention, privacy and contact correction/removal policy prior to admitting any real candidate into a restricted staff registry. Do not commit research data to GitHub.
- Create a separate staff review model, durable identity/duplicate review and audit trail; no direct writing to existing verified provider tables. Staff review must confirm source reuse authorization, public business contact, current details and city/category mapping.
- Define contact-only directory publishing and distinct unclaimed badge and visibility, separate from verified provider discovery and appointment endpoints. Secure claim ownership through existing onboarding, use an explicit claim review for conflicting claims, and never grant verified status or booking controls through directory import alone.
- Implement a privacy-reviewed aggregate conversion measurement model (listing views, contact clicks, actual requests/bookings and repeat bookings separately), explicit opt-outs and correction/removal, truthful service pricing, no synthetic reviews or availability.
- Validate actual RLS/authorization, no unclaimed bookings, no fabricated availability, no charge activation, then web, iOS and Android Test device acceptance and owner release approval.

No actual public directory data has been imported, published or messaged. No hosted schema or runtime change.

## Offline review handoff (implemented)

Run `node scripts/review-service-directory.mjs template BATCH.json REVIEW.json` to produce an exclusive-create private review template. The template carries the complete canonical research row, exact batch and row fingerprints, duplicate clues and initially blank decisions. Edit only reviewerRef (an internal non-sensitive reference), reviewedOn, decision, four review checks, duplicateDisposition and note. No real credentials, contact data, or sensitive evidence in notes; use a private reference where necessary. All rows need a decision: ready-for-staff-intake, hold or exclude.

For ready-for-staff-intake the reviewer must confirm source rights, public business contact, current details, location/category; a directory-discovery or not-reviewed reuse annotation remains blocked until re-researched from an authorized source and re-prepared. Possible duplicates must have a reasoned distinct disposition before intake; duplicate rows are excluded, unresolved rows held. Review notes required. No candidate snapshots or row order may be changed in review; corrections require a new prepared batch and review. Run `node scripts/review-service-directory.mjs validate BATCH.json REVIEW.json RECEIPT.json YYYY-MM-DD` with an explicit current review date. Receipt is private, references exact row hashes, and is not authenticated reviewer identity, durable approval, publication authorization, ownership verification or permission to book. Do not commit any real input, review, receipt or evidence to GitHub. Both commands create outputs exclusively; invalid returns do not produce a receipt. The staff database registry and real reviewer authorization remain separate work. Tests: `node --test tests/service-directory-review.test.mjs`.

## Private staff intake registry (unapplied disposable proposal)

`supabase/test-project/service-directory-intake.proposal.sql` adds a separate private-schema append-only research registry, guarded to a named loopback disposable database only. It has no publication, provider, claims, price, booking or fee mutation. Two public invoker wrappers call private-schema functions owned by a no-login least-privilege role. Exact authenticated administrator app-metadata and expected actor are required; the table is not directly accessible to authenticated/anonymous callers and RLS restricts the limited writer. A confirmed intake records one strict candidate and batch/row fingerprints with a unique request ID; same actor and identical replay returns the existing receipt, different actor/data/request conflicts. No automatic merge, no verification or publication approval. Fingerprints are supplied reference identifiers, not proof of source rights or authenticated return; the application integration must recompute them from the exact original prepared batch and completed review, and independently authenticate staff. The DB receipt remains private; staff must review current evidence and role policies before any actual Test activation. Test-only SQL rehearsal asserts role denial, exact replay/conflicts, candidate gates and isolation from synthetic provider/bookings/payments, in a dedicated runner without the unrelated commerce suite. Local PostgreSQL unavailable; isolated GitHub CI run 52137637479 passed at checkpoint 8733e8e. No hosted schema was applied.


## Test-only staff intake API (implemented, not activated)

`POST /api/admin/service-directory-intake` accepts a JSON object with exactly `expectedActor` (the current authenticated staff UUID), `requestId` (a fresh UUID retained for reconciliation), `row` (one-based), `batch` (the full canonical prepared batch), `review` (the completed exact review template, not the offline receipt), and `confirmed: true`. Maximum body size is 512 KiB; prepare smaller independent batches when necessary. The endpoint is disabled by default: only the exact Test Supabase URL and server-only `VETIT_TEST_DIRECTORY_INTAKE=true` enable it. Do not set this flag or install the SQL in any hosted environment until separately authorized; the current SQL proposal remains disposable-only. Browser same-origin cookie authentication and explicit verified administrator app metadata are mandatory; native bearer requests, other users, mismatched actors, malformed reviews, held rows and cross-origin requests are denied before database mutation. The API revalidates the entire reviewed document against today's server date, extracts only the selected allowed fields, and invokes the actor-scoped RPC. After a write it freshly authenticates the same administrator and independently compares the exact persisted record with the requested data and initial database response. Only then is a minimal private receipt returned, with publication, verification and booking always false. No contact data or review notes appear in the response. If a write or readback is ambiguous, keep the request ID and exact documents; no automatic retry occurs. An explicit exact replay with the same actor and request ID is the reconciliation mechanism (never generate a second ID after an unclear write). Conflict is reported separately. The SQL registry stores the intake actor and candidate reference hashes; the offline reviewer reference is not independently authenticated, and original documents and evidence still need restricted retention. No public provider entry or booking is created. The administrator upload/confirmation interface, evidence retention workflow and hosted Test integration remain pending. Four targeted API tests passed locally; the branch workflow covers the directory chain only. No deployment or database changes were performed.
