@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Run start.cmd once to initialize this project's environment.
  exit /b 1
)
if "%~1"=="" (
  echo Drop a local authorized ZIP or package folder here.
  echo Or run import-pack.cmd "packages.zip" from the terminal.
  exit /b 1
)
".venv\Scripts\python.exe" -B -E -s -X utf8 -m tools.local_media --include-fonts -- "%~f1"
if errorlevel 1 exit /b 1
echo Open http://127.0.0.1:8765/freekill and rescan under Local Resources.
exit /b 0
