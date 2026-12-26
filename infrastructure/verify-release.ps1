# Offline inputs must come from the approved release record, independently of the download.
param(
    [Parameter(Mandatory)][string]$Installer,
    [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$Sha256,
    [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$PublisherCertificateSha256,
    [Parameter(Mandatory)][version]$ExpectedVersion
)
$ErrorActionPreference = 'Stop'
$file = Get-Item -LiteralPath $Installer
if ($file.Extension -ne '.exe' -or $file.PSIsContainer) { throw 'Expected an executable installer.' }
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $file.FullName).Hash -ne $Sha256) {
    throw 'Installer digest mismatch.'
}
$signature = Get-AuthenticodeSignature -LiteralPath $file.FullName
if ($signature.Status -ne 'Valid' -or !$signature.SignerCertificate -or !$signature.TimeStamperCertificate) {
    throw 'A valid timestamped publisher signature is required.'
}
$signer = $signature.SignerCertificate.GetCertHashString([Security.Cryptography.HashAlgorithmName]::SHA256)
if ($signer -ne $PublisherCertificateSha256) {throw 'Unexpected publisher certificate.'}
$info = $file.VersionInfo
$version = [version]::new($info.FileMajorPart,$info.FileMinorPart,$info.FileBuildPart,$info.FilePrivatePart)
if ($version -ne $ExpectedVersion -or $info.ProductName -ne 'Enavue Invoicing') {
    throw 'Unexpected application or version.'
}
Write-Output "Verified Enavue Invoicing $version"
