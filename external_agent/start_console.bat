@echo off
REM External Finance Ops agent + Agent Console on http://localhost:3001
REM 1) MetaAgent must be running on :8000
REM 2) Put the agent's API key (MetaAgent > Agents > Add agent) in METAAGENT_API_KEY
REM 3) Optional LLM brain: Ollama serving qwen2.5:3b (OLLAMA_URL, default http://127.0.0.1:11435)
cd /d "%~dp0"
if "%METAAGENT_API_KEY%"=="" (
  echo Set METAAGENT_API_KEY first, e.g.  set METAAGENT_API_KEY=ma_...
  exit /b 1
)
set PYTHONPATH=%~dp0..\sdk
set PYTHONUTF8=1
python server.py
