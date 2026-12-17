@echo off
setlocal
cd /d "%~dp0"
if not exist .env (
  node scripts\init.ts
  if errorlevel 1 goto fail
)
docker image inspect idealab-app:1.9.0 >nul 2>&1
if errorlevel 1 (
  docker compose build app
  if errorlevel 1 goto fail
)
docker compose up -d --wait --wait-timeout 300
if errorlevel 1 goto fail
set "APP_PORT=4310"
for /f "tokens=2 delims==" %%A in ('findstr /B "APP_PORT=" .env') do set "APP_PORT=%%A"
start "" "http://127.0.0.1:%APP_PORT%/"
exit /b 0
:fail
echo Check Docker Desktop, then run docker compose logs --tail=50
pause
exit /b 1

