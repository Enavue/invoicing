@echo off
setlocal
cd /d "%~dp0"
set "app=%~dp0Enavue Invoicing 0.12.0.exe"
if not exist "%app%" set "app=%~dp0dist\Enavue Invoicing 0.12.0.exe"
if not exist "%app%" (
  echo Extract the complete Enavue 0.12.0 portable ZIP before launching.
  pause
  exit /b 1
)
"%app%" --demo --browser
if errorlevel 1 pause
