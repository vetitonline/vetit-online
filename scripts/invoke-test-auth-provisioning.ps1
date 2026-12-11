[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('administrator','reviewer','seller','provider','buyer')][string]$Role,
    [switch]$Provision,
    [switch]$RequestPilotOtp,
    [string]$OtpOrigin,
    [switch]$InboxDeliveryVerified
)

$ErrorActionPreference = 'Stop'
$project = 'apfyfmokcynqiaxqvvxx'
$root = Join-Path $env:LOCALAPPDATA 'VetitOnline/Private'
$credentialsPath = Join-Path $root 'test-auth-replacement.clixml'
$inboxesPath = Join-Path $root 'test-inboxes.clixml'
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
foreach ($file in @($credentialsPath, $inboxesPath)) {
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw 'Private Test credentials or inboxes have not been staged.' }
    $acl = Get-Acl -LiteralPath $file
    $allowed = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) |
        Where-Object AccessControlType -eq Allow)
    if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $sid -or
        !$allowed.Count -or @($allowed | Where-Object { $_.IdentityReference.Value -ne $sid }).Count) {
        throw 'Private Test file access is not limited to the current Windows account.'
    }
}
if ($Provision -and $Role -ne 'administrator' -and !$InboxDeliveryVerified) {
    throw 'Finish OTP delivery verification for the administrator pilot before provisioning other roles.'
}
if ($RequestPilotOtp -and ($Provision -or $Role -ne 'administrator' -or !$OtpOrigin)) {
    throw 'Pilot OTP requires the administrator role and a Test web origin, in a separate call after provisioning.'
}

$credentials = Import-Clixml -LiteralPath $credentialsPath
$inboxes = Import-Clixml -LiteralPath $inboxesPath
$saved = @{}
try {
    if ($credentials.ProjectRef -ne $project -or $inboxes.ProjectRef -ne $project -or
        $credentials.AuthSecretKey -isnot [Security.SecureString] -or
        $credentials.ManagementApiToken -isnot [Security.SecureString] -or
        $inboxes.$Role -isnot [Security.SecureString]) {
        throw 'The private files do not match the selected role and verified Test project.'
    }
    if (!$Provision -and !$RequestPilotOtp) {
        Write-Output "Private prerequisites are staged for the Test $Role role. No hosted operation was performed."
        return
    }
    $environment = @{
        SUPABASE_URL = "https://$project.supabase.co"
        VETIT_VERIFIED_TEST_PROJECT_REF = $project
        VETIT_VERIFIED_TEST_PROJECT_NAME = 'Vetit Online Test'
        VETIT_ALLOW_CLOUD_TEST_WRITES = 'I_UNDERSTAND_TEST_PROJECT_WRITES'
        SUPABASE_ACCESS_TOKEN = [Net.NetworkCredential]::new('', $credentials.ManagementApiToken).Password
        VETIT_TEST_AUTH_SECRET_KEY = [Net.NetworkCredential]::new('', $credentials.AuthSecretKey).Password
        VETIT_TEST_IDENTITY_EMAIL = [Net.NetworkCredential]::new('', $inboxes.$Role).Password
    }
    if ($RequestPilotOtp) { $environment.VETIT_TEST_OTP_ORIGIN = $OtpOrigin }
    foreach ($name in $environment.Keys) {
        $saved[$name] = [Environment]::GetEnvironmentVariable($name)
        Set-Item -LiteralPath "Env:$name" -Value $environment[$name]
    }
    $entryPoint = Join-Path $PSScriptRoot 'provision-test-identity.mjs'
    if ($RequestPilotOtp) {
        $developmentEnv = Join-Path $PSScriptRoot '../.env.development.local'
        & node "--env-file=$developmentEnv" $entryPoint --pilot-otp
        if ($LASTEXITCODE -ne 0) { throw 'The Test pilot did not accept the OTP request.' }
    } else {
        & node $entryPoint $Role
        if ($LASTEXITCODE -ne 0) { throw 'Auth provisioning did not confirm creation. Inspect Test before retrying.' }
    }
} finally {
    foreach ($name in $saved.Keys) {
        if ($null -eq $saved[$name]) { Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue }
        else { Set-Item -LiteralPath "Env:$name" -Value $saved[$name] }
    }
    foreach ($item in @($credentials,$inboxes)) {
        foreach ($property in $item.PSObject.Properties) {
            if ($property.Value -is [Security.SecureString]) { $property.Value.Dispose() }
        }
    }
    Remove-Variable environment -ErrorAction SilentlyContinue
}
