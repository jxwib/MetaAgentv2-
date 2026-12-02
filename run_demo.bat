@echo off
chcp 65001 >nul
set PYTHONUTF8=1
REM Runs the 10 test scenarios (start_platform.bat must be running) then replays 20 Gold trajectories
cd /d %~dp0
python -m test_agent run-all --delay 0.5
python -m test_agent replay --limit 20 --delay 0.2
pause
