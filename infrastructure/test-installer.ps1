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
    if ($Profile -eq 'release' -and $Expected -eq '0.7.0') {
        python infrastructure/check-payload.py $previousSetup "$previous/enavue-invoicing.exe" $program
    } else {
        python infrastructure/check-payload.py $copy "$target/enavue-invoicing.exe" $program
    }
    if ($LASTEXITCODE) {throw 'Wrong installed executable'}
}
$copy=Join-Path $env:RUNNER_TEMP 'candidate.exe'
Copy-Item -LiteralPath $setup.FullName -Destination $copy
if ($Profile -eq 'release') {
    $previous=Resolve-Path 'previous/apps/desktop/src-tauri/target/release'
    $previousSetup=Join-Path $previous 'bundle/nsis/Enavue Invoicing_0.7.0_x64-setup.exe'
    Invoke-EnavueSetup $previousSetup
    Assert-EnavueInstall '0.7.0'
} else {
# Debug CI uses a metadata fixture to avoid a second complete Windows build.
$fixture=Join-Path $env:RUNNER_TEMP 'fixture.json'
'{"version":"0.5.0"}' | Set-Content $fixture
$options=@('bundle','--bundles','nsis','--config',$fixture)
if ($Profile -eq 'debug') { $options+='--debug' }
Push-Location apps/desktop
try {
    & ../../node_modules/.bin/tauri.cmd @options
    if ($LASTEXITCODE) {throw 'Cannot build upgrade fixture'}
} finally { Pop-Location }
Invoke-EnavueSetup "$target/bundle/nsis/Enavue Invoicing_0.5.0_x64-setup.exe"
Assert-EnavueInstall '0.5.0'
}
New-Item -Force -ItemType Directory -Path $data | Out-Null
$marker=Join-Path $data 'workspace.sqlite3'
$fixtureDb=Join-Path $env:RUNNER_TEMP 'demo.sqlite3'
Copy-Item -LiteralPath $fixtureDb -Destination $marker
python infrastructure/check-upgrade.py $marker
if ($LASTEXITCODE) {throw 'Invalid pre-upgrade workspace'}
$expected=(Get-FileHash $marker).Hash
Invoke-EnavueSetup $copy
Assert-EnavueInstall $version
if ((Get-FileHash $marker).Hash -ne $expected) { throw 'Upgrade changed user files' }
Invoke-EnavueSetup "$location/uninstall.exe"
if ((Test-Path $program) -or (Test-Path $entry)) {throw 'Uninstall incomplete'}
if ((Get-FileHash $marker).Hash -ne $expected) {throw 'Uninstall changed user files'}
python infrastructure/check-upgrade.py $marker
if ($LASTEXITCODE) {throw 'Uninstall damaged the workspace'}
if ($Profile -eq 'release') {
    Invoke-EnavueSetup $previousSetup
    Assert-EnavueInstall '0.7.0'
    if ((Get-FileHash $marker).Hash -ne $expected) { throw 'Rollback changed the data file' }
    Invoke-EnavueSetup "$location/uninstall.exe"
}
Write-Output 'Clean install, upgrade and uninstall preserved populated SQLite data.'
