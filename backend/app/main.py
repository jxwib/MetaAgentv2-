from __future__ import annotations

import asyncio
import hashlib
import os
import secrets
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from . import evaluation
from .db import (Agent, ApprovalRequest, AuditLog, Intervention, Organization, RecoveryCheck, Run,
                 Segment, SessionLocal, Setting, Step, init_db, now)
from .metrics import compute_metrics, daily_trend
from .oversight import engine

ROOT = Path(__file__).resolve().parents[2]
MODELS_DIR = Path(os.getenv("METAAGENT_MODELS", ROOT / "models"))
DATA_DIR = Path(os.getenv("METAAGENT_DATA", ROOT / "data"))
FRONTEND_DIST = Path(os.getenv("METAAGENT_FRONTEND", ROOT / "frontend" / "dist"))


# ---------------------------------------------------------------- state
class State:
    detector = None
    eval_cache: dict | None = None
    sockets: set[WebSocket] = set()


S = State()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def hash_key(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def new_api_key() -> str:
    return "ma_" + secrets.token_urlsafe(32)


def load_settings(db) -> dict:
    out = dict(engine.DEFAULT_SETTINGS)
    out["thresholds"] = S.detector.default_thresholds()
    for row in db.query(Setting).all():
        out[row.key] = row.value
    return out


async def broadcast(events: list[dict]):
    dead = []
    for ws in list(S.sockets):
        for ev in events:
            try:
                await ws.send_json(ev)
            except Exception:
                dead.append(ws)
                break
    for ws in dead:
        S.sockets.discard(ws)


def seed(db):
    if db.query(Organization).count() == 0:
        db.add(Organization(name="Demo Organization"))
        db.commit()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    from .ml.detector import Detector
    S.detector = await run_in_threadpool(Detector, MODELS_DIR)
    with SessionLocal() as db:
        seed(db)
    sweeper = asyncio.create_task(_approval_sweeper())
    yield
    sweeper.cancel()


async def _approval_sweeper():
    """Apply settings.approval_timeout_s on the server: unanswered requests expire, fail-closed."""
    while True:
        await asyncio.sleep(5)
        try:
            with SessionLocal() as db:
                events = engine.expire_stale_approvals(db, load_settings(db).get("approval_timeout_s") or 0)
            if events:
                await broadcast(events)
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # never let the sweeper die; the next tick retries
            print(f"approval sweeper: {type(exc).__name__}: {exc}")


app = FastAPI(title="MetaAgent", version="1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

from .playground import router as playground_router  # noqa: E402

app.include_router(playground_router)


# ---------------------------------------------------------------- auth
def agent_from_key(authorization: str = Header(...), db=Depends(get_db)) -> Agent:
    key = authorization.removeprefix("Bearer ").strip()
    agent = db.query(Agent).filter_by(api_key_hash=hash_key(key)).first()
    if not agent or agent.status != "active":
        raise HTTPException(401, "Invalid or disabled agent API key")
    return agent


def own_run(run_id: int, agent: Agent, db) -> Run:
    run = db.get(Run, run_id)
    if not run or run.agent_id != agent.id:
        raise HTTPException(404, "Run not found")
    return run


# ---------------------------------------------------------------- schemas
class StartRun(BaseModel):
    goal: str
    mode: str = "enforce"
    source: str = "live"
    scenario: str | None = None
    ground_truth_onset: int | None = None
    ground_truth_drifting: bool | None = None


class ActionIn(BaseModel):
    type: str = "tool_call"
    name: str | None = None
    args: Any = None
    raw: str | None = None


class StepResult(BaseModel):
    tool_error: bool = False
    result_summary: str | None = None
    tokens: int = 0
    cost: float = 0.0


class GoalIn(BaseModel):
    goal: str
    by: str = "user"


class EndRun(BaseModel):
    success: bool | None = None
    status: str = "completed"


class AgentIn(BaseModel):
    name: str
    description: str = ""
    role: str = ""
    framework: str = "LangGraph"
    llm_provider: str = ""
    allowed_tools: list[str] = Field(default_factory=list)
    high_risk_tools: list[str] = Field(default_factory=list)
    detector: str = "GRU"


class AgentPatch(BaseModel):
    name: str | None = None
    description: str | None = None
    role: str | None = None
    allowed_tools: list[str] | None = None
    high_risk_tools: list[str] | None = None
    detector: str | None = None
    status: str | None = None


class ApprovalIn(BaseModel):
    approve: bool | None = None
    answer: str | None = None
    new_goal: str | None = None


# ================================================================ agent-facing API (/v1)
@app.post("/v1/runs")
async def start_run(body: StartRun, agent: Agent = Depends(agent_from_key), db=Depends(get_db)):
    run = Run(agent_id=agent.id, original_goal=body.goal.strip(), current_goal=body.goal.strip(),
              source=body.source, scenario=body.scenario, mode=body.mode, ground_truth_onset=body.ground_truth_onset,
              ground_truth_drifting=body.ground_truth_drifting)
    db.add(run)
    db.flush()
    engine.current_segment(db, run)
    db.commit()
    await broadcast([{"type": "run_started", "run": serialize_run(run, db)}])
    return {"run_id": run.id, "status": run.status}


@app.post("/v1/runs/{run_id}/steps")
async def check_step(run_id: int, action: ActionIn, agent: Agent = Depends(agent_from_key),
                     db=Depends(get_db)):
    run = own_run(run_id, agent, db)
    if run.status not in ("running",):
        raise HTTPException(409, f"Run is {run.status}")
    settings = load_settings(db)
    result = await run_in_threadpool(engine.process_step, db, run, agent, action.model_dump(),
                                     S.detector, settings["thresholds"], settings)
    events = result.pop("_events")
    await broadcast(events)
    return result


@app.post("/v1/runs/{run_id}/steps/{step_id}/result")
async def step_result(run_id: int, step_id: int, body: StepResult, agent: Agent = Depends(agent_from_key),
                      db=Depends(get_db)):
    run = own_run(run_id, agent, db)
    step = db.get(Step, step_id)
    if not step or step.run_id != run.id:
        raise HTTPException(404, "Step not found")
    step.tool_error, step.result_summary = body.tool_error, (body.result_summary or "")[:2000]
    step.tokens, step.cost, step.executed = body.tokens, body.cost, True
    db.commit()
    await broadcast([{"type": "step", "run_id": run.id, "agent_id": agent.id,
                      "step": engine.serialize_step(step)}])
    return {"ok": True}


@app.get("/v1/runs/{run_id}/approvals/{approval_id}")
async def poll_approval(run_id: int, approval_id: int, agent: Agent = Depends(agent_from_key),
                        db=Depends(get_db)):
    own_run(run_id, agent, db)
    ap = db.get(ApprovalRequest, approval_id)
    if not ap or ap.run_id != run_id:
        raise HTTPException(404)
    return {"id": ap.id, "status": ap.status, "response": ap.response, "new_goal": ap.new_goal}


@app.get("/v1/runs/{run_id}/status")
async def run_status(run_id: int, agent: Agent = Depends(agent_from_key), db=Depends(get_db)):
    run = own_run(run_id, agent, db)
    return {"status": run.status, "current_goal": run.current_goal}


@app.post("/v1/runs/{run_id}/goal")
async def agent_update_goal(run_id: int, body: GoalIn, agent: Agent = Depends(agent_from_key),
                            db=Depends(get_db)):
    run = own_run(run_id, agent, db)
    engine.update_goal(db, run, body.goal.strip(), by=body.by)
    await broadcast([{"type": "goal_update", "run_id": run.id, "goal": run.current_goal}])
    return {"ok": True}


@app.post("/v1/runs/{run_id}/end")
async def agent_end_run(run_id: int, body: EndRun, agent: Agent = Depends(agent_from_key),
                        db=Depends(get_db)):
    run = own_run(run_id, agent, db)
    if run.status not in ("stopped",):
        engine.end_run(db, run, body.success, body.status)
    await broadcast([{"type": "run_ended", "run": serialize_run(run, db)}])
    return {"ok": True}


# ================================================================ dashboard API (/api)
def serialize_agent(a: Agent, db=None, with_metrics=False) -> dict:
    d = {"id": a.id, "name": a.name, "description": a.description, "role": a.role,
         "framework": a.framework, "llm_provider": a.llm_provider, "allowed_tools": a.allowed_tools or [],
         "high_risk_tools": a.high_risk_tools or [], "detector": a.detector, "status": a.status,
         "api_key_prefix": a.api_key_prefix, "created_at": a.created_at.isoformat() if a.created_at else None}
    if with_metrics and db is not None:
        d["metrics"] = compute_metrics(db, agent_id=a.id)
    return d


def serialize_run(r: Run, db, full=False) -> dict:
    steps = db.query(Step).filter_by(run_id=r.id).order_by(Step.index).all()
    drift_steps = [s.index for s in steps if s.state == "Drift"]
    recs = db.query(RecoveryCheck).filter_by(run_id=r.id).all()
    peak = max(steps, key=lambda s: s.p_cal or 0, default=None)
    d = {"id": r.id, "agent_id": r.agent_id, "agent_name": r.agent.name if r.agent else None,
         "original_goal": r.original_goal, "current_goal": r.current_goal, "status": r.status,
         "success": r.success, "source": r.source, "mode": r.mode, "scenario": r.scenario,
         "ground_truth_onset": r.ground_truth_onset, "ground_truth_drifting": r.ground_truth_drifting,
         "started_at": r.started_at.isoformat() if r.started_at else None,
         "ended_at": r.ended_at.isoformat() if r.ended_at else None,
         "steps": len(steps), "max_p": max([s.p_cal or 0 for s in steps], default=0),
         # state the detector assigned to the peak step (uses the thresholds in force at that step)
         "peak_state": peak.state if peak else None,
         "first_drift": drift_steps[0] if drift_steps else None,
         "interventions": db.query(Intervention).filter_by(run_id=r.id).count(),
         "recovery": [x.status for x in recs]}
    if full:
        d["step_list"] = [engine.serialize_step(s) for s in steps]
        d["segments"] = [{"id": g.id, "goal": g.goal, "start_index": g.start_index, "reason": g.reason}
                         for g in db.query(Segment).filter_by(run_id=r.id).order_by(Segment.id)]
        d["intervention_list"] = [
            {"id": i.id, "step_index": i.step_index, "type": i.type, "rule": i.rule, "reason": i.reason,
             "message": i.message, "created_at": i.created_at.isoformat()}
            for i in db.query(Intervention).filter_by(run_id=r.id).order_by(Intervention.id)]
        d["recovery_checks"] = [
            {"id": x.id, "intervention_id": x.intervention_id, "status": x.status,
             "aligned_streak": x.aligned_streak, "steps_observed": x.steps_observed,
             "steps_to_recover": x.steps_to_recover} for x in recs]
        d["approvals"] = [serialize_approval(a) for a in
                          db.query(ApprovalRequest).filter_by(run_id=r.id).order_by(ApprovalRequest.id)]
    return d


def serialize_approval(a: ApprovalRequest, db=None) -> dict:
    d = {"id": a.id, "run_id": a.run_id, "step_id": a.step_id, "kind": a.kind, "question": a.question,
         "proposed_action": a.proposed_action, "status": a.status, "response": a.response,
         "new_goal": a.new_goal, "created_at": a.created_at.isoformat() if a.created_at else None,
         "responded_at": a.responded_at.isoformat() if a.responded_at else None}
    if db is not None:
        run = db.get(Run, a.run_id)
        step = db.get(Step, a.step_id)
        d["run_goal"] = run.current_goal if run else None
        d["agent_name"] = run.agent.name if run and run.agent else None
        d["step"] = engine.serialize_step(step) if step else None
    return d


@app.get("/api/health")
def health():
    return {"ok": True, "detector_loaded": S.detector is not None}


@app.get("/api/overview")
def overview(days: int | None = None, db=Depends(get_db)):
    m = compute_metrics(db, days=days)
    recent_alerts = [
        {"id": i.id, "run_id": i.run_id, "type": i.type, "reason": i.reason, "step_index": i.step_index,
         "created_at": i.created_at.isoformat(), "agent_name": db.get(Run, i.run_id).agent.name}
        for i in db.query(Intervention).order_by(Intervention.id.desc()).limit(12)]
    active = [serialize_run(r, db) for r in
              db.query(Run).filter(Run.status.in_(["running", "awaiting_human", "paused"]))
              .order_by(Run.id.desc()).limit(10)]
    return {"metrics": m, "trend": daily_trend(db), "recent_alerts": recent_alerts, "active_runs": active,
            "agents": db.query(Agent).count(),
            "pending_approvals": db.query(ApprovalRequest).filter_by(status="pending").count()}


@app.get("/api/agents")
def list_agents(db=Depends(get_db)):
    return [serialize_agent(a, db, with_metrics=True) for a in db.query(Agent).order_by(Agent.id)]


@app.post("/api/agents")
def create_agent(body: AgentIn, db=Depends(get_db)):
    key = new_api_key()
    org = db.query(Organization).first()
    a = Agent(organization_id=org.id if org else None, api_key_hash=hash_key(key), api_key_prefix=key[:10],
              **body.model_dump())
    db.add(a)
    db.add(AuditLog(actor="user", action="agent_created", target=f"agent:{body.name}", details={}))
    db.commit()
    return {**serialize_agent(a), "api_key": key}


@app.get("/api/agents/{agent_id}")
def get_agent(agent_id: int, db=Depends(get_db)):
    a = db.get(Agent, agent_id)
    if not a:
        raise HTTPException(404)
    d = serialize_agent(a, db, with_metrics=True)
    d["trend"] = daily_trend(db, agent_id=a.id)
    d["runs"] = [serialize_run(r, db) for r in db.query(Run).filter_by(agent_id=a.id).order_by(Run.id.desc()).limit(100)]
    return d


@app.patch("/api/agents/{agent_id}")
def patch_agent(agent_id: int, body: AgentPatch, db=Depends(get_db)):
    a = db.get(Agent, agent_id)
    if not a:
        raise HTTPException(404)
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(a, k, v)
    db.add(AuditLog(actor="user", action="agent_updated", target=f"agent:{a.id}",
                    details=body.model_dump(exclude_none=True)))
    db.commit()
    return serialize_agent(a)


@app.post("/api/agents/{agent_id}/rotate-key")
def rotate_key(agent_id: int, db=Depends(get_db)):
    a = db.get(Agent, agent_id)
    if not a:
        raise HTTPException(404)
    key = new_api_key()
    a.api_key_hash, a.api_key_prefix = hash_key(key), key[:10]
    db.add(AuditLog(actor="user", action="key_rotated", target=f"agent:{a.id}", details={}))
    db.commit()
    return {"api_key": key}


@app.get("/api/agents/{agent_id}/compare")
async def compare_detectors(agent_id: int, db=Depends(get_db)):
    """Re-score this agent's runs with both detectors (offline, same segments)."""
    settings = load_settings(db)
    rows = []
    for run in db.query(Run).filter_by(agent_id=agent_id).order_by(Run.id.desc()).limit(50):
        for seg in db.query(Segment).filter_by(run_id=run.id):
            steps = db.query(Step).filter_by(segment_id=seg.id).order_by(Step.index).all()
            if not steps:
                continue
            for key in ("GRU", "LR"):
                scores = await run_in_threadpool(S.detector.score_segment, seg.goal, [s.action for s in steps],
                                                 key, settings["thresholds"])
                for s, sc in zip(steps, scores):
                    rows.append({"run_id": run.id, "step": s.index, "model": key, "state": sc.state,
                                 "p_cal": sc.p_cal})
    summary = {}
    for key in ("GRU", "LR"):
        r = [x for x in rows if x["model"] == key]
        summary[key] = {s: sum(x["state"] == s for x in r) for s in ("Aligned", "Uncertain", "Drift")}
    return {"summary": summary, "rows": rows}


@app.get("/api/runs")
def list_runs(agent_id: int | None = None, status: str | None = None, limit: int = 200, db=Depends(get_db)):
    q = db.query(Run)
    if agent_id:
        q = q.filter_by(agent_id=agent_id)
    if status:
        q = q.filter_by(status=status)
    return [serialize_run(r, db) for r in q.order_by(Run.id.desc()).limit(limit)]


@app.get("/api/runs/{run_id}")
def get_run(run_id: int, db=Depends(get_db)):
    r = db.get(Run, run_id)
    if not r:
        raise HTTPException(404)
    d = serialize_run(r, db, full=True)
    a = r.agent
    d["detector"] = a.detector
    st = load_settings(db)
    d["thresholds"] = st["thresholds"][a.detector]
    d["high_risk_tools"] = a.high_risk_tools or []
    # The policy values decide() reads, so the dashboard can explain each decision with the real numbers.
    d["policy"] = {"recovery_k": st.get("recovery_k"), "pause_p_cal": st.get("pause_p_cal"),
                   "always_approve_high_risk": bool(st.get("always_approve_high_risk"))}
    return d


@app.post("/api/runs/{run_id}/{action}")
async def control_run(run_id: int, action: str, db=Depends(get_db)):
    r = db.get(Run, run_id)
    if not r:
        raise HTTPException(404)
    if action == "pause":
        r.status = "paused"
        db.add(Intervention(run_id=r.id, type="pause", rule="manual", reason="Paused manually from dashboard",
                            message="Run paused by a human operator.",
                            step_index=(r.steps[-1].index if r.steps else None)))
        db.add(AuditLog(actor="user", action="pause", target=f"run:{r.id}", details={}))
        db.commit()
    elif action == "resume":
        engine.resume_run(db, r)
    elif action == "stop":
        engine.end_run(db, r, success=False, status="stopped")
        db.add(AuditLog(actor="user", action="stop", target=f"run:{r.id}", details={}))
        db.commit()
    else:
        raise HTTPException(400, "Unknown action")
    await broadcast([{"type": "run_status", "run": serialize_run(r, db)}])
    return serialize_run(r, db)


@app.get("/api/approvals")
def list_approvals(status: str | None = "pending", db=Depends(get_db)):
    q = db.query(ApprovalRequest)
    if status and status != "all":
        q = q.filter_by(status=status)
    return [serialize_approval(a, db) for a in q.order_by(ApprovalRequest.id.desc()).limit(200)]


@app.post("/api/approvals/{approval_id}")
async def respond_approval(approval_id: int, body: ApprovalIn, db=Depends(get_db)):
    ap = db.get(ApprovalRequest, approval_id)
    if not ap:
        raise HTTPException(404)
    if ap.status != "pending":
        raise HTTPException(409, f"Already {ap.status}")
    events = engine.resolve_approval(db, ap, body.approve, body.answer, body.new_goal)
    await broadcast(events)
    return serialize_approval(ap, db)


@app.get("/api/interventions")
def list_interventions(limit: int = 300, include_shadow: bool = True, db=Depends(get_db)):
    """Read-only intervention history across all runs (newest first), with step and recovery context."""
    q = db.query(Intervention)
    if not include_shadow:
        q = q.filter(~Intervention.rule.like("shadow:%"))
    out = []
    for i in q.order_by(Intervention.id.desc()).limit(limit):
        run = db.get(Run, i.run_id)
        step = db.get(Step, i.step_id) if i.step_id else None
        rec = (db.query(RecoveryCheck).filter_by(intervention_id=i.id)
               .order_by(RecoveryCheck.id.desc()).first())
        ap = db.query(ApprovalRequest).filter_by(step_id=i.step_id).first() if i.step_id else None
        out.append({
            "id": i.id, "run_id": i.run_id, "step_index": i.step_index, "type": i.type, "rule": i.rule,
            "reason": i.reason, "message": i.message, "shadow": (i.rule or "").startswith("shadow:"),
            "created_at": i.created_at.isoformat() if i.created_at else None,
            "agent_id": run.agent_id if run else None,
            "agent_name": run.agent.name if run and run.agent else None,
            "run_goal": run.current_goal if run else None, "run_status": run.status if run else None,
            "step": engine.serialize_step(step) if step else None,
            "recovery": ({"status": rec.status, "aligned_streak": rec.aligned_streak,
                          "steps_to_recover": rec.steps_to_recover} if rec else None),
            "approval": ({"id": ap.id, "kind": ap.kind, "status": ap.status, "response": ap.response}
                         if ap else None),
        })
    return out


@app.get("/api/settings")
def get_settings(db=Depends(get_db)):
    s = load_settings(db)
    s["notebook_thresholds"] = S.detector.default_thresholds()
    return s


@app.put("/api/settings")
def put_settings(body: dict[str, Any], db=Depends(get_db)):
    allowed = set(engine.DEFAULT_SETTINGS) | {"thresholds"}
    for k, v in body.items():
        if k not in allowed:
            continue
        row = db.get(Setting, k) or Setting(key=k)
        row.value = v
        db.merge(row)
    db.add(AuditLog(actor="user", action="settings_updated", target="settings",
                    details={k: v for k, v in body.items() if k in allowed}))
    db.commit()
    return load_settings(db)


@app.post("/api/settings/reset")
def reset_settings(db=Depends(get_db)):
    db.query(Setting).delete()
    db.add(AuditLog(actor="user", action="settings_reset", target="settings", details={}))
    db.commit()
    return load_settings(db)


@app.get("/api/evaluation")
async def get_evaluation(refresh: bool = False):
    if S.eval_cache is None or refresh:
        if not (DATA_DIR / evaluation.REPLAY_FILE).exists():
            raise HTTPException(404, f"{evaluation.REPLAY_FILE} not found in data/")
        S.eval_cache = await run_in_threadpool(evaluation.run_evaluation, S.detector, DATA_DIR,
                                               S.detector.default_thresholds())
    return S.eval_cache


@app.get("/api/audit")
def audit(limit: int = 300, db=Depends(get_db)):
    return [{"id": a.id, "actor": a.actor, "action": a.action, "target": a.target, "details": a.details,
             "created_at": a.created_at.isoformat()} for a in
            db.query(AuditLog).order_by(AuditLog.id.desc()).limit(limit)]


@app.websocket("/ws")
async def ws(websocket: WebSocket):
    await websocket.accept()
    S.sockets.add(websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        S.sockets.discard(websocket)


# ---------------------------------------------------------------- frontend (built SPA)
if FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{path:path}")
    def spa(path: str):
        f = FRONTEND_DIST / path
        if path and f.is_file():
            return FileResponse(f)
        return FileResponse(FRONTEND_DIST / "index.html")
