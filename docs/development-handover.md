# Vetit Online development handover

## Shared checkout

Use `codex/development-readiness-2026-10-21` in vetitonline/vetit-online. Check the current branch and working files before editing. The Windows monitor checks every five minutes when running. It backs up the remote branch before deciding whether the checkout can advance. A verified Git backup can therefore coexist with a paused checkout.

For a handover, compare the latest GitHub branch SHA, the laptop HEAD and the development branch in `D:\Vetit\GitBackups\development.git`. Check the time of the latest successful cycle. The backup covers committed Git history only. Local edits, Expo sessions, secrets and database backups are separate. The December 18 setup preserved local work in a private snapshot and stash. Review before reusing any of it. Leave those copies intact.

## Backup verification on 20 December 2026 (UTC)

- At 09:32 UTC, the clean laptop checkout, GitHub feature branch and D: bare backup matched `f6e5e350be7eec2c0c2e21d274bd079f1184c3dd`. A new complete-history bundle, `D:\Vetit\GitBackups\development-20261220T093238Z-f6e5e350be.bundle`, passed `git bundle verify`. Its branch tip matched and the bare backup passed `git fsck --connectivity-only`. Bundle SHA-256 is `6c1b533077683798d2ab16ea6a052adb56a0ad7c69214ff86cc23227a169a524`.
- The per-user Startup entry still matched the pinned monitor. The monitor was stopped, and its last recorded successful cycle was 18 December at 18:16 UTC. No matching application crash was recorded around that stop. A single visible monitor was restarted and verified its first check at 09:32:46 UTC. Use the displayed status to check later runs. The bundle is a point-in-time backup and subsequent commits go to the bare backup.
- The Windows-account-restricted snapshot under `%LOCALAPPDATA%\VetitUnfinishedRecovery-*` passed all 31 file hashes and the tracked deletion patch hash. The local stash still points to `6eb842c3`. The active checkout had no uncommitted tracked or untracked development files at the checkpoint.
- The two private Test database archives under `%LOCALAPPDATA%\VetitTestRecovery` matched their recorded hashes and sizes. The 11 December archive was exported at 10:54:55 UTC and its recorded scoped restore was partial. The 17 December archive was exported at 12:54:31 UTC. Its later isolated Vault-capable restore succeeded in the development session, including four Auth users and identities, private listing-image bucket metadata and the synthetic Vault round-trip. The export receipt remains an export record. No database backup or restore was performed during this verification.

## Windows monitor supervision

- The per-user `VetitOnlineSync.cmd` Startup entry opens a visible PowerShell supervisor independently of Codex. It runs the reviewed pinned worker with the same Git branch, working-tree checks, credentials policy, and D: backup path. The previous Startup entry is retained in `%LOCALAPPDATA%\VetitOnlineSync` alongside the supervisor and `status.log`. The launcher uses process-scoped `RemoteSigned` and leaves user and system policies intact.
- The worker still retries operational failures on its five-minute schedule. The supervisor reports unexpected worker exits and restarts it after a delay that doubles from five seconds up to one minute during repeated failures. The supervisor mutex and worker named pipe prevent duplicates. Closing the PowerShell window intentionally stops the monitor until the next sign-in or manual Startup launch.
- On 20 December at 10:05 UTC, a second supervisor was rejected. An intentional stop of the idle worker logged an exit, restarted after five seconds, and verified the D: backup at 10:05:20 UTC. The Startup entry was invoked directly for this check. A full Windows sign-out and sign-in was not performed.

## Verified development checkpoints

- 0c26bad added price review recovery and mobile price details.
- 5e269e4 added reviewer confirmation and seller submission checks. Simulated UI coverage only. Hosted seller submission, publication and photo readback still need verification.
- f79de3c added order history improvements and the offline stock candidate. Ordering and payments remain disabled.
- The accompanying stock race harness passed on PostgreSQL 17.11 with two independent connections. It checks competing buyers after commit and rollback, duplicate attempts and concurrent consumption. It also runs the single-session SQL checks.

## Reproducing the offline test

Use a new disposable local PostgreSQL instance with an empty vetit_stock_scratch database, user vetit_test and a throwaway password on 127.0.0.1 port 53672. In a scratch directory with pg 8 installed, copy docs/offline and both src/lib/commerce/checkout-quote.js and src/lib/commerce/selection-quote.js with their repository paths preserved. Set VETIT_SCRATCH_PASSWORD in the temporary process environment and run `node docs/offline/stock-race.mjs`. This creates a schema and leaves synthetic records in that disposable database. Use a fresh database for a repeat run.

## Next integration work

Web and native carts now identify a line by listing and optional variant. Existing browser carts with fixed-price products are still supported. Product details offer active options from the published India catalogue. Price review re-reads the current seller, listing and option price on the server, rejects unavailable options, and returns an INR item subtotal. It uses the same selection calculation as the offline stock and order adapter. Price review does not check, hold or deduct stock.

The offline checkout adapter now binds requests to a verified buyer identity. It matches the accepted price against the current catalogue, then atomically reserves stock with a server-owned quote snapshot. Confirmation uses only the stored snapshot and rechecks offer eligibility and price. Cancellation releases the buyer's hold, expiry prevents order creation, and duplicate confirmation returns the same order. The PostgreSQL 17 disposable tests covered stale-price rollback, owner isolation, cancellation, expiry, and duplicate confirmation. The earlier PostgreSQL 17.11 checks also cover independent stock for two pack sizes, concurrent retries and a forced item-insert rollback. Ten minutes remains a provisional hold duration.

Next, verify published variant fixtures on web and both physical phones, map orders to the authoritative inventory and seller records, and review hosted Test schema, grants and role acceptance before connecting the checkout adapter. Live checkout stays disabled. Delivery, tax, sandbox payments, refunds, fulfilment and market-specific compliance still gate customer ordering. Location-based services and the full appointment lifecycle require separate populated Test acceptance.

The local authoritative inventory preflight now resolves a selected variant to the verified seller's default inventory row. It rechecks India market approval, active price and variant, and subtracts the recorded reserved quantity without returning warehouse quantities to buyers. It makes no stock writes. An unconfigured default row or untracked fixed-price product cannot pass stock preflight, while fixed-price cart and price review remain compatible. The web seller workspace now reads recent stock and fulfilments using the seller's existing RLS-bound session and active operations membership. A missing stock grant remains unavailable. Cross-business administrator order visibility still needs a reviewed, minimal data boundary.

For one physical session, use the existing Test launcher against the isolated HTTPS Test API with the matching app and API checkpoint. Publish a reviewed two-variant listing with different INR prices, a seller-uploaded photo and default stock rows before the session. On web, iPhone and Android, sign in as the Test buyer, add both variants, adjust one quantity, and compare the reviewed subtotals. Check the unavailable or expired option path from a separate seller session. Keep order placement disabled until the authoritative write and authorization gates pass. In the same session verify seller stock and fulfilment visibility, buyer order isolation, and the existing service discovery and appointment navigation. Run only the Test identities and record physical results separately from browser emulation.

Keep changes on the development branch. Hosted writes, production changes and main branch merges need separate approval.

The administrator Order overview route now has a bounded, read-only Test SQL proposal. It requires verified administrator metadata at the application and database boundaries, and returns only order reference, status, market, amount and date. A missing RPC reports unavailable. It requires a reviewed Test release before hosted acceptance. Buyer and seller order access remain independently scoped.

For the reviewed two-variant fixture, run the existing published acceptance script with `VETIT_TEST_PRODUCT_MODE=two-variants` and the actual Test product slug. This checks two distinct active INR prices, the listing's minimum displayed price, taxonomic search and seller image readback while retaining the existing fixed-price mode. Complete the normal seller upload and approval process before running this gate.

The authoritative reservation candidate now updates `public.inventory_levels.quantity_reserved` atomically for a verified buyer's accepted variant selections. It locks through the same inventory rows that seller adjustments use. Failure on a later variant rolls back earlier holds. Cancellation and explicit expiry release are idempotent. No browser RPC, hosted grants, expiry scheduler or authoritative order writer is installed. The previously tested offline order writer remains separate. Before hosted Test, rehearse the reviewed release against an in-window backup, then verify published variant fixtures and the order lifecycle without activating live payments.

On 20 December, a direct GitHub probe reproduced an intermittent DNS lookup failure. The monitor now reports a sanitized error category and retries transient fetch failures after 10 and 30 seconds without overlapping checks. Authentication and branch errors remain paused. A failed fetch leaves the previous verified backup intact. The visible PowerShell supervisor continues to own the worker.
