@echo off
setlocal EnableExtensions
set "ROOT=%~dp0"
set "SILENT_ARG="
if /I "%~1"=="/s" set "SILENT_ARG=-Silent"
if /I "%~1"=="--silent" set "SILENT_ARG=-Silent"
if "%SILENT%"=="1" set "SILENT_ARG=-Silent"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%ROOT%scripts\build-project.ps1" -Installer %SILENT_ARG%
exit /b %ERRORLEVEL%
