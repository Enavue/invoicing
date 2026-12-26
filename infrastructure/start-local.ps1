# Development only. No external deployment or real mail delivery.
param([switch]$TestDatabase)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
Set-Location $root
$portable="$env:LOCALAPPDATA\EnavueDev\sdk"
if(Test-Path "$portable\dotnet.exe"){
 $env:DOTNET_ROOT=$portable
 $env:Path="$portable;$env:Path"
}
if(!(Test-Path infrastructure/.env)){
 "POSTGRES_PASSWORD=$([guid]::NewGuid().ToString('N'))`nPFX_PASSWORD=$([guid]::NewGuid().ToString('N'))" | Set-Content infrastructure/.env -Encoding ascii
}
$cfg=Get-Content infrastructure/.env|ConvertFrom-StringData
docker compose -f infrastructure/compose.yaml up -d --wait db
if($LASTEXITCODE){throw 'Start Docker Desktop and retry.'}
$db='enavue'
if($TestDatabase){
 $db='enavue_test'
 $exists=docker exec enavue-db-1 psql -U enavue -d enavue -Atc "select 1 from pg_database where datname='enavue_test'"
 if($exists -ne '1'){docker exec enavue-db-1 createdb -U enavue enavue_test; if($LASTEXITCODE){throw 'Cannot create test database.'}}
}
$env:ConnectionStrings__Cloud="Host=127.0.0.1;Port=55438;Database=$db;Username=enavue;Password=$($cfg.POSTGRES_PASSWORD)"
$env:ASPNETCORE_ENVIRONMENT='Development'
$env:MailFolder="$root\.cloud-local\mail"
$env:ASPNETCORE_URLS='https://localhost:7443'
$app="apps/cloud-api/src/Enavue.Api"
$dll="$app/bin/Release/net10.0/Enavue.Api.dll"
if(!(Test-Path $dll)){
 dotnet restore $app --locked-mode
 if($LASTEXITCODE){throw 'Cloud dependencies unavailable.'}
 dotnet build $app -c Release --no-restore
 if($LASTEXITCODE){throw 'Cannot build API.'}
}
Write-Host "Starting Enavue API at https://localhost:7443. Keep this window open."
Write-Host "Development mailbox $env:MailFolder"
dotnet $dll
exit $LASTEXITCODE
