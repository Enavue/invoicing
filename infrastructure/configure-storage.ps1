# Fresh Windows profile only. Never merge or replace an existing business.
$ErrorActionPreference = "Stop"
$project = (Get-Item -LiteralPath $PSScriptRoot).Parent.FullName
$root = Join-Path $project "data"
$legacy = Join-Path $env:LOCALAPPDATA "com.enavue.invoicing"
$config = "$legacy.storage"
$documents = [Environment]::GetFolderPath("MyDocuments")
foreach ($path in @($config, $legacy, $root, (Join-Path $documents 'Enavue'), (Join-Path $documents 'Enavue Backups'))) {
    if (Test-Path -LiteralPath $path) { throw "Existing storage found at $path. Stop and verify its contents before migration." }
}
git -C $project check-ignore -q data/exports/probe.csv
if ($LASTEXITCODE -ne 0) { throw "Storage must be excluded from Git." }
$tracked = git -C $project ls-files -- data
if ($LASTEXITCODE -ne 0 -or $tracked) { throw "Unable to verify private storage." }

New-Item -ItemType Directory -Path $root | Out-Null
$acl = Get-Acl -LiteralPath $root
$acl.SetAccessRuleProtection($true, $false)
$principals = @(
    [Security.Principal.WindowsIdentity]::GetCurrent().User
    [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
    [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
)
foreach ($sid in $principals) {
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
}
Set-Acl -LiteralPath $root -AclObject $acl
foreach ($folder in 'backups','exports') {
    New-Item -ItemType Directory -Path (Join-Path $root $folder) | Out-Null
}
New-Item -ItemType File -Path (Join-Path $root '.enavue-data') -Value '1' | Out-Null
# Older Windows launchers should also reach the same database.
New-Item -ItemType Junction -Path $legacy -Target $root | Out-Null
$bytes = [Text.Encoding]::UTF8.GetBytes($root)
$stream = [IO.File]::Open($config, [IO.FileMode]::CreateNew)
try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
Write-Output "Shared invoice folder configured at $root"
