@echo off
chcp 65001 >nul
set PYTHONUTF8=1
REM Starts the MetaAgent platform on http://localhost:8000  (keep this window open)
REM --reload: edits to backend / test_agent / sdk code apply automatically
cd /d %~dp0backend
python -m uvicorn app.main:app --port 8000 --reload --reload-dir app --reload-dir ..\test_agent --reload-dir ..\sdk --reload-dir ..\fleet
pause
