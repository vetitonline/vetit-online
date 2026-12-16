[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Archive,
    [Parameter(Mandatory)][string]$ExportReceipt,
    [Parameter(Mandatory)][string]$RestoreReceipt,
    [string]$PostgresBin = 'D:/VetitTestTools/Postgres17/pgsql/bin'
)

$ErrorActionPreference = 'Stop'
$project = 'apfyfmokcynqiaxqvvxx'
$export = Get-Content -LiteralPath $ExportReceipt -Raw | ConvertFrom-Json
$restore = Get-Content -LiteralPath $RestoreReceipt -Raw | ConvertFrom-Json
if ($export.projectRef -cne $project -or $restore.projectRef -cne $project) {
    throw 'Both receipts must identify the exact Vetit Online Test project.'
}

$archiveFile = Get-Item -LiteralPath $Archive
$digest = (Get-FileHash -LiteralPath $archiveFile.FullName -Algorithm SHA256).Hash
if ($digest -ne $export.archiveSha256 -or $digest -ne $restore.archiveSha256 -or
    $archiveFile.Length -ne $export.archiveBytes) {
    throw 'The archive does not match both recovery receipts.'
}

$pgRestore = Join-Path $PostgresBin 'pg_restore.exe'
$version = & $pgRestore --version
if ($LASTEXITCODE -ne 0 -or $version -notmatch '^pg_restore \(PostgreSQL\) 17\.') {
    throw 'Use the PostgreSQL 17 restore client.'
}

# List metadata only. Never render TOC entries, table data, or command diagnostics.
$toc = & $pgRestore --list $archiveFile.FullName 2>$null
if ($LASTEXITCODE -ne 0) { throw 'The restore client could not read the archive catalogue.' }

[pscustomobject]@{
    TestProjectVerified = $true
    ArchiveMatchesReceipts = $true
    VaultExtensionInArchive = [bool]($toc -cmatch ' EXTENSION - supabase_vault(?: |$)')
    VaultDataEntryInArchive = [bool]($toc -cmatch ' TABLE DATA vault secrets ')
    AuthUsersEntryInArchive = [bool]($toc -cmatch ' TABLE DATA auth users ')
    StorageBucketsEntryInArchive = [bool]($toc -cmatch ' TABLE DATA storage buckets ')
    StorageObjectsEntryInArchive = [bool]($toc -cmatch ' TABLE DATA storage objects ')
    VaultControlPresentForLocalPostgres = Test-Path -LiteralPath (Join-Path $PostgresBin '../share/extension/supabase_vault.control') -PathType Leaf
    PriorReceiptClaimsFullRestore = $restore.fullRestoreVerified -ceq $true
}
