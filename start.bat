@echo off
rem Spusti Montelien: wiki (http://localhost:8000) a aplikaci (http://localhost:8001)
cd /d "%~dp0"
start "Montelien wiki :8000" /min cmd /k "cd /d ""%~dp0web"" && python server.py"
start "Montelien app :8001" /min cmd /k "cd /d ""%~dp0app\backend"" && .venv\Scripts\python.exe -m uvicorn app.main:app --port 8001"
"%SystemRoot%\System32\timeout.exe" /t 6 /nobreak >nul
start "" http://localhost:8001/
