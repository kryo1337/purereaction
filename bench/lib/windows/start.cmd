@echo off
setlocal
cd /d "%~dp0"
whoami /groups | find "S-1-16-12288" >nul
if errorlevel 1 if not "%~1"=="asked" (
  echo Asking for administrator rights: the frame log needs them.
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -ArgumentList 'asked' -Verb RunAs"
  exit /b
)
echo.
echo pureReaction bench, round 1. It takes about 10 minutes.
echo A browser opens fullscreen several times and the mouse clicks on its own.
echo Do not touch the mouse or the keyboard until this window says it is finished.
echo.
echo Starting in 10 seconds. Close this window to cancel.
timeout /t 10 /nobreak >nul
node\node.exe bench\round-win.mjs %BENCH_ROUND_OPTIONS%
echo.
echo Finished. Nothing else to do here: the results are in bench\data.
if not defined BENCH_NO_PAUSE pause
