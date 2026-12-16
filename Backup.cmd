@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\backup.ps1 -Destination .\backups
pause

