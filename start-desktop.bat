@echo off
setlocal
cd /d "%~dp0"
echo ========================================================
echo   Cadence Standalone Desktop Backend ^& Web App
echo   Local JSON Database: .\cadence-data\cadence-db.json
echo ========================================================
if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
)
if not exist "dist\index.html" (
  echo Building desktop frontend...
  call npm run build
)
set NODE_ENV=production
echo Starting Cadence Desktop Server on http://localhost:3000 (LAN port 8765)...
start "" http://localhost:3000
node server.ts
