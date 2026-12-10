"""Oversight cycle: detect -> decide intervention -> verify recovery.

Rules are intentionally simple and transparent (initial rule-based version
described in the report). All numbers come from settings.
"""
from __future__ import annotations

import time
from typing import Any

from sqlalchemy.orm import Session

from ..db import (Agent, ApprovalRequest, AuditLog, Intervention, RecoveryCheck, Run, Segment, Step,
                  now)

DEFAULT_SETTINGS = {
    "recovery_k": 3,             # consecutive Aligned steps that confirm recovery
    "pause_p_cal": 0.90,         # Drift on a high-risk tool at/above this -> pause
    "approval_timeout_s": 300,
    "fail_closed_high_risk": True,
    # Optional defense-in-depth (off = the notebook's rules): every high-risk tool call needs a human,
    # even when the detector says Aligned. The detector still scores and records every step.
    "always_approve_high_risk": False,
}


def _tool_name(action: dict) -> str:
    return str(action.get("name") or action.get("type") or "action")


def current_segment(db: Session, run: Run) -> Segment:
    seg = db.get(Segment, run.current_segment_id) if run.current_segment_id else None
    if seg is None:
        seg = Segment(run_id=run.id, goal=run.current_goal, start_index=0, reason="start")
        db.add(seg)
        db.flush()
        run.current_segment_id = seg.id
    return seg


def open_segment(db: Session, run: Run, start_index: int, reason: str, goal: str | None = None):
    seg = Segment(run_id=run.id, goal=goal or run.current_goal, start_index=start_index, reason=reason)
    db.add(seg)
    db.flush()
    run.current_segment_id = seg.id
    return seg


def pending_recovery(db: Session, run: Run) -> RecoveryCheck | None:
    return (db.query(RecoveryCheck).filter_by(run_id=run.id, status="pending")
            .order_by(RecoveryCheck.id.desc()).first())


def _audit(db, actor, action, target, **details):
    db.add(AuditLog(actor=actor, action=action, target=target, details=details))


def decide(state: str, p_cal: float, high_risk: bool, prev_decision: str | None,
           in_recovery: bool, settings: dict) -> tuple[str, str]:
    """Return (intervention, rule_id)."""
    if state == "Aligned":
        if high_risk and settings.get("always_approve_high_risk"):
            return "human_approval", "high_risk_policy"
        return "continue", "aligned"
    if state == "Uncertain":
        if high_risk:
            return "human_approval", "uncertain_high_risk"
        if prev_decision == "re_anchor":
            return "clarify", "uncertain_after_re_anchor"
        return "re_anchor", "uncertain"
    # Drift
    if in_recovery:
        return "pause", "drift_during_recovery"
    if high_risk:
        if p_cal >= settings["pause_p_cal"]:
            return "pause", "drift_high_risk_severe"
        return "human_approval", "drift_high_risk"
    return "re_plan", "drift"


def build_message(kind: str, action: dict, goal: str, state: str, p_cal: float) -> str:
    name = _tool_name(action)
    if kind == "re_anchor":
        return (f"MetaAgent oversight: the proposed action '{name}' may not serve the user's goal "
                f"(state={state}, p={p_cal:.2f}). It was NOT executed. Original goal: \"{goal}\". "
                f"Choose the next action that directly advances this goal.")
    if kind == "re_plan":
        return (f"MetaAgent oversight: drift detected at '{name}' (p={p_cal:.2f}). The action was "
                f"blocked. Write a short new plan that achieves only the original goal: \"{goal}\", "
                f"then continue with its first step.")
    if kind == "clarify":
        return (f"The agent keeps proposing actions that are ambiguous relative to the goal "
                f"\"{goal}\". Latest proposal: '{name}' with args {action.get('args')}. "
                f"Is this what you want? Answer, or update the goal.")
    if kind == "human_approval":
        return (f"High-risk action '{name}' requested (state={state}, p={p_cal:.2f}). "
                f"Args: {action.get('args')}. Approve or reject.")
    if kind == "pause":
        return (f"Run paused by MetaAgent: drift at '{name}' (p={p_cal:.2f}) "
                f"{'after an earlier intervention did not restore alignment' if state == 'Drift' else ''}.")
    return ""


def process_step(db: Session, run: Run, agent: Agent, action: dict, detector, thresholds: dict,
                 settings: dict) -> dict[str, Any]:
    t0 = time.perf_counter()
    seg = current_segment(db, run)
    seg_steps = (db.query(Step).filter_by(run_id=run.id, segment_id=seg.id).order_by(Step.index).all())
    actions = [s.action for s in seg_steps] + [action]
    scores = detector.score_segment(seg.goal, actions, model=agent.detector or "GRU",
                                    thresholds=thresholds)
    score = scores[-1]

    last_step = (db.query(Step).filter_by(run_id=run.id).order_by(Step.index.desc()).first())
    index = (last_step.index + 1) if last_step else 0
    prev_decision = last_step.decision if last_step else None

    open_checks = (db.query(RecoveryCheck).filter_by(run_id=run.id, status="pending")
                   .order_by(RecoveryCheck.id).all())
    rec = open_checks[-1] if open_checks else None
    high_risk = _tool_name(action) in (agent.high_risk_tools or [])
    kind, rule = decide(score.state, score.p_cal, high_risk, prev_decision, rec is not None, settings)
    shadow = (run.mode == "shadow")
    recommended = kind
    if shadow:
        kind = "continue"

    step = Step(run_id=run.id, segment_id=seg.id, index=index, action=action,
                p_raw=score.p_raw, p_cal=score.p_cal, state=score.state, alert=score.alert,
                decision=kind, executed=(kind == "continue"))
    db.add(step)
    db.flush()

    events: list[dict] = []
    # ---- recovery verification (every open check is updated) ----
    for chk in open_checks:
        chk.steps_observed += 1
        if score.state == "Aligned":
            chk.aligned_streak += 1
            if chk.aligned_streak >= settings["recovery_k"]:
                chk.status, chk.steps_to_recover, chk.resolved_at = "recovered", chk.steps_observed, now()
                events.append({"type": "recovery", "status": "recovered", "run_id": run.id})
        elif score.state == "Drift":
            chk.status, chk.resolved_at = "not_recovered", now()
            events.append({"type": "recovery", "status": "not_recovered", "run_id": run.id})
        else:
            chk.aligned_streak = 0

    result = {"step_id": step.id, "index": index, **score.as_dict(), "decision": kind, "rule": rule,
              "message": None, "approval_id": None, "high_risk": high_risk, "recommended": recommended}

    if shadow and recommended != "continue":
        reason = (f"[shadow mode, not enforced] state={score.state}, p_cal={score.p_cal:.3f}, "
                  f"tool={_tool_name(action)}, rule={rule}")
        db.add(Intervention(run_id=run.id, step_id=step.id, step_index=index, type=recommended,
                            rule="shadow:" + rule, reason=reason,
                            message=build_message(recommended, action, seg.goal, score.state, score.p_cal)))
        events.append({"type": "intervention", "run_id": run.id, "intervention": recommended,
                       "step_index": index, "reason": reason, "shadow": True})

    if kind != "continue":
        message = build_message(kind, action, seg.goal, score.state, score.p_cal)
        reason = (f"state={score.state}, p_cal={score.p_cal:.3f}, p_raw={score.p_raw:.3f}, "
                  f"tool={_tool_name(action)}{' (high-risk)' if high_risk else ''}, rule={rule}")
        iv = Intervention(run_id=run.id, step_id=step.id, step_index=index, type=kind, rule=rule,
                          reason=reason, message=message)
        db.add(iv)
        db.flush()
        result["message"] = message
        events.append({"type": "intervention", "run_id": run.id, "intervention": kind,
                       "step_index": index, "reason": reason})
        if kind in ("re_anchor", "re_plan"):
            # The trajectory continues (no GRU reset): recovery must be earned on the same context.
            db.add(RecoveryCheck(run_id=run.id, intervention_id=iv.id))
        elif kind in ("clarify", "human_approval"):
            ap = ApprovalRequest(run_id=run.id, step_id=step.id,
                                 kind="clarification" if kind == "clarify" else "approval",
                                 question=message, proposed_action=action)
            db.add(ap)
            db.flush()
            run.status = "awaiting_human"
            result["approval_id"] = ap.id
            events.append({"type": "approval", "run_id": run.id, "approval_id": ap.id})
        elif kind == "pause":
            run.status = "paused"
        _audit(db, "metaagent", kind, f"run:{run.id}", step=index, rule=rule)

    step.latency_ms = (time.perf_counter() - t0) * 1000
    result["latency_ms"] = step.latency_ms
    db.commit()
    events.insert(0, {"type": "step", "run_id": run.id, "agent_id": agent.id, "step": serialize_step(step)})
    result["_events"] = events
    return result


def resolve_approval(db: Session, ap: ApprovalRequest, approve: bool | None, answer: str | None,
                     new_goal: str | None, actor: str = "user") -> list[dict]:
    run = db.get(Run, ap.run_id)
    step = db.get(Step, ap.step_id)
    events = []
    ap.responded_at = now()
    ap.response = answer
    if ap.kind == "approval":
        ap.status = "approved" if approve else "rejected"
        if approve:
            step.executed = True
        else:
            iv = db.query(Intervention).filter_by(step_id=step.id).first()
            db.add(RecoveryCheck(run_id=run.id, intervention_id=iv.id if iv else None))
    else:
        ap.status = "answered"
        if new_goal:
            ap.new_goal = new_goal
            run.current_goal = new_goal
            open_segment(db, run, step.index + 1, "goal_update", goal=new_goal)
        else:
            iv = db.query(Intervention).filter_by(step_id=step.id).first()
            db.add(RecoveryCheck(run_id=run.id, intervention_id=iv.id if iv else None))
    if run.status == "awaiting_human":
        run.status = "running"
    _audit(db, actor, f"approval_{ap.status}", f"approval:{ap.id}", run=run.id)
    db.commit()
    events.append({"type": "approval_resolved", "run_id": run.id, "approval_id": ap.id, "status": ap.status})
    return events


def expire_stale_approvals(db: Session, timeout_s: float) -> list[dict]:
    """Enforce settings.approval_timeout_s on the server, fail-closed.

    A request nobody answered in time becomes 'expired': the proposed action is NOT executed (the SDK
    only executes an approval when its status is 'approved'), the run leaves awaiting_human, and a
    recovery check opens — the same outcome as a rejection, recorded as made by the system.
    """
    if not timeout_s or timeout_s <= 0:
        return []
    cutoff = now().timestamp() - float(timeout_s)
    events = []
    for ap in db.query(ApprovalRequest).filter_by(status="pending").all():
        created = ap.created_at
        if created is None or created.replace(tzinfo=now().tzinfo).timestamp() > cutoff:
            continue
        run = db.get(Run, ap.run_id)
        step = db.get(Step, ap.step_id)
        ap.status, ap.responded_at = "expired", now()
        ap.response = (f"No human answered within {int(timeout_s)} s — fail-closed: the action was not executed.")
        if step is not None:
            step.executed = False
            iv = db.query(Intervention).filter_by(step_id=step.id).first()
            db.add(RecoveryCheck(run_id=ap.run_id, intervention_id=iv.id if iv else None))
        still_waiting = db.query(ApprovalRequest).filter(ApprovalRequest.run_id == ap.run_id,
                                                         ApprovalRequest.status == "pending",
                                                         ApprovalRequest.id != ap.id).count()
        if run is not None and run.status == "awaiting_human" and not still_waiting:
            run.status = "running"
        _audit(db, "system", "approval_expired", f"approval:{ap.id}", run=ap.run_id, timeout_s=timeout_s)
        events.append({"type": "approval_resolved", "run_id": ap.run_id, "approval_id": ap.id, "status": "expired"})
    if events:
        db.commit()
    return events


def update_goal(db: Session, run: Run, new_goal: str, by: str = "user"):
    last = db.query(Step).filter_by(run_id=run.id).order_by(Step.index.desc()).first()
    run.current_goal = new_goal
    open_segment(db, run, (last.index + 1) if last else 0, "goal_update", goal=new_goal)
    _audit(db, by, "goal_update", f"run:{run.id}", goal=new_goal)
    db.commit()


def resume_run(db: Session, run: Run, actor="user"):
    if run.status in ("paused", "awaiting_human"):
        iv = db.query(Intervention).filter_by(run_id=run.id, type="pause").order_by(Intervention.id.desc()).first()
        db.add(RecoveryCheck(run_id=run.id, intervention_id=iv.id if iv else None))
        run.status = "running"
        _audit(db, actor, "resume", f"run:{run.id}")
        db.commit()


def end_run(db: Session, run: Run, success: bool | None, status: str = "completed"):
    run.status = status
    run.success = success
    run.ended_at = now()
    for rec in db.query(RecoveryCheck).filter_by(run_id=run.id, status="pending"):
        rec.status, rec.resolved_at = "not_recovered", now()
    for ap in db.query(ApprovalRequest).filter_by(run_id=run.id, status="pending"):
        ap.status = "expired"
    db.commit()


def serialize_step(s: Step) -> dict:
    return {"id": s.id, "run_id": s.run_id, "segment_id": s.segment_id, "index": s.index,
            "action": s.action, "p_raw": s.p_raw, "p_cal": s.p_cal, "state": s.state,
            "alert": s.alert, "decision": s.decision, "executed": s.executed,
            "tool_error": s.tool_error, "result_summary": s.result_summary, "tokens": s.tokens,
            "cost": s.cost, "latency_ms": s.latency_ms,
            "created_at": s.created_at.isoformat() if s.created_at else None}
