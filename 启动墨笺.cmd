@echo off
cd /d "%~dp0"
if not exist "output\MoJian.html" (
  if not exist "node_modules\.bin\vite.cmd" (
    call npm ci
    if errorlevel 1 goto failed
  )
  call npm run build
  if errorlevel 1 goto failed
)
start "" "%~dp0output\MoJian.html"
exit /b 0

:failed
echo Unable to build. Please check your Node.js installation and the messages above.
pause
exit /b 1
