@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Existing Python venv missing. See README setup.
  pause
  exit /b 1
)
cd frontend
if not exist node_modules (
  call npm ci
  if errorlevel 1 exit /b 1
)
call npm run build
if errorlevel 1 exit /b 1
cd ..
echo Open http://127.0.0.1:8000
.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --workers 1
