[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$project = 'apfyfmokcynqiaxqvvxx'
$root = Join-Path $env:LOCALAPPDATA 'VetitOnline/Private'
$original = Join-Path $root 'test-auth.clixml'
$replacement = Join-Path $root 'test-auth-replacement.clixml'
if (Test-Path -LiteralPath $replacement) { throw 'A replacement is already staged. Verify that file first.' }
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
foreach ($path in @($root, $original)) {
    $acl = Get-Acl -LiteralPath $path
    $allowed = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) |
        Where-Object AccessControlType -eq Allow)
    if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $sid -or
        !$allowed.Count -or @($allowed | Where-Object { $_.IdentityReference.Value -ne $sid }).Count) {
        throw 'Private Test configuration permissions could not be verified.'
    }
}
$config = Import-Clixml -LiteralPath $original
if ($config.ProjectRef -ne $project -or $config.ManagementApiToken -isnot [Security.SecureString]) {
    throw 'The saved Test project or Management token format does not match.'
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$receipt = Join-Path $root ('auth-key-check-' + [guid]::NewGuid().ToString('N') + '.json')
$form = [Windows.Forms.Form]::new()
$form.Text = 'Vetit Online TEST - Verify Auth Secret'
$form.ClientSize = [Drawing.Size]::new(580, 215)
$form.StartPosition = 'CenterScreen'
$form.ShowInTaskbar = $true
$form.TopMost = $true
$heading = [Windows.Forms.Label]::new()
$heading.SetBounds(12, 12, 556, 46)
$heading.Text = "Vetit Online Test ($project). Paste the sb_secret_ key from Test Settings > API Keys."
$entry = [Windows.Forms.TextBox]::new()
$entry.SetBounds(12, 62, 556, 26)
$entry.UseSystemPasswordChar = $true
$entry.MaxLength = 512
$verifyButton = [Windows.Forms.Button]::new()
$verifyButton.SetBounds(12, 96, 145, 32)
$verifyButton.Text = 'Verify and save'
$feedback = [Windows.Forms.Label]::new()
$feedback.SetBounds(12, 140, 556, 62)
$form.Controls.AddRange(@($heading, $entry, $verifyButton, $feedback))
$form.AcceptButton = $verifyButton

function Write-Outcome([string]$phase, [string]$message, [int]$httpStatus = 0, [string]$gatewayCode = '') {
    [ordered]@{projectRef=$project; phase=$phase; httpStatus=$httpStatus; gatewayCode=$gatewayCode; utc=[DateTime]::UtcNow.ToString('o')} |
        ConvertTo-Json | Set-Content -LiteralPath $receipt -Encoding utf8
    $feedback.Text = $message
    $feedback.Refresh()
}

$verifyButton.Add_Click({
    $key = $null
    $secret = $null
    $phase = 'input'
    try {
        $verifyButton.Enabled = $false
        $key = $entry.Text.Trim()
        $entry.Clear()
        if ($key -cnotmatch '^sb_secret_[A-Za-z0-9_-]+$') {
            Write-Outcome 'format-rejected' 'Paste the Test key from the Secret keys section, then try again.'
            return
        }
        $phase = 'network'
        Write-Outcome 'checking' 'Checking the key against Vetit Online Test...'
        $requestOptions = @{
            Uri = "https://$project.supabase.co/auth/v1/admin/users?page=1&per_page=1"
            Headers = @{apikey=$key}
            UserAgent = 'VetitOnline-TestAuthVerifier/1.0'
            MaximumRedirection = 0
            SkipHttpErrorCheck = $true
            TimeoutSec = 12
        }
        $result = Invoke-WebRequest @requestOptions
        if ($result.StatusCode -ne 200) {
            $gatewayCode = [string]@($result.Headers['sb-error-code'])[0]
            if ($gatewayCode -cnotmatch '^[A-Z][A-Z0-9_]{0,79}$') { $gatewayCode = '' }
            $diagnostic = if ($gatewayCode) { " $gatewayCode." } else { '' }
            Write-Outcome 'api-rejected' "Vetit Online Test rejected this key (HTTP $($result.StatusCode)).$diagnostic" $result.StatusCode $gatewayCode
            return
        }
        $phase = 'save'
        $secret = ConvertTo-SecureString $key -AsPlainText -Force
        [pscustomobject]@{ProjectRef=$project;AuthSecretKey=$secret;ManagementApiToken=$config.ManagementApiToken} |
            Export-Clixml -LiteralPath $replacement -NoClobber
        $entry.Enabled = $false
        Write-Outcome 'saved' 'Verified and saved. The original encrypted configuration is preserved.' 200
    } catch {
        try { Write-Outcome "$phase-failed" "The $phase step failed. No credential value was recorded." }
        catch { $feedback.Text = 'Unable to write the private verification receipt.'; $feedback.Refresh() }
    } finally {
        if ($secret) { $secret.Dispose() }
        Remove-Variable key,result,secret,requestOptions -ErrorAction SilentlyContinue
        $verifyButton.Enabled = $entry.Enabled
    }
})
$form.Add_Shown({ Write-Outcome 'ready' 'Paste the Test key when ready.'; $form.Activate(); $entry.Focus() })
try { [void]$form.ShowDialog() }
finally {
    $entry.Clear()
    $form.Dispose()
    if ($config.AuthSecretKey -is [Security.SecureString]) { $config.AuthSecretKey.Dispose() }
    $config.ManagementApiToken.Dispose()
}
