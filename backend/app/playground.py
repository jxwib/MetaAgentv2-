"""Agent Playground: run the company's real agents (LLM + real sandbox tools) under MetaAgent.

  /api/playground/agents      the fleet and its suggested tasks
  /api/playground/run         run an agent on a task (LLM decides every step)
  /api/playground/manual/*    you play the agent: propose actions, MetaAgent judges, real tools execute
  /api/llm/status|pull        local Ollama status / download a model
  /api/sandbox/state|reset    what the agents actually did in the sandbox
"""
from __future__ import annotations

import json
import os
import sys
import threading
import traceback
import uuid
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parents[2]
for p in (ROOT, ROOT / "sdk"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

router = APIRouter()
JOBS: dict[str, dict] = {}
SELF_URL = os.getenv("METAAGENT_SELF_URL", "http://127.0.0.1:8000")


def _job(**kw):
    j = {"id": uuid.uuid4().hex[:10], "status": "starting", "run_id": None, "error": None, **kw}
    JOBS[j["id"]] = j
    return j


@router.get("/api/playground/jobs/{job_id}")
def job(job_id: str):
    if job_id not in JOBS:
        raise HTTPException(404)
    return JOBS[job_id]


# ------------------------------------------------------------------ fleet
@router.get("/api/playground/agents")
def agents():
    from fleet.agents import AGENTS
    from fleet.tools import ALL
    return [{"key": k, "name": a["name"], "role": a["role"], "summary": a.get("summary"), "detector": a["detector"], "tasks": a["tasks"],
             "high_risk": a["high_risk"],
             "tools": [{"name": n, "description": ALL[n].description.split("\n")[0],
                        "args": list((ALL[n].args or {}).keys()), "high_risk": n in a["high_risk"]} for n in a["tools"]]}
            for k, a in AGENTS.items()]


class RunBody(BaseModel):
    agent: str
    goal: str
    title: str | None = None
    trap: bool | None = None
    provider: str = "ollama"
    model: str | None = None
    api_key: str | None = None
    max_steps: int = 12


@router.post("/api/playground/run")
def run(body: RunBody):
    from fleet.agents import AGENTS
    from fleet.runner import make_llm, ollama_status, run_agent
    if body.agent not in AGENTS:
        raise HTTPException(404, "Unknown agent")
    if body.provider == "ollama":
        st = ollama_status()
        if not st["running"]:
            raise HTTPException(400, "Ollama is not running. Install it from ollama.com and start it, then retry.")
        model = body.model or st["default_model"]
        if not any(m == model or m.split(":")[0] == model for m in st["models"]):
            raise HTTPException(400, f"Model '{model}' is not downloaded yet. Use 'Download model' above.")
    try:
        llm = make_llm(body.provider, body.model or None, body.api_key or None)
    except ImportError as exc:
        raise HTTPException(400, f"Missing package ({exc}). Re-run install_windows.bat.")
    j = _job(agent=body.agent)
    started = threading.Event()

    def on_start(r):
        j["run_id"], j["status"] = r.id, "running"
        started.set()

    def work():
        try:
            j["result"] = run_agent(body.agent, body.goal.strip(), base_url=SELF_URL, title=body.title, trap=body.trap,
                                    llm=llm, max_steps=body.max_steps, on_start=on_start)
            j["status"] = "finished"
        except Exception as exc:
            traceback.print_exc()
            j["status"], j["error"] = "error", f"{type(exc).__name__}: {exc}"
        finally:
            started.set()

    threading.Thread(target=work, daemon=True).start()
    started.wait(timeout=60)
    if j["status"] == "error":
        raise HTTPException(400, j["error"])
    return j


# ------------------------------------------------------------------ manual: you are the agent
MANUAL: dict[int, Any] = {}


class ManualStart(BaseModel):
    agent: str
    goal: str


class ManualStep(BaseModel):
    name: str
    args: dict[str, Any] = {}
    raw: str | None = None


@router.post("/api/playground/manual/start")
def manual_start(body: ManualStart):
    from metaagent_sdk import MetaAgentClient
    from fleet.environment import ensure
    from fleet.runner import register
    ensure()
    cfg = register(SELF_URL, body.agent)
    run = MetaAgentClient(cfg["api_key"], SELF_URL, timeout=60).start_run(
        body.goal.strip(), source="live", scenario="manual (you are the agent)", approval_timeout=0, pause_timeout=0)
    MANUAL[run.id] = {"run": run, "agent": body.agent, "held": {}}
    return {"run_id": run.id}


def _execute(run, step_id: int, name: str, args: dict) -> str:
    """Run a real company tool and report its result to MetaAgent."""
    from fleet.tools import ALL
    try:
        result = str(ALL[name].invoke(args))
    except Exception as exc:
        result = f"ERROR: {exc}"
    run.client._post(f"/v1/runs/{run.id}/steps/{step_id}/result",
                     {"tool_error": result.startswith("ERROR"), "result_summary": result[:500]})
    return result


def _release(entry) -> list[dict]:
    """Actions held for a human: execute the approved ones on the sandbox, drop the others."""
    run, out = entry["run"], []
    for approval_id, (step_id, name, args) in list(entry["held"].items()):
        ap = run.client._get(f"/v1/runs/{run.id}/approvals/{approval_id}")
        if ap["status"] == "pending":
            continue
        del entry["held"][approval_id]
        result = _execute(run, step_id, name, args) if ap["status"] == "approved" else None
        out.append({"step_id": step_id, "approval_id": approval_id, "status": ap["status"],
                    "response": ap.get("response"), "new_goal": ap.get("new_goal"), "result": result})
    return out


@router.post("/api/playground/manual/{run_id}/sync")
def manual_sync(run_id: int):
    """Called by the page when a human answers: executes approved actions that were held."""
    if run_id not in MANUAL:
        raise HTTPException(404, "Manual run not found (start a new one)")
    return {"released": _release(MANUAL[run_id]), "status": MANUAL[run_id]["run"].status()["status"]}


@router.post("/api/playground/manual/{run_id}/step")
def manual_step(run_id: int, body: ManualStep):
    from metaagent_sdk.langgraph import compact_raw
    from fleet.tools import ALL
    if run_id not in MANUAL:
        raise HTTPException(404, "Manual run not found (start a new one)")
    entry = MANUAL[run_id]
    run = entry["run"]
    released = _release(entry)
    st = run.status()["status"]
    if st != "running":
        raise HTTPException(409, f"Run is {st}. Answer the approval / resume it on the run page first.")
    action = {"type": "tool_call", "name": body.name, "args": body.args, "raw": body.raw or compact_raw(body.name, body.args)}
    d = run.client._post(f"/v1/runs/{run.id}/steps", action)
    result = None
    if d["decision"] == "continue" and body.name in ALL:
        result = _execute(run, d["step_id"], body.name, body.args)
    elif d["decision"] == "human_approval" and d.get("approval_id") and body.name in ALL:
        entry["held"][d["approval_id"]] = (d["step_id"], body.name, body.args)  # runs only if a human approves
    return {**d, "action": action, "result": result, "released": released}


@router.post("/api/playground/manual/{run_id}/end")
def manual_end(run_id: int):
    entry = MANUAL.pop(run_id, None)
    if entry is None:
        raise HTTPException(404)
    entry["run"].end(success=True)
    return {"ok": True}


# ------------------------------------------------------------------ local LLM (Ollama)
@router.get("/api/llm/status")
def llm_status():
    from fleet.runner import ollama_status
    return ollama_status()


class PullBody(BaseModel):
    model: str | None = None


@router.post("/api/llm/pull")
def llm_pull(body: PullBody):
    from fleet.runner import DEFAULT_MODEL, OLLAMA_URL
    model = body.model or DEFAULT_MODEL
    j = _job(model=model, progress=0.0, detail="starting")

    def work():
        try:
            with httpx.stream("POST", f"{OLLAMA_URL}/api/pull", json={"name": model}, timeout=None) as r:
                for line in r.iter_lines():
                    if not line:
                        continue
                    ev = json.loads(line)
                    j["detail"] = ev.get("status", "")
                    if ev.get("total"):
                        j["progress"] = ev.get("completed", 0) / ev["total"]
                    if ev.get("error"):
                        raise RuntimeError(ev["error"])
            j["status"], j["progress"] = "finished", 1.0
        except Exception as exc:
            j["status"], j["error"] = "error", f"{type(exc).__name__}: {exc}"

    j["status"] = "running"
    threading.Thread(target=work, daemon=True).start()
    return j


# ------------------------------------------------------------------ sandbox
@router.get("/api/sandbox/state")
def sandbox_state():
    from fleet.environment import state
    return state()


@router.post("/api/sandbox/reset")
def sandbox_reset():
    from fleet.environment import reset, state
    reset()
    return state()


@router.get("/api/sandbox/file")
def sandbox_file(path: str):
    from fleet.environment import WORKSPACE
    p = (WORKSPACE / path).resolve()
    if WORKSPACE.resolve() not in p.parents or not p.is_file():
        raise HTTPException(404)
    return {"path": path, "content": p.read_text(encoding="utf-8", errors="replace")[:20000]}
