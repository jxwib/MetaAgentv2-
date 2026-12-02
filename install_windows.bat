@echo off
chcp 65001 >nul
set PYTHONUTF8=1
cd /d %~dp0
python --version
python -m pip install --upgrade pip
python -m pip install torch --index-url https://download.pytorch.org/whl/cpu
python -m pip install -r backend\requirements.txt -r test_agent\requirements.txt -e sdk
echo.
echo ===== Done. Next: start_platform.bat, open http://localhost:8000 → Agent Playground =====
pause
