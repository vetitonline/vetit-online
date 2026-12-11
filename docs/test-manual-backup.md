# Vetit Online Test manual recovery

The owner confirmed that Vetit Online Test is on the Free plan and has no scheduled backups. Use a manual logical export from project `apfyfmokcynqiaxqvvxx`. The release gate requires evidence of a successful export and an isolated restore of that artifact.

On 10 December 2026, the existing PostgreSQL 17.11 Windows tools completed a synthetic custom-format dump and transaction-wrapped restore into a newly created database in a separate loopback-only cluster. Verification found one fixture row, RLS enabled, the expected policy and the expected SELECT grant. The cluster was stopped after the check. The hosted Test archive and its restore remain pending.

## Export

1. Open [Test Connect](https://supabase.com/dashboard/project/apfyfmokcynqiaxqvvxx?showConnect=true) and select Session pooler. Verify the project reference and use the displayed eu-west-1 hostname, port 5432, database `postgres` and user `postgres.apfyfmokcynqiaxqvvxx`. In the Windows PostgreSQL password file `%APPDATA%\postgresql\pgpass.conf`, add an exact host, port, database and user entry using the existing Test database password. Restrict file access to your Windows account. Escape literal colons and backslashes in the password with a backslash. Keep the password file out of Git, chat and command arguments.
2. Choose an existing private directory on encrypted local storage outside the repository and any shared or synced directory. Run `scripts/export-vetit-test-backup.ps1 -PoolerHost <dashboard-host> -OutputParent <private-directory>` from PowerShell. The script uses the existing PostgreSQL 17 Windows binaries by default and requires certificate verification. It writes the custom-format archive into a unique directory and creates a hash and export receipt after validating the archive catalogue.
3. If the native dump encounters Supabase-managed permissions or extension compatibility issues, keep the failure recorded and use the [Supabase CLI roles, schema, data and migration-history export](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore). Preserve custom Auth and Storage schema changes separately when using that route. Capture any required custom roles and role memberships without password verifiers. A database archive alone does not include cluster-level roles.

If the per-user file is unavailable, run the same command with `-PromptPassword` in a visible PowerShell window. The masked prompt takes one entry and supplies it to the PostgreSQL tools through the current process environment. The script restores that environment when it finishes.

For the confirmed Test Session pooler, supply `-RootCertificate <path-to-Supabase-CA>` using the [Supabase CA referenced in the official connection guide](https://supabase.com/docs/guides/integrations/build-a-supabase-oauth-integration/database-token-access-for-trusted-partners#step-4-connect). Run with `-Preflight` before opening the password prompt. A successful preflight reports that PostgreSQL 17 reached the authentication challenge with full TLS verification. The export clears inherited libpq service settings and restores them on exit.

## If a password was entered at the ordinary shell prompt

In the affected PowerShell window, run `Set-PSReadLineOption -HistorySaveStyle SaveNothing` and close that window. From a fresh PowerShell window of the same host type, run `scripts/remove-exposed-powershell-history.ps1` and enter the exposed value only at its masked prompt. The helper removes exact standalone matches from that host's saved history and reports the count. Close any other affected terminal tabs to clear their visible scrollback. History cleanup does not revoke the credential or remove copies in transcripts or backups.

After owner approval, rotate the database password for Test project `apfyfmokcynqiaxqvvxx` in Supabase Database Settings. Identify Test direct and pooler clients before the change, update their private credential stores, then verify a new-password connection over full TLS and confirm the old password fails on a fresh connection. Review Test database connection logs around the exposure window. Keep application Auth passwords, API keys and Production settings out of this rotation unless separately identified as affected.

## Restore and verify

1. Verify the archive hash and inspect its catalogue privately with `pg_restore --list`. Review extensions, cron jobs, webhooks and foreign connections before restoring. Use a new loopback-only local PostgreSQL 17 cluster with outbound access blocked and matching extensions and roles. If the archive needs Supabase-managed extensions or schemas unavailable on Windows, use an isolated local Supabase stack following the official guide. Verify the destination host, port and new database name before any restore.
2. Restore into the new database with `pg_restore --exit-on-error --single-transaction`, passing the verified local connection explicitly. Keep the original archive intact. An extension, schema, ACL or dependency error means the restore is incomplete. Investigate it on the disposable target before accepting recovery evidence.
3. Compare the source and restored migration ledger, representative table counts, constraints, RLS policies, ownership and grants. Check catalogue reads as anonymous and authorized roles on the isolated target. Verify the required Auth and Storage metadata separately. Record UTC export and restore timestamps, archive digest, isolated destination identity, validation results, retention and operator review in private evidence. Only then update the release receipt with verified recovery references.

## Recover separately

- Auth database records, if included, contain sensitive data. Verify Auth schema coverage without logging user records. Record provider, redirect, SMTP and signing configuration separately. Use local-only credentials and settings in the rehearsal.
- Inventory Storage bucket settings and object counts. Export any actual object bytes through the Storage API or its supported S3 interface, then verify sizes and hashes separately. SQL captures metadata only.
- Record Edge Functions, secrets, Data API exposure settings, integrations, Realtime settings and external subscriptions separately. Reference secrets through the local vault. Keep hosted delivery, payment and messaging integrations disconnected during restore validation.
