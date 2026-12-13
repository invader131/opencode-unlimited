@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0opencode-guard.ps1"
exit /b %errorlevel%
