param([ValidateSet('debug','release')][string]$Profile='release')
$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'Installer tests require a disposable GitHub-hosted Windows runner.'
}
$location=Join-Path $env:LOCALAPPDATA 'Enavue Invoicing'
$data=Join-Path $env:LOCALAPPDATA 'com.enavue.invoicing'
$program=Join-Path $location 'enavue-invoicing.exe'
$entry='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Enavue Invoicing'
if ((Test-Path $location) -or (Test-Path $entry) -or (Test-Path $data)) { throw 'Expected clean profile' }
$target=Resolve-Path "apps/desktop/src-tauri/target/$Profile"
$version=(Get-Content apps/desktop/package.json -Raw | ConvertFrom-Json).version
$setup=Get-Item "$target/bundle/nsis/Enavue Invoicing_$($version)_x64-setup.exe"
function Invoke-EnavueSetup([string]$Path) {
    $process=Start-Process -FilePath $Path -ArgumentList '/S' -WindowStyle Hidden -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw "Installer exit $($process.ExitCode)" }
}
function Assert-EnavueInstall([string]$Expected) {
    if ((Get-ItemProperty $entry).DisplayVersion -ne $Expected) {throw 'Wrong installed version'}
    python infrastructure/check-payload.py $copy "$target/enavue-invoicing.exe" $program
    if ($LASTEXITCODE) {throw 'Wrong installed executable'}
}
# Build a previous-version installer fixture from this same compiled payload.
$fixture=Join-Path $env:RUNNER_TEMP 'fixture.json'
'{"version":"0.5.0"}' | Set-Content $fixture
$options=@('bundle','--bundles','nsis','--config',$fixture)
if ($Profile -eq 'debug') { $options+='--debug' }
$copy=Join-Path $env:RUNNER_TEMP 'candidate.exe'
Copy-Item -LiteralPath $setup.FullName -Destination $copy
Push-Location apps/desktop
try {
    & ../../node_modules/.bin/tauri.cmd @options
    if ($LASTEXITCODE) {throw 'Cannot build upgrade fixture'}
} finally { Pop-Location }
Invoke-EnavueSetup "$target/bundle/nsis/Enavue Invoicing_0.5.0_x64-setup.exe"
Assert-EnavueInstall '0.5.0'
New-Item -ItemType Directory -Path $data | Out-Null
$marker=Join-Path $data 'workspace.sqlite3'
[guid]::NewGuid().ToString() | Set-Content $marker
$expected=(Get-FileHash $marker).Hash
Invoke-EnavueSetup $copy
Assert-EnavueInstall $version
if ((Get-FileHash $marker).Hash -ne $expected) { throw 'Upgrade changed user files' }
Invoke-EnavueSetup "$location/uninstall.exe"
if ((Test-Path $program) -or (Test-Path $entry)) {throw 'Uninstall incomplete'}
if ((Get-FileHash $marker).Hash -ne $expected) {throw 'Uninstall changed user files'}
Write-Output 'Clean install, version upgrade and uninstall preserved the synthetic marker.'
