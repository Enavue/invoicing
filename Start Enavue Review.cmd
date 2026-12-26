@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0infrastructure\start-review.ps1"
if errorlevel 1 pause
