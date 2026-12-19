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

Web and native carts now identify a line by listing and optional variant. Existing browser carts with fixed-price products are still supported. Product details offer active options from the published India catalogue. Price review re-reads the current seller, listing and option price on the server, rejects unavailable options, and returns an INR item subtotal. It uses the same selection calculation as the offline stock and order adapter. Price review does not check, hold or deduct stock.

The next integration is to connect the offline reservation and order foundation to a verified catalogue mapping and authenticated buyer identity. The existing PostgreSQL 17.11 evidence covers independent stock for two pack sizes, repeated selections, concurrent retries and a forced item-insert rollback. Ten minutes remains a provisional hold duration. Hosted stock schema, role grants, stock and order acceptance, delivery, tax, sandbox payment, refunds and fulfilment are outstanding. Keep live checkout disabled. Verify variant carts with actual published Test products on web and both physical phones once fixture publication is available.

Keep changes on the development branch. Hosted writes, production changes and main branch merges need separate approval.
