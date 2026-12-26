$ErrorActionPreference='Stop'
$root=Resolve-Path "$PSScriptRoot/../../.."
$user=@{ email=([guid]::NewGuid().ToString()+'@example.test');password=('Aa!9'+[guid]::NewGuid().ToString()) }
$base='https://localhost:7443/api/v1/account'
Invoke-RestMethod -Uri "$base/register" -Method Post -ContentType application/json -Body ($user|ConvertTo-Json) | Out-Null
$mail=Get-ChildItem "$root/.cloud-local/mail/*.json" | ForEach-Object {Get-Content $_.FullName -Raw|ConvertFrom-Json} | Where-Object email -eq $user.email
if(!$mail.code){throw 'Test mailbox unavailable'}
Invoke-RestMethod -Uri "$base/verify" -Method Post -ContentType application/json -Body (@{email=$user.email;code=$mail.code}|ConvertTo-Json) | Out-Null
$env:ENAVUE_SMOKE_ACCOUNT=$user|ConvertTo-Json -Compress
Push-Location "$root/apps/desktop/src-tauri"
try{
 cargo test --locked --offline --features desktop-smoke --test desktop
 if($LASTEXITCODE){throw 'Desktop test failed'}
}finally{
 $env:ENAVUE_SMOKE_ACCOUNT=$null
 Pop-Location
}
