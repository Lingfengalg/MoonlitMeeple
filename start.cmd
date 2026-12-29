@echo off
setlocal
cd /d "%~dp0"
set "BASEPY=python"
if exist "%LOCALAPPDATA%\Python\pythoncore-3.14-64\python.exe" set "BASEPY=%LOCALAPPDATA%\Python\pythoncore-3.14-64\python.exe"
if not exist ".venv\Scripts\python.exe" (
  "%BASEPY%" -I -B -c "import platform,sys; assert sys.version_info[:2]==(3,14) and platform.machine().lower() in ('amd64','x86_64')"
  if errorlevel 1 goto fail
  "%BASEPY%" -I -m venv .venv
  if errorlevel 1 goto fail
)
".venv\Scripts\python.exe" -I -B -c "from importlib.metadata import version; from lupa.lua54 import LuaRuntime; from websockets.asyncio.server import serve; assert version('lupa')=='2.9' and version('websockets')=='17.1'" >nul 2>&1
if errorlevel 1 (
  ".venv\Scripts\python.exe" -I -m pip --isolated install --disable-pip-version-check --no-cache-dir --only-binary :all: --no-deps --require-hashes --index-url https://pypi.org/simple -r requirements-win.lock
  if errorlevel 1 goto fail
)
echo Open http://127.0.0.1:8765/ in your browser. Use Ctrl+C or stop.cmd to exit.
".venv\Scripts\python.exe" -B -E -s start.py
if errorlevel 1 goto fail
exit /b 0
:fail
echo Check README.md and confirm that Windows x64 Python 3.14 is installed.
pause
exit /b 1
