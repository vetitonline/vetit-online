[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Repository,
    [Parameter(Mandatory)][string]$Node,
    [switch]$Install
)

$ErrorActionPreference = 'Stop'
$state = Join-Path $env:LOCALAPPDATA 'VetitOnlineSync'
$worker = Join-Path $env:LOCALAPPDATA 'VetitOnlineSync-v1.mjs'
$hostPath = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
$startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'VetitOnlineSync.cmd'
$pinned = Join-Path $state 'supervisor.ps1'
$marker = '@rem Vetit Online development monitor supervisor v2'

if ($Install) {
    $Repository = (Resolve-Path -LiteralPath $Repository).Path
    $Node = (Resolve-Path -LiteralPath $Node).Path
    if (($Repository + $Node + $pinned + $hostPath) -match '[^\x20-\x7e]|[%!"&|<>^]') {
        throw 'Unsupported path for the Windows Startup entry.'
    }
    $reviewedWorker = Join-Path $Repository 'scripts/vetit-windows-sync.mjs'
    if ((Get-FileHash -LiteralPath $worker).Hash -cne (Get-FileHash -LiteralPath $reviewedWorker).Hash) {
        throw 'Installed worker differs from the reviewed repository script.'
    }
    $existing = Get-Content -LiteralPath $startup -Raw
    if (!$existing.StartsWith('@rem Vetit Online development monitor v1') -and !$existing.StartsWith($marker)) {
        throw 'The Startup entry is not a recognized Vetit monitor.'
    }
    New-Item -ItemType Directory -Path $state -Force | Out-Null
    if (Test-Path -LiteralPath $pinned) {
        if ((Get-FileHash -LiteralPath $pinned).Hash -cne (Get-FileHash -LiteralPath $PSCommandPath).Hash) {
            throw 'A different supervisor is already pinned.'
        }
    } else {
        [IO.File]::Copy($PSCommandPath, $pinned, $false)
    }
    $entry = @($marker, '@echo off', ('"{0}" -NoLogo -NoProfile -NoExit -ExecutionPolicy RemoteSigned -File "{1}" -Repository "{2}" -Node "{3}"' -f $hostPath, $pinned, $Repository, $Node), '') -join "`r`n"
    if ($entry -cne $existing) {
        $id = [guid]::NewGuid().ToString('N')
        $pending = Join-Path $state ('VetitOnlineSync-' + $id + '.pending')
        $previous = Join-Path $state ('VetitOnlineSync-' + $id + '.previous')
        [IO.File]::WriteAllText($pending, $entry, [Text.Encoding]::ASCII)
        [IO.File]::Replace($pending, $startup, $previous)
    }
    Write-Host 'Per-user Windows Startup entry verified.'
    return
}

$Host.UI.RawUI.WindowTitle = 'Vetit Online - Development sync'
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$mutex = [Threading.Mutex]::new($false, "Local\VetitOnlineSyncSupervisor-$sid")
$owned = $false
try {
    try { $owned = $mutex.WaitOne(0) }
    catch [Threading.AbandonedMutexException] { $owned = $true }
    if (!$owned) {
        Write-Host 'The Vetit backup supervisor is already running.'
        return
    }

    $log = Join-Path $state 'status.log'
    function Write-Status([string]$Message) {
        Write-Host $Message
        try { Add-Content -LiteralPath $log -Value $Message -Encoding UTF8 -ErrorAction Stop }
        catch { Write-Host 'Vetit status log is unavailable.' }
    }

    $delay = 5
    while ($true) {
        Write-Status "[$([DateTime]::UtcNow.ToString('o'))] Starting Vetit backup worker."
        $uptime = [Diagnostics.Stopwatch]::StartNew()
        try {
            Set-Location -LiteralPath $Repository
            & $Node $worker --watch $Repository 2>$null | ForEach-Object { Write-Status $_ }
            $result = "exit code $LASTEXITCODE"
        } catch {
            $result = 'launch or output failure'
        }
        if ($uptime.Elapsed.TotalSeconds -ge 300) { $delay = 5 }
        Write-Status "[$([DateTime]::UtcNow.ToString('o'))] Backup worker stopped ($result). Retrying in $delay seconds. Close this window to stop monitoring."
        Start-Sleep -Seconds $delay
        $delay = [Math]::Min(60, $delay * 2)
    }
} finally {
    if ($owned) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
