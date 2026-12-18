# Vetit Online development handover

## Shared checkout

Use `codex/development-readiness-2026-10-21` in vetitonline/vetit-online. Check the current branch and working files before editing. The Windows monitor checks every five minutes when running. It backs up the remote branch before deciding whether the checkout can advance. A verified Git backup can therefore coexist with a paused checkout.

For a handover, compare the latest GitHub branch SHA, the laptop HEAD and the development branch in `D:\Vetit\GitBackups\development.git`. Check the time of the latest successful cycle. The backup covers committed Git history only. Local edits, Expo sessions, secrets and database backups are separate. The December 18 setup preserved local work in a private snapshot and stash. Review before reusing any of it. Leave those copies intact.

## Verified development checkpoints

- 0c26bad added price review recovery and mobile price details.
- 5e269e4 added reviewer confirmation and seller submission checks. Simulated UI coverage only. Hosted seller submission, publication and photo readback still need verification.
- f79de3c added order history improvements and the offline stock candidate. Ordering and payments remain disabled.
- The accompanying stock race harness passed on PostgreSQL 17.11 with two independent connections. It checks competing buyers after commit and rollback, duplicate attempts and concurrent consumption. It also runs the single-session SQL checks.

## Reproducing the offline test

Use a new disposable local PostgreSQL instance with an empty vetit_stock_scratch database, user vetit_test and a throwaway password on 127.0.0.1 port 53672. In a scratch directory with pg 8 installed, copy docs/offline and both src/lib/commerce/checkout-quote.js and src/lib/commerce/selection-quote.js with their repository paths preserved. Set VETIT_SCRATCH_PASSWORD in the temporary process environment and run `node docs/offline/stock-race.mjs`. This creates a schema and leaves synthetic records in that disposable database. Use a fresh database for a repeat run.

## Next integration work

The offline fixed-price and variant adapter now reuses the shared checkout calculation, compares seller, title and price with synthetic offers, and tests reservation to saved order. The PostgreSQL test covers two pack sizes under one listing, repeated selections, unavailable options and independent stock. Supply trusted seller and variant data from the server before hosted integration. The live v1 price review still groups by listing. Update web and native carts and the API together before enabling option selection. Validate current prices and seller eligibility server-side. Keep price review read-only. The offline order prototype now binds a held attempt to one buyer and order. PostgreSQL 17.11 tests covered a forced item insert failure after stock deduction, concurrent retries, offer eligibility and retained item snapshots. Replace the synthetic offer table with a verified catalogue mapping and enforce authenticated buyer identity at the server boundary before any integration. Only an INR subtotal is recorded. Delivery, tax, payment, refunds and fulfilment are outstanding. Ten minutes is a provisional hold duration. No hosted stock schema, role grants, payment integration or device acceptance is implied by the offline tests.

Keep changes on the development branch. Hosted writes, production changes and main branch merges need separate approval.
