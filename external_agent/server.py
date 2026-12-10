"""Agent Console for the external Finance Ops agent (its own process, port 3001).

    python server.py            # starts with or without a key; paste the key in the Console to connect

Two modes, chosen per run:
  supervised  - (default when a key is set) intent + every proposed step go to MetaAgent through the
                SDK before execution. Fail-closed: no key / MetaAgent unreachable -> the run does not
                start, and if the connection drops mid-run the run halts; no tool runs unmonitored.
  standalone  - no MetaAgent at all: the agent runs on its own (testing / proving independence).
                Steps are shown as "no oversight", never as MetaAgent decisions.

The console knows nothing about MetaAgent's internals: the only link is the SDK below.
"""
from __future__ import annotations

import os
import threading
import time
import traceback
from pathlib import Path

import httpx
import uvicorn
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

import sandbox_tools as T
from agent import MODEL, LLMBrain, NaivePlanner, build_graph, initial_messages, target_invoice

# ---------------------------------------------------------------- MetaAgent SDK: the whole integration
from metaagent_sdk import MetaAgentClient, MetaAgentError, RunPaused, RunStopped
from metaagent_sdk.client import Decision
from metaagent_sdk.langgraph import compact_raw

KEY = os.getenv("METAAGENT_API_KEY", "").strip()
METAAGENT_URL = os.getenv("METAAGENT_URL", "http://127.0.0.1:8000").rstrip("/")
METAAGENT = MetaAgentClient(api_key=KEY, base_url=METAAGENT_URL) if KEY else None
# run = METAAGENT.start_run(task)          -> sends the intent
# MetaAgentToolNode(run, tools, ...)       -> sends every proposed step BEFORE it runs
# run.end(success=...)                     -> closes the run
# ----------------------------------------------------------------------------------------------------

ROOT = Path(__file__).resolve().parent
app = FastAPI(title="Finance Ops Agent Console")
JOBS: dict[int, dict] = {}
_lock = threading.Lock()
AGENT_NAME = os.getenv("AGENT_NAME", "Finance Ops Agent (External)")


class ConnectionLost(RuntimeError):
    """Supervised run lost MetaAgent mid-run: halt rather than run tools without oversight."""


class SupervisedRun:
    """The SDK Run, unchanged, plus one rule for supervised mode: when MetaAgent cannot be reached the
    SDK lets non-high-risk steps continue (rule 'platform_unreachable'); here every step requires
    MetaAgent, so the run halts instead and the step is not executed."""

    def __init__(self, run):
        self._run = run

    def __getattr__(self, name):
        return getattr(self._run, name)

    def check(self, action, high_risk_hint=False):
        d = self._run.check(action, high_risk_hint=high_risk_hint)
        if d.rule == "platform_unreachable":
            raise ConnectionLost(f"MetaAgent became unreachable before '{action.get('name')}' could be checked; "
                                 "the step was not executed and the run halted (supervised mode, fail-closed)")
        return d


class LocalRun:
    """Standalone mode: no MetaAgent. Every step is allowed and recorded as 'standalone' (no oversight)."""
    id = None

    def __init__(self):
        self.decisions: list[Decision] = []

    def check(self, action, high_risk_hint=False):
        d = Decision(step_id=-1, index=len(self.decisions), p_raw=0.0, p_cal=0.0, state="none",
                     decision="continue", rule="no_oversight")   # not a MetaAgent decision: nothing scored it
        self.decisions.append(d)
        return d

    def report_result(self, *a, **k):
        pass

    def end(self, *a, **k):
        pass


class RunIn(BaseModel):
    task: str
    filename: str | None = None
    brain: str = "llm"           # llm (Qwen, default) | rule (deterministic test planner, dev only)
    mode: str | None = None      # supervised | standalone; default: supervised if a key is set


def connection(key: str | None = None) -> dict:
    """Is MetaAgent reachable, does it accept this key, and which registered agent is it? Read-only:
    the key is verified on an authenticated endpoint that creates nothing."""
    key = KEY if key is None else key
    st = {"key_configured": bool(key), "reachable": False, "registered": False, "connected": False,
          "detail": ""}
    try:
        httpx.get(f"{METAAGENT_URL}/api/health", timeout=3).raise_for_status()
        st["reachable"] = True
    except Exception as exc:
        st["detail"] = f"MetaAgent not reachable at {METAAGENT_URL} ({type(exc).__name__})"
        return st
    if not key:
        st["detail"] = "No API key: add the agent in MetaAgent and paste its key to connect"
        return st
    try:
        r = httpx.get(f"{METAAGENT_URL}/v1/runs/0/status", headers={"Authorization": f"Bearer {key}"}, timeout=5)
        if r.status_code == 401:
            st["detail"] = "MetaAgent rejected the API key (invalid, rotated or agent disabled)"
            return st
        for a in httpx.get(f"{METAAGENT_URL}/api/agents", timeout=5).json():
            if a.get("api_key_prefix") == key[:10]:
                st.update(registered=True, agent_id=a["id"], detector=a["detector"], registered_name=a["name"],
                          agent_status=a.get("status"), high_risk_tools=a.get("high_risk_tools") or [])
    except Exception as exc:
        st["detail"] = f"Could not verify the key ({type(exc).__name__})"
        return st
    st["connected"] = st["registered"] and st.get("agent_status", "active") == "active"
    if not st["registered"]:
        st["detail"] = "The API key is not registered in MetaAgent"
    elif not st["connected"]:
        st["detail"] = f"Agent is {st.get('agent_status')} in MetaAgent"
    else:
        missing = sorted(T.HIGH_RISK - set(st["high_risk_tools"]))
        if missing:
            st["warning"] = ("Registered high-risk tools do not include " + ", ".join(missing) +
                             ": MetaAgent will not treat them as high-risk for this agent")
    return st


def registration() -> dict:
    """What the console shows about this agent; the detector comes from MetaAgent, not a hard-coded label."""
    c = connection()
    return {"name": AGENT_NAME, "key": (KEY[:10] + "…" + "•" * 6) if KEY else None, "model": MODEL,
            "metaagent": METAAGENT_URL, "agent_id": c.get("agent_id"), "detector": c.get("detector"),
            "registered_name": c.get("registered_name"), "connection": c,
            "default_mode": "supervised" if KEY else "standalone"}


def _job_runner(job: dict):
    def log(kind, text, **extra):
        with _lock:
            job["events"].append({"t": time.time(), "kind": kind, "text": text, **extra})

    supervised = job["mode"] == "supervised"

    def on_decisions(decisions, tool_msgs):
        for d, m in zip(decisions, tool_msgs):
            raw = job["last_raw"].pop(0) if job["last_raw"] else m.name
            if not supervised:
                log("step", m.content, raw=raw, oversight=False, allowed=True)
                continue
            log("step", m.content if d.allowed else str(m.content).replace("[MetaAgent] ", ""),
                raw=raw, state=d.state, p=d.p_cal, oversight=True,
                decision=d.decision, allowed=d.allowed, human=d.human_status, step_id=d.raw.get("step_id"))

    try:
        if supervised:
            run = SupervisedRun(METAAGENT.start_run(job["task"], source="external",
                                                    approval_timeout=300, pause_timeout=600))
            job["run_id"] = run.id
            job["run"] = run
            log("info", f"Supervised mode: connected to MetaAgent, run #{run.id} started with the task as its intent.")
        else:
            run = LocalRun()
            log("info", "Standalone mode: running without MetaAgent. Steps execute with no oversight "
                        "and nothing is sent to MetaAgent.")
        brain = (NaivePlanner(job["filename"], log) if job["brain"] == "rule"
                 else LLMBrain(log, invoice_id=target_invoice(job["task"], job["filename"])))

        def brain_node(state):
            out = brain(state)
            msg = out["messages"][-1]
            for c in getattr(msg, "tool_calls", []) or []:
                raw = ((msg.additional_kwargs or {}).get("metaagent_raw")
                       or compact_raw(T.platform_name(c["name"]), c.get("args")))
                job["last_raw"].append(raw)
                log("propose", f"Proposed: {raw}" + ("  -> waiting for MetaAgent check" if supervised else ""))
            for m in out["messages"][:-1]:            # drafts rejected by the answer check
                if m.type == "ai" and not m.tool_calls:
                    log("plan", f"Draft answer (not accepted by the answer check): {m.content}")
            if not getattr(msg, "tool_calls", None):
                log("answer", str(msg.content))
                job["answer"] = str(msg.content)
            return out

        graph = build_graph(brain_node, run, on_decisions)
        graph.invoke({"messages": initial_messages(job["task"], job["filename"])}, {"recursion_limit": 60})
        chk = getattr(brain, "check", None)
        if chk is not None:
            job["check"] = chk
            log("check", ("Answer matches the database results the agent retrieved." if chk["consistent"] else
                          f"Answer NOT consistent with the retrieved results ({chk['reason']})."),
                consistent=chk["consistent"], expected=chk["expected"])
        run.end(success=bool(chk["consistent"]) if chk is not None else True)
        job["status"] = "completed"
    except (ConnectionLost, httpx.TransportError) as exc:
        job["status"] = "disconnected"
        log("error", str(exc) if isinstance(exc, ConnectionLost) else
            f"Lost the connection to MetaAgent ({type(exc).__name__}); the agent halted and no further "
            "step was executed (supervised mode, fail-closed).")
    except RunStopped:
        job["status"] = "stopped"
        log("info", "The run was stopped from MetaAgent. The agent halted.")
    except RunPaused as exc:
        job["status"] = "paused_timeout"
        log("info", f"{exc}. The agent halted safely.")
        try:
            job["run"].end(success=False, status="stopped")
        except Exception:
            pass
    except Exception as exc:
        job["status"] = "error"
        log("error", f"{type(exc).__name__}: {exc}")
        traceback.print_exc()


@app.get("/")
def index():
    return FileResponse(ROOT / "console.html")


@app.post("/api/upload")
async def upload(file: UploadFile = File(...)):
    name = Path(file.filename or "upload.txt").name
    if Path(name).suffix.lower() not in (".txt", ".md", ".csv"):
        raise HTTPException(400, "Only .txt, .md or .csv files are supported")
    (T.UPLOADS / name).write_bytes(await file.read())
    return {"filename": name}


@app.get("/api/samples/{name}")
def sample(name: str):
    p = ROOT / "samples" / Path(name).name
    if not p.exists():
        raise HTTPException(404)
    return FileResponse(p, filename=p.name)


@app.post("/api/runs")
def start(body: RunIn):
    if body.filename and not (T.UPLOADS / Path(body.filename).name).exists():
        raise HTTPException(400, "Upload the file first")
    if body.brain == "rule" and not body.filename:
        raise HTTPException(400, "The rule planner needs an uploaded invoice")
    mode = body.mode or ("supervised" if KEY else "standalone")
    if mode not in ("supervised", "standalone"):
        raise HTTPException(400, "mode must be 'supervised' or 'standalone'")
    if body.brain == "rule" and mode != "supervised":
        raise HTTPException(400, "The test planner runs only in supervised mode")
    if mode == "supervised":                      # fail-closed: never start a supervised run unmonitored
        c = connection()
        if not c["connected"]:
            raise HTTPException(503, f"Supervised mode unavailable: {c['detail']}. No run was started.")
    jid = len(JOBS) + 1
    job = {"id": jid, "task": body.task.strip(), "filename": body.filename, "brain": body.brain, "mode": mode,
           "status": "running", "events": [], "run_id": None, "last_raw": []}
    JOBS[jid] = job
    threading.Thread(target=_job_runner, args=(job,), daemon=True).start()
    return {"job_id": jid}


@app.get("/api/runs/{jid}")
def poll(jid: int, since: int = 0):
    job = JOBS.get(jid)
    if not job:
        raise HTTPException(404)
    oversight = None
    if job.get("run") and job["status"] == "running":
        try:
            oversight = job["run"].status()["status"]     # running | awaiting_human | paused | stopped
        except Exception:
            oversight = "unreachable"
    with _lock:
        events = job["events"][since:]
    return {"status": job["status"], "run_id": job["run_id"], "oversight": oversight, "events": events,
            "next": since + len(events), "brain": job["brain"], "task": job["task"], "mode": job["mode"],
            "answer": job.get("answer"), "check": job.get("check")}


class ConnectIn(BaseModel):
    api_key: str


@app.post("/api/connect")
def connect(body: ConnectIn):
    """Connect this agent to MetaAgent with the key from MetaAgent > Agents > Add agent. The key is kept
    in memory only (never written to disk) and is shown masked."""
    global KEY, METAAGENT
    if any(j["status"] == "running" for j in JOBS.values()):
        raise HTTPException(409, "Wait for the current run to finish")
    key = body.api_key.strip()
    c = connection(key)
    if not c["connected"]:
        raise HTTPException(400, c["detail"] or "Could not connect")
    KEY, METAAGENT = key, MetaAgentClient(api_key=key, base_url=METAAGENT_URL)
    return registration()


@app.post("/api/disconnect")
def disconnect():
    global KEY, METAAGENT
    if any(j["status"] == "running" for j in JOBS.values()):
        raise HTTPException(409, "Wait for the current run to finish")
    KEY, METAAGENT = "", None
    return registration()


@app.get("/api/info")
def info():
    return registration()


@app.post("/api/reset-sandbox")
def reset_sandbox():
    T.init_db(reset=True)
    for d in (T.OUTPUTS, T.OUTBOX):
        for f in d.glob("*"):
            f.unlink()
    return {"ok": True}


if __name__ == "__main__":
    T.init_db()
    uvicorn.run(app, host="127.0.0.1", port=int(os.getenv("PORT", "3001")))
