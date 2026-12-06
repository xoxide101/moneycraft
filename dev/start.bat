@echo off
REM Start Moneycraft: check Node, create .env, install dependencies, run the
REM database-free checks, then start the server.
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 18 or newer is required: https://nodejs.org
  pause
  exit /b 1
)

if not exist ".env" (
  copy ".env.example" ".env" >nul
  echo Created .env from .env.example.
  echo If your MySQL needs a password, edit DB_USER / DB_PASSWORD in .env first.
)

if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo npm install failed.
    pause
    exit /b 1
  )
)

echo.
call node scripts\check.mjs
if errorlevel 1 (
  echo.
  echo The checks above failed. Fix them before starting.
  pause
  exit /b 1
)

echo.
echo Starting. Open http://localhost:3000 in your browser.
echo Self test: http://localhost:3000/selftest.html
echo Press Ctrl+C to stop.
echo.
call npm start
pause
