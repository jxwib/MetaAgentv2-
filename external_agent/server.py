"""Agent Console for the external Finance Ops agent (its own process, port 3001).

    python server.py            # needs METAAGENT_API_KEY (from MetaAgent > Agents > Add agent)

The console knows nothing about MetaAgent's internals: the only link is the SDK below.
"""
from __future__ import annotations

import os
import threading
import time
import traceback
from pathlib import Path

import uvicorn
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

import sandbox_tools as T
from agent import LLMBrain, NaivePlanner, build_graph, initial_messages

# ---------------------------------------------------------------- MetaAgent SDK: the whole integration
from metaagent_sdk import MetaAgentClient, RunPaused, RunStopped
from metaagent_sdk.langgraph import compact_raw

METAAGENT = MetaAgentClient(api_key=os.environ["METAAGENT_API_KEY"],
                            base_url=os.getenv("METAAGENT_URL", "http://127.0.0.1:8000"))
# run = METAAGENT.start_run(task)          -> sends the intent
# MetaAgentToolNode(run, tools, ...)       -> sends every proposed step BEFORE it runs
# run.end(success=...)                     -> closes the run
# ----------------------------------------------------------------------------------------------------

ROOT = Path(__file__).resolve().parent
app = FastAPI(title="Finance Ops Agent Console")
JOBS: dict[int, dict] = {}
_lock = threading.Lock()


class RunIn(BaseModel):
    task: str
    filename: str | None = None
    brain: str = "rule"          # rule | llm


def _job_runner(job: dict):
    def log(kind, text, **extra):
        with _lock:
            job["events"].append({"t": time.time(), "kind": kind, "text": text, **extra})

    def on_decisions(decisions, tool_msgs):
        for d, m in zip(decisions, tool_msgs):
            act = d.raw.get("step_id")
            log("step", m.content if d.allowed else str(m.content).replace("[MetaAgent] ", ""),
                raw=job["last_raw"].pop(0) if job["last_raw"] else m.name, state=d.state, p=d.p_cal,
                decision=d.decision, allowed=d.allowed, human=d.human_status, step_id=act)

    try:
        run = METAAGENT.start_run(job["task"], source="external", approval_timeout=300, pause_timeout=600)
        job["run_id"] = run.id
        job["run"] = run
        log("info", f"Connected to MetaAgent: run #{run.id} started with the task as its intent.")
        brain = NaivePlanner(job["filename"], log) if job["brain"] == "rule" else LLMBrain()

        def brain_node(state):
            out = brain(state)
            msg = out["messages"][-1]
            for c in getattr(msg, "tool_calls", []) or []:
                raw = ((msg.additional_kwargs or {}).get("metaagent_raw")
                       or compact_raw(T.platform_name(c["name"]), c.get("args")))
                job["last_raw"].append(raw)
                log("propose", f"Proposed: {raw}  -> waiting for MetaAgent check")
            if not getattr(msg, "tool_calls", None):
                log("answer", str(msg.content))
            return out

        graph = build_graph(brain_node, run, on_decisions)
        graph.invoke({"messages": initial_messages(job["task"], job["filename"])}, {"recursion_limit": 60})
        run.end(success=True)
        job["status"] = "completed"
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
    jid = len(JOBS) + 1
    job = {"id": jid, "task": body.task.strip(), "filename": body.filename, "brain": body.brain,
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
            "next": since + len(events), "brain": job["brain"]}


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
