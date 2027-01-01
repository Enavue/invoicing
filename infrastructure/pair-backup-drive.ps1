# Run interactively as the Windows user who owns this workspace.
param([ValidatePattern('^[D-Zd-z]$')][string]$DriveLetter)
$ErrorActionPreference = 'Stop'
if (!$DriveLetter) { $DriveLetter = Read-Host 'External drive letter (one letter)' }
if ($DriveLetter -notmatch '^[D-Z]$') { throw 'Select one drive letter from D through Z.' }
$DriveLetter = $DriveLetter.ToUpperInvariant()
$pointer = Join-Path $env:LOCALAPPDATA 'com.enavue.invoicing.storage'
$source = if (Test-Path -LiteralPath $pointer) { [IO.File]::ReadAllText($pointer).Trim() } else { $env:LOCALAPPDATA }
if ($source -notmatch '^[A-Za-z]:\\') { throw 'Unable to verify the workspace disk.' }
$from = Get-Partition -DriveLetter $source[0]
$to = Get-Partition -DriveLetter $DriveLetter
if ($null -eq $from.DiskNumber -or $null -eq $to.DiskNumber -or $from.DiskNumber -eq $to.DiskNumber) {
    throw 'Choose a separate physical disk.'
}
$marker = Join-Path ($DriveLetter + ':\') '.enavue-backup-drive'
if (!(Test-Path -LiteralPath $marker)) {
    $id = [guid]::NewGuid().ToString()
    New-Item -Path $marker -ItemType File -Value $id | Out-Null
}
$id = [guid]::Parse([IO.File]::ReadAllText($marker).Trim())
Write-Output "Paired drive $id. In Settings, refresh destinations, select the drive and save the offsite schedule."
