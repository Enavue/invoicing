# Run against a test-only Professional subscription with no active devices.
$ErrorActionPreference='Stop'
$code=(Get-Content "$PSScriptRoot/../../../.cloud-local/pro-test.txt" -Raw).Trim()
function Invoke-SeatTest($operation,$installation,$expected=200){
 $body=@{code=$code;installation=$installation;label='Test PC'}|ConvertTo-Json
 $res=Invoke-WebRequest -SkipHttpErrorCheck -Method Post -Uri "https://localhost:7443/api/v1/license/$operation" -Body $body -ContentType application/json
 if([int]$res.StatusCode -ne $expected){throw "Unexpected $operation status $($res.StatusCode)"}
 if($expected -eq 200){return $res.Content|ConvertFrom-Json}
}
$a=[guid]::NewGuid()
$b=[guid]::NewGuid()
$c=[guid]::NewGuid()
try{
 $first=Invoke-SeatTest activate $a
 if(!$first.token){throw 'No signed ticket'}
 Invoke-SeatTest activate $a | Out-Null
 Invoke-SeatTest activate $b | Out-Null
 Invoke-SeatTest activate $c 409
 if(@(Invoke-SeatTest devices $a).Count -ne 2){throw 'Seat count'}
 Invoke-SeatTest release $b | Out-Null
 Invoke-SeatTest activate $c | Out-Null
 Write-Output 'Professional activation, repeat activation, device limit and seat transfer passed.'
}finally{
 foreach($id in $a,$b,$c){Invoke-SeatTest release $id | Out-Null}
}
