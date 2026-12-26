# Disposable review workspace, only for the current Windows computer.
$ErrorActionPreference = 'Stop'
$workflow = (Resolve-Path "$PSScriptRoot/enavue-review.json").Path
Write-Host 'Starting the Enavue n8n demo on 127.0.0.1:15678. Keep this window open.'
Write-Host 'Press Ctrl+C to end the session. The container and its history are temporary.'
docker run --rm --name enavue-review -p 127.0.0.1:15678:5678 -e N8N_DIAGNOSTICS_ENABLED=false -e N8N_VERSION_NOTIFICATIONS_ENABLED=false -e N8N_TEMPLATES_ENABLED=false --mount "type=bind,source=$workflow,target=/tmp/review.json,readonly" --entrypoint /bin/sh docker.n8n.io/n8nio/n8n:3.6.5 -c 'n8n import:workflow --input=/tmp/review.json && n8n publish:workflow --id=enavueReview0001 && exec n8n start'
if ($LASTEXITCODE) { throw 'Could not start the review container. Check Docker Desktop and port 15678.' }
