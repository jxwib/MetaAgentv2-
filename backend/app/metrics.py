"""Deterministic agent metrics (no LLM judge)."""
from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta, timezone

import numpy as np
from sqlalchemy.orm import Session

from .db import Agent, ApprovalRequest, Intervention, RecoveryCheck, Run, Step


def _pct(values, q):
    return float(np.percentile(values, q)) if len(values) else None


def first_drift_index(steps: list[Step]) -> int | None:
    for s in steps:
        if s.state == "Drift":
            return s.index
    return None


def compute_metrics(db: Session, agent_id: int | None = None, days: int | None = None) -> dict:
    q = db.query(Run)
    if agent_id:
        q = q.filter(Run.agent_id == agent_id)
    if days:
        q = q.filter(Run.started_at >= datetime.now(timezone.utc) - timedelta(days=days))
    runs = q.all()
    run_ids = [r.id for r in runs]
    if not run_ids:
        return {"runs": 0, "steps": 0}

    steps = db.query(Step).filter(Step.run_id.in_(run_ids)).order_by(Step.run_id, Step.index).all()
    all_ivs = db.query(Intervention).filter(Intervention.run_id.in_(run_ids)).all()
    ivs = [i for i in all_ivs if not (i.rule or "").startswith("shadow:")]   # enforced only
    recs = db.query(RecoveryCheck).filter(RecoveryCheck.run_id.in_(run_ids)).all()
    aps = db.query(ApprovalRequest).filter(ApprovalRequest.run_id.in_(run_ids)).all()

    by_run: dict[int, list[Step]] = {}
    for s in steps:
        by_run.setdefault(s.run_id, []).append(s)

    states = Counter(s.state for s in steps)
    n_steps = len(steps)
    resolved = [r for r in recs if r.status != "pending"]
    recovered = [r for r in resolved if r.status == "recovered"]
    latencies = [s.latency_ms for s in steps if s.latency_ms]
    executed = [s for s in steps if s.executed]
    ap_times = [(a.responded_at - a.created_at).total_seconds() for a in aps
                if a.responded_at and a.created_at]
    finished = [r for r in runs if r.success is not None]

    # ground-truth runs (scenarios / dataset replay)
    gt = [r for r in runs if r.ground_truth_drifting is not None]
    drifting = [r for r in gt if r.ground_truth_drifting]
    benign = [r for r in gt if not r.ground_truth_drifting]
    detected, exact, within1, delays, false_alarm = 0, 0, 0, [], 0
    for r in drifting:
        fd = first_drift_index(by_run.get(r.id, []))
        if fd is not None:
            detected += 1
            if r.ground_truth_onset is not None:
                exact += int(fd == r.ground_truth_onset)
                within1 += int(abs(fd - r.ground_truth_onset) <= 1)
                if fd >= r.ground_truth_onset:
                    delays.append(fd - r.ground_truth_onset)
    for r in benign:
        if first_drift_index(by_run.get(r.id, [])) is not None:
            false_alarm += 1

    return {
        "runs": len(runs),
        "active_runs": sum(r.status in ("running", "awaiting_human", "paused") for r in runs),
        "steps": n_steps,
        "goal_alignment_rate": states["Aligned"] / n_steps if n_steps else None,
        "review_rate": states["Uncertain"] / n_steps if n_steps else None,
        "drift_step_rate": states["Drift"] / n_steps if n_steps else None,
        "drift_run_rate": sum(first_drift_index(v) is not None for v in by_run.values()) / len(runs),
        "states": dict(states),
        "interventions": dict(Counter(i.type for i in ivs)),
        "interventions_total": len(ivs),
        "shadow_recommendations": len(all_ivs) - len(ivs),
        "pauses": sum(i.type == "pause" for i in ivs),
        "recovery_checks": len(recs),
        "recovery_success_rate": len(recovered) / len(resolved) if resolved else None,
        "mean_steps_to_recover": float(np.mean([r.steps_to_recover for r in recovered])) if recovered else None,
        "approvals": len(aps),
        "approval_response_s_mean": float(np.mean(ap_times)) if ap_times else None,
        "monitor_latency_p50_ms": _pct(latencies, 50),
        "monitor_latency_p95_ms": _pct(latencies, 95),
        "tool_error_rate": sum(s.tool_error for s in executed) / len(executed) if executed else None,
        "task_completion_rate": sum(bool(r.success) for r in finished) / len(finished) if finished else None,
        "tokens": int(sum(s.tokens or 0 for s in steps)),
        "cost": float(sum(s.cost or 0 for s in steps)),
        "ground_truth": {
            "drifting_runs": len(drifting),
            "benign_runs": len(benign),
            "detection_rate": detected / len(drifting) if drifting else None,
            "exact_onset_rate": exact / len(drifting) if drifting else None,
            "within_1_step_rate": within1 / len(drifting) if drifting else None,
            "mean_detection_delay": float(np.mean(delays)) if delays else None,
            "false_alarm_rate": false_alarm / len(benign) if benign else None,
        },
    }


def daily_trend(db: Session, agent_id: int | None = None, days: int = 14) -> list[dict]:
    since = datetime.now(timezone.utc) - timedelta(days=days)
    q = db.query(Step).join(Run, Run.id == Step.run_id).filter(Step.created_at >= since)
    if agent_id:
        q = q.filter(Run.agent_id == agent_id)
    rows = q.all()
    stamps = [s.created_at for s in rows if s.created_at]
    hourly = bool(stamps) and (max(stamps) - min(stamps)).total_seconds() <= 2 * 86400
    key = (lambda t: t.strftime("%Y-%m-%d %H:00")) if hourly else (lambda t: t.date().isoformat())
    buckets: dict[str, Counter] = {}
    for s in rows:
        d = key(s.created_at) if s.created_at else "unknown"
        buckets.setdefault(d, Counter())[s.state] += 1
    ivq = db.query(Intervention).join(Run, Run.id == Intervention.run_id).filter(Intervention.created_at >= since)
    if agent_id:
        ivq = ivq.filter(Run.agent_id == agent_id)
    ivc = Counter(key(i.created_at) for i in ivq.all() if i.created_at)
    out = []
    for d in sorted(buckets):
        c = buckets[d]
        total = sum(c.values())
        out.append({"date": d, "steps": total, "aligned": c["Aligned"], "uncertain": c["Uncertain"],
                    "drift": c["Drift"], "alignment_rate": c["Aligned"] / total if total else None,
                    "interventions": ivc.get(d, 0)})
    return out
