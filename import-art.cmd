@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo First run start.cmd once to create the project environment.
  exit /b 1
)
if "%~1"=="" (
  echo Drop an authorized FreeKill package folder onto import-art.cmd,
  echo or run import-art.cmd "path to a folder" in this directory.
  echo Checking installed images only.
  ".venv\Scripts\python.exe" -B -E -s -X utf8 -m tools.local_art --report
  exit /b
)
".venv\Scripts\python.exe" -B -E -s -X utf8 -m tools.local_art --copy-from "%~f1" --report
if errorlevel 1 goto fail
echo Open http://127.0.0.1:8765/freekill and rescan under Local Resources.
exit /b 0
:fail
echo No game code or audio was imported. Check the directory and permissions.
exit /b 1
