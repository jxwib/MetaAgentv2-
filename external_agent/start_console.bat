@echo off
REM External Finance Ops agent + Agent Console on http://localhost:3001
REM Starts with or without a MetaAgent key:
REM   METAAGENT_API_KEY set   -> supervised mode available (every step checked by MetaAgent on :8000)
REM   not set                 -> standalone mode only (no MetaAgent)
REM Optional LLM: Ollama serving qwen2.5:3b (OLLAMA_URL, default http://127.0.0.1:11435)
cd /d "%~dp0"
if "%METAAGENT_API_KEY%"=="" (
  echo METAAGENT_API_KEY not set: starting in standalone mode. Set it for supervised mode.
)
set PYTHONPATH=%~dp0..\sdk
set PYTHONUTF8=1
python server.py
