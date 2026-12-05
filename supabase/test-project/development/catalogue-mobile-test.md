# Vetit Test catalogue and mobile fixtures

Target only the dedicated Vetit Test project `apfyfmokcynqiaxqvvxx`. Before activation, Test had no catalogue readers, active India market, taxonomy, listings or listing-image objects. The eleven reader tables had RLS enabled. Both caller roles had table SELECT on ten relations and public-column SELECT on `businesses`. Neither role could select `businesses.legal_name`. The `listing-images` bucket was private and reads were gated by publication/membership policies.

The approved reader migrations are recorded in the hosted Test ledger as `20261205104248` and `20261205104431`. The taxonomy seed added two species, three categories, six species links and the active India market. Existing RLS subqueries also read three columns on `business_memberships` as anonymous callers. The [Test-only permission migration](20261205104935_test_catalogue_anon_membership_policy_dependencies.sql), hosted ledger `20261205105137`, enables that evaluation with column-level access and an explicit restrictive denial of all anonymous membership rows. It leaves the authenticated self-read policy in place. Both catalogue APIs, category filtering and the web browse pages returned HTTP 200 after activation. Anonymous membership reads returned zero rows, and private-column and table-wide grants remained absent.

1. Confirm Test identity, existing RLS and SELECT privileges, and no conflicting catalogue functions or extension schema. Apply the two reviewed repository migrations in order, `20261024134913_public_catalogue_page` then `20261024151034_catalogue_indexed_search_cursor`, only with explicit Test approval. These use invoker privileges and add the indexes required by the page and cursor readers. Preserve the original policies, business column grants, seller restrictions and private bucket. An absent older migration in the hosted ledger is not a reason to replay the historical chain.
2. Run [the separate Test taxonomy seed](catalogue-mobile-test-seed.sql) only after approval. It inserts the India market and named Test taxonomy where missing and fails on incompatible existing taxonomy. Verify the list and cursor endpoints return HTTP 200 with the new taxonomy, and anonymous membership queries return zero rows. An empty product page is valid until a listing has been published.
3. Use an authorized Test seller and provider to create these fixtures through the application. Use an authorized reviewer and the existing Test publication workflow. Verify an active, verified seller, approved India availability and an INR price. Do not insert directly into Storage or change publication policies to make tests pass.

| Fixture | Values |
| --- | --- |
| Product | Test Steel Feeding Bowl, fixed price ₹499, Dogs, Test Feeding Accessories |
| Seller photo | A real authorized photo of the fixture product, uploaded through the seller flow before publication. Record the actual listing slug for the Maestro catalogue flow. |
| Service | Test Vet Consultation, Test Veterinary Care, Pune, PIN 411001, public Test provider location and appointment availability |

Check the exact product slug on `/products/<slug>` and `/api/catalog?product=<slug>`. Fetch the returned image URL and confirm it serves the uploaded bytes. Check anonymous shoppers cannot see drafts, hidden photo metadata or private business fields. Run the [mobile tests](../../../mobile/README.md#repeatable-mobile-tests) against the same Test backend. A service or product that has not passed the existing publication process cannot satisfy the native acceptance flows.

### Seller and provider fixture readiness

The hosted Test checkpoint has working public catalogue readers and fixture taxonomy. It has zero Auth users, businesses, memberships, listings and listing-image objects. The current seller routes require `save_seller_product_v2` and `submit_seller_product_v2`. The review routes require `moderation_open`, `moderation_decide` and `admin_listing_queue`. None were installed during the fixture preflight. The older unversioned seller functions do not implement the current save and approval contracts.

Before provisioning the fixture accounts, reconcile a Test-only release from the hosted migration ledger. In particular, review the catalogue revision guard and the durable, business-scoped moderation dependencies. The seller integration harness also needs a secure Test Auth admin connection and its fixture RPC. Once those prerequisites are verified, provision separate Test identities through Auth and use the existing seller, provider and reviewer workflows. Keep the real fixture photo out of Git and upload it with the seller session.

References: [Supabase migrations](https://supabase.com/docs/guides/deployment/database-migrations), [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security), [Storage access control](https://supabase.com/docs/guides/storage/security/access-control).
