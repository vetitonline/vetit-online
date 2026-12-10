[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PoolerHost,
    [Parameter(Mandatory)][string]$OutputParent,
    [switch]$PromptPassword,
    [string]$PostgresBin = 'D:/VetitTestTools/Postgres17/pgsql/bin'
)

$ErrorActionPreference = 'Stop'
$project = 'apfyfmokcynqiaxqvvxx'
if ($PoolerHost -notmatch '^aws-[0-9]+-eu-west-1\.pooler\.supabase\.com$') {
    throw 'Use the eu-west-1 Session pooler hostname from the Vetit Online Test Connect panel.'
}
$passwordFile = Join-Path ([Environment]::GetFolderPath('ApplicationData')) 'postgresql/pgpass.conf'
if (-not $PromptPassword -and -not (Test-Path -LiteralPath $passwordFile -PathType Leaf)) {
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
    PGPASSFILE = $passwordFile
    PGPASSWORD = $null
    PGHOSTADDR = $null
    PGSERVICE = $null
    PGOPTIONS = '-c default_transaction_read_only=on'
    PGCONNECT_TIMEOUT = '15'
    PGSSLMODE = 'verify-full'
    PGSSLROOTCERT = 'system'
}
$saved = @{}
$connection = @('-h', $PoolerHost, '-p', '5432', '-U', "postgres.$project", '-d', 'postgres', '-w')

try {
    foreach ($name in $environment.Keys) {
        $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
        [Environment]::SetEnvironmentVariable($name, $environment[$name], 'Process')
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
    $started = [DateTime]::UtcNow
    $suffix = [guid]::NewGuid().ToString('N')
    $directory = New-Item -ItemType Directory -Path (Join-Path $parent.FullName "vetit-test-$suffix")
    $archive = Join-Path $directory.FullName 'database.dump.partial'
    & (Join-Path $PostgresBin 'pg_dump.exe') @connection --format=custom --no-tablespaces --file=$archive
    if ($LASTEXITCODE -ne 0) { throw 'Test export failed. The partial artifact is not a backup.' }
    & (Join-Path $PostgresBin 'pg_restore.exe') --list $archive > $null
    if ($LASTEXITCODE -ne 0) { throw 'Archive catalogue validation failed.' }
    Rename-Item -LiteralPath $archive -NewName 'database.dump'
    $archive = Join-Path $directory.FullName 'database.dump'
    [ordered]@{
        projectRef = $project
        startedAt = $started.ToString('o')
        exportedAt = [DateTime]::UtcNow.ToString('o')
        serverVersion = $version
        archiveSha256 = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash
        archiveBytes = (Get-Item -LiteralPath $archive).Length
        restoreVerified = $false
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $directory.FullName 'export-evidence.json') -Encoding UTF8
    Write-Output $directory.FullName
}
finally {
    foreach ($name in $saved.Keys) {
        [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process')
    }
}
