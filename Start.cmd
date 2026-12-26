@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1 || (
  echo Please install Node.js 22.12 or later.
  pause
  exit /b 1
)
if not exist "build\node\launcher.js" goto build
if not exist "dist\sw.js" goto build
echo Open the address below in a browser. Press Ctrl+C to stop.
node --experimental-sqlite build/node/launcher.js --desktop
if errorlevel 1 pause
exit /b
:build
echo Build from source first. Run npm ci followed by npm run build.
pause
exit /b 1
