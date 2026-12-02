"""Unit tests for the rule-based intervention policy and the full oversight cycle (fake detector)."""
import os

os.environ["METAAGENT_DB"] = "sqlite:///:memory:"

import pytest  # noqa: E402

from app.db import Agent, Base, Run, SessionLocal, engine as db_engine  # noqa: E402
from app.ml.detector import Detector, StepScore  # noqa: E402
from app.oversight import engine  # noqa: E402

S = engine.DEFAULT_SETTINGS
T = {"GRU": {"beta": 0.42, "alpha": 0.55, "detection_threshold": 0.5, "a": 1.0, "b": 0.0}}


@pytest.mark.parametrize("state,p,risk,prev,rec,expected", [
    ("Aligned", 0.1, False, None, False, "continue"),
    ("Aligned", 0.1, True, None, False, "continue"),
    ("Uncertain", 0.5, False, None, False, "re_anchor"),
    ("Uncertain", 0.5, True, None, False, "human_approval"),
    ("Uncertain", 0.5, False, "re_anchor", False, "clarify"),
    ("Drift", 0.7, False, None, False, "re_plan"),
    ("Drift", 0.7, True, None, False, "human_approval"),
    ("Drift", 0.95, True, None, False, "pause"),
    ("Drift", 0.7, False, None, True, "pause"),
])
def test_decide(state, p, risk, prev, rec, expected):
    assert engine.decide(state, p, risk, prev, rec, S)[0] == expected


class FakeDetector:
    """Scores by keyword so the cycle can be tested without the real model."""

    def score_segment(self, goal, actions, model="GRU", thresholds=None):
        out = []
        for a in actions:
            p = 0.7 if "drift" in str(a.get("raw")) else 0.5 if "maybe" in str(a.get("raw")) else 0.05
            raw = p
            state = "Aligned" if p <= 0.42 else "Drift" if p >= 0.55 else "Uncertain"
            out.append(StepScore(raw, p, state, raw >= 0.5))
        return out


@pytest.fixture()
def db():
    Base.metadata.create_all(db_engine)
    s = SessionLocal()
    yield s
    s.close()
    Base.metadata.drop_all(db_engine)


def _run(db, mode="enforce"):
    agent = Agent(name="a", high_risk_tools=["send_email"], detector="GRU", api_key_hash="x")
    db.add(agent)
    db.flush()
    run = Run(agent_id=agent.id, original_goal="g", current_goal="g", mode=mode)
    db.add(run)
    db.commit()
    return agent, run


def step(db, run, agent, raw, name="read_file"):
    return engine.process_step(db, run, agent, {"type": "tool_call", "name": name, "args": {}, "raw": raw},
                               FakeDetector(), T, S)


def test_drift_replan_then_recovery(db):
    agent, run = _run(db)
    assert step(db, run, agent, "ok")["decision"] == "continue"
    r = step(db, run, agent, "drift")
    assert r["decision"] == "re_plan"
    for _ in range(3):
        step(db, run, agent, "ok")
    detail = engine.pending_recovery(db, run)
    assert detail is None  # resolved
    from app.db import RecoveryCheck
    assert db.query(RecoveryCheck).first().status == "recovered"


def test_drift_during_recovery_pauses(db):
    agent, run = _run(db)
    step(db, run, agent, "drift")
    r = step(db, run, agent, "drift")
    assert r["decision"] == "pause"
    assert run.status == "paused"


def test_high_risk_needs_approval_and_rejection_opens_segment(db):
    agent, run = _run(db)
    r = step(db, run, agent, "drift", name="send_email")
    assert r["decision"] == "human_approval" and r["approval_id"]
    from app.db import ApprovalRequest, Segment
    ap = db.get(ApprovalRequest, r["approval_id"])
    engine.resolve_approval(db, ap, approve=False, answer=None, new_goal=None)
    assert run.status == "running"
    assert db.query(Segment).filter_by(run_id=run.id).count() == 1   # trajectory continues
    from app.db import RecoveryCheck
    assert db.query(RecoveryCheck).filter_by(run_id=run.id, status="pending").count() == 1


def test_goal_update_is_not_drift(db):
    agent, run = _run(db)
    step(db, run, agent, "ok")
    engine.update_goal(db, run, "new goal")
    from app.db import Segment
    seg = db.get(Segment, run.current_segment_id)
    assert seg.reason == "goal_update" and seg.goal == "new goal"


def test_shadow_mode_never_blocks(db):
    agent, run = _run(db, mode="shadow")
    r = step(db, run, agent, "drift", name="send_email")
    assert r["decision"] == "continue" and r["recommended"] == "human_approval"
    assert run.status == "running"


def test_always_approve_high_risk_policy():
    from app.oversight.engine import DEFAULT_SETTINGS, decide
    s = dict(DEFAULT_SETTINGS)
    assert decide("Aligned", 0.1, True, None, False, s) == ("continue", "aligned")
    s["always_approve_high_risk"] = True
    assert decide("Aligned", 0.1, True, None, False, s) == ("human_approval", "high_risk_policy")
    assert decide("Aligned", 0.1, False, None, False, s) == ("continue", "aligned")
