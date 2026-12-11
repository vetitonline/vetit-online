[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$historyPath = (Get-PSReadLineOption).HistorySavePath
if (-not (Test-Path -LiteralPath $historyPath -PathType Leaf)) {
    throw 'The current PowerShell host has no saved PSReadLine history file.'
}
$secret = Read-Host 'Enter the exposed value to match the exact saved history line' -AsSecureString
try {
    if ($secret.Length -eq 0) { throw 'No matching value supplied.' }
    $value = [System.Net.NetworkCredential]::new('', $secret).Password
    $pattern = '(?m)^' + [regex]::Escape($value) + '(?:\r?\n|\z)'
    $original = [IO.File]::ReadAllText($historyPath)
    $count = [regex]::Matches($original, $pattern).Count
    if ($count -eq 0) {
        Write-Output 'No exact standalone line matched. No history file was changed.'
        return
    }
    $filtered = [regex]::Replace($original, $pattern, '')
    $pending = Join-Path (Split-Path -Parent $historyPath) ([guid]::NewGuid().ToString('N') + '.tmp')
    [IO.File]::WriteAllText($pending, $filtered)
    if ([IO.File]::ReadAllText($historyPath) -cne $original) {
        Remove-Item -LiteralPath $pending
        throw 'History changed during cleanup. Close other PowerShell sessions and retry.'
    }
    [IO.File]::Replace($pending, $historyPath, [NullString]::Value)
    Write-Output "Removed $count exact saved history line(s)."
}
finally {
    $secret.Dispose()
    Remove-Variable value,pattern,original,filtered -ErrorAction SilentlyContinue
}
