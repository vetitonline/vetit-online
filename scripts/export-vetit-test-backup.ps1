[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PoolerHost,
    [Parameter(Mandatory)][string]$OutputParent,
    [switch]$PromptPassword,
    [switch]$Preflight,
    [string]$RootCertificate,
    [string]$PostgresBin = 'D:/VetitTestTools/Postgres17/pgsql/bin'
)

$ErrorActionPreference = 'Stop'
$project = 'apfyfmokcynqiaxqvvxx'
if ($PoolerHost -notmatch '^aws-[0-9]+-eu-west-1\.pooler\.supabase\.com$') {
    throw 'Use the eu-west-1 Session pooler hostname from the Vetit Online Test Connect panel.'
}
$passwordFile = Join-Path ([Environment]::GetFolderPath('ApplicationData')) 'postgresql/pgpass.conf'
if ($PromptPassword -and $Preflight) { throw 'Choose either Preflight or PromptPassword.' }
if (-not $Preflight -and -not $PromptPassword -and -not (Test-Path -LiteralPath $passwordFile -PathType Leaf)) {
    throw 'The PostgreSQL per-user password file is required.'
}
$parent = Get-Item -LiteralPath $OutputParent
$workspace = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
for ($ancestor = $parent; $null -ne $ancestor; $ancestor = $ancestor.Parent) {
    if ($ancestor.FullName -eq $workspace -or
        (Test-Path -LiteralPath (Join-Path $ancestor.FullName '.git')) -or
        ($ancestor.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Use an existing private, non-symlink directory outside source control.'
    }
}
if (-not $parent.PSIsContainer) { throw 'OutputParent must be a directory.' }

$environment = @{
    PGPASSFILE = $(if ($Preflight -or $PromptPassword) { 'NUL' } else { $passwordFile })
    PGPASSWORD = $null
    PGHOSTADDR = $null
    PGSERVICE = $null
    PGSERVICEFILE = $null
    PGSYSCONFDIR = $null
    PGOPTIONS = $null
    PGCONNECT_TIMEOUT = '15'
    PGSSLMODE = 'verify-full'
    PGSSLROOTCERT = $(if ($RootCertificate) { (Resolve-Path -LiteralPath $RootCertificate).Path } else { 'system' })
    PGGSSENCMODE = 'disable'
}
$saved = @{}
$connection = @('-h', $PoolerHost, '-p', '5432', '-U', "postgres.$project", '-d', 'postgres', '-w')

# Keep the archive export independent from Storage evidence so a metadata
# permission or collection error cannot discard an otherwise usable backup.
# These snapshots only contain aggregates/security digests, never object paths.
function Write-StorageInventory([string]$Destination) {
    $inventorySql = Join-Path $PSScriptRoot 'test-storage-recovery-inventory.sql'
    $inventoryOutput = & (Join-Path $PostgresBin 'psql.exe') @connection -X -A -t -q -v ON_ERROR_STOP=1 -f $inventorySql 2>$null
    if ($LASTEXITCODE -ne 0) { throw 'Storage inventory collection failed.' }
    $inventoryJson = ($inventoryOutput -join "`n").Trim()
    $inventory = $inventoryJson | ConvertFrom-Json
    if ($inventory.format -ne 1 -or -not $inventory.capturedAt -or $null -eq $inventory.objectCount) {
        throw 'Storage inventory returned an invalid result.'
    }
    $inventoryJson | Set-Content -LiteralPath $Destination -Encoding UTF8
}

try {
    foreach ($name in $environment.Keys) {
        $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
        if ($null -eq $environment[$name]) {
            Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
        } else {
            Set-Item -LiteralPath "Env:$name" -Value $environment[$name]
        }
    }
    if ($Preflight) {
        $clientVersion = & (Join-Path $PostgresBin 'psql.exe') --version
        $dumpVersion = & (Join-Path $PostgresBin 'pg_dump.exe') --version
        if ($clientVersion -notmatch '\b17\.' -or $dumpVersion -notmatch '\b17\.') {
            throw 'PostgreSQL 17 psql and pg_dump are required.'
        }
        $probe = & (Join-Path $PostgresBin 'psql.exe') @connection -X -A -t -c 'show server_version_num' 2>&1
        if ($LASTEXITCODE -ne 0 -and ($probe -join ' ') -match 'no password supplied') {
            Write-Output "$clientVersion and $dumpVersion reached the Test pooler password challenge over verified TLS."
            return
        }
        throw "Unexpected Test pooler preflight result: $($probe -join ' ')"
    }
    if ($PromptPassword) {
        $secret = Read-Host 'Vetit Online Test database password' -AsSecureString
        try {
            if ($secret.Length -eq 0) { throw 'No password entered.' }
            $env:PGPASSWORD = [System.Net.NetworkCredential]::new('', $secret).Password
        }
        finally { $secret.Dispose() }
    }
    $version = & (Join-Path $PostgresBin 'psql.exe') @connection -X -A -t -v ON_ERROR_STOP=1 -c 'show server_version_num'
    if ($LASTEXITCODE -ne 0 -or $version -notmatch '^17[0-9]{4}$') {
        throw 'Test connection or PostgreSQL 17 version check failed.'
    }
    $suffix = [guid]::NewGuid().ToString('N')
    $directory = New-Item -ItemType Directory -Path (Join-Path $parent.FullName "vetit-test-$suffix")
    try {
        Write-StorageInventory (Join-Path $directory.FullName 'storage-before.json')
    } catch {
        Write-Warning 'Pre-export Storage inventory unavailable; review required. Continuing database export.'
    }
    $started = [DateTime]::UtcNow
    $archive = Join-Path $directory.FullName 'database.dump.partial'
    & (Join-Path $PostgresBin 'pg_dump.exe') @connection --format=custom --no-tablespaces --file=$archive
    if ($LASTEXITCODE -ne 0) { throw 'Test export failed. The partial artifact is not a backup.' }
    & (Join-Path $PostgresBin 'pg_restore.exe') --list $archive > $null
    if ($LASTEXITCODE -ne 0) { throw 'Archive catalogue validation failed.' }
    Rename-Item -LiteralPath $archive -NewName 'database.dump'
    $archive = Join-Path $directory.FullName 'database.dump'
    $exportedAt = [DateTime]::UtcNow
    try {
        Write-StorageInventory (Join-Path $directory.FullName 'storage-after.json')
    } catch {
        Write-Warning 'Post-export Storage inventory unavailable; keep the archive and review separately.'
    }
    [ordered]@{
        projectRef = $project
        startedAt = $started.ToString('o')
        exportedAt = $exportedAt.ToString('o')
        serverVersion = $version
        archiveSha256 = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash
        archiveBytes = (Get-Item -LiteralPath $archive).Length
        restoreVerified = $false
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $directory.FullName 'export-evidence.json') -Encoding UTF8
    Write-Output $directory.FullName
}
finally {
    foreach ($name in $saved.Keys) {
        if ($null -eq $saved[$name]) {
            Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
        } else {
            Set-Item -LiteralPath "Env:$name" -Value $saved[$name]
        }
    }
}
