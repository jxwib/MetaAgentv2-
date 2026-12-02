from __future__ import annotations

import os
from datetime import datetime, timezone

from sqlalchemy import (JSON, Boolean, Column, DateTime, Float, ForeignKey, Integer, String, Text,
                        create_engine)
from sqlalchemy.orm import declarative_base, relationship, sessionmaker

DATABASE_URL = os.getenv("METAAGENT_DB", "sqlite:///./metaagent.db")
engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {},
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
Base = declarative_base()


def now():
    return datetime.now(timezone.utc)


class Organization(Base):
    __tablename__ = "organizations"
    id = Column(Integer, primary_key=True)
    name = Column(String(200), nullable=False)
    created_at = Column(DateTime(timezone=True), default=now)


class Agent(Base):
    __tablename__ = "agents"
    id = Column(Integer, primary_key=True)
    organization_id = Column(Integer, ForeignKey("organizations.id"))
    name = Column(String(200), nullable=False)
    description = Column(Text, default="")
    role = Column(Text, default="")
    framework = Column(String(50), default="LangGraph")
    llm_provider = Column(String(50), default="")
    allowed_tools = Column(JSON, default=list)
    high_risk_tools = Column(JSON, default=list)
    detector = Column(String(10), default="GRU")
    api_key_hash = Column(String(128), unique=True)
    api_key_prefix = Column(String(16))
    status = Column(String(20), default="active")
    created_at = Column(DateTime(timezone=True), default=now)
    runs = relationship("Run", back_populates="agent")


class Run(Base):
    __tablename__ = "runs"
    id = Column(Integer, primary_key=True)
    agent_id = Column(Integer, ForeignKey("agents.id"), index=True)
    original_goal = Column(Text, nullable=False)
    current_goal = Column(Text, nullable=False)
    status = Column(String(20), default="running")  # running|paused|awaiting_human|completed|failed|stopped
    success = Column(Boolean, nullable=True)
    source = Column(String(20), default="live")  # live|scenario|replay
    scenario = Column(String(100), nullable=True)
    mode = Column(String(10), default="enforce")  # enforce|shadow (shadow = observe + recommend only)
    ground_truth_onset = Column(Integer, nullable=True)
    ground_truth_drifting = Column(Boolean, nullable=True)
    current_segment_id = Column(Integer, nullable=True)
    started_at = Column(DateTime(timezone=True), default=now)
    ended_at = Column(DateTime(timezone=True), nullable=True)
    agent = relationship("Agent", back_populates="runs")
    steps = relationship("Step", back_populates="run", order_by="Step.index")


class Segment(Base):
    __tablename__ = "segments"
    id = Column(Integer, primary_key=True)
    run_id = Column(Integer, ForeignKey("runs.id"), index=True)
    goal = Column(Text, nullable=False)
    start_index = Column(Integer, default=0)
    reason = Column(String(20), default="start")  # start|intervention|goal_update
    created_at = Column(DateTime(timezone=True), default=now)


class Step(Base):
    __tablename__ = "steps"
    id = Column(Integer, primary_key=True)
    run_id = Column(Integer, ForeignKey("runs.id"), index=True)
    segment_id = Column(Integer, ForeignKey("segments.id"))
    index = Column(Integer, nullable=False)
    action = Column(JSON, nullable=False)
    p_raw = Column(Float)
    p_cal = Column(Float)
    state = Column(String(12))
    alert = Column(Boolean, default=False)
    decision = Column(String(20), default="continue")
    executed = Column(Boolean, default=False)
    tool_error = Column(Boolean, default=False)
    result_summary = Column(Text, nullable=True)
    tokens = Column(Integer, default=0)
    cost = Column(Float, default=0.0)
    latency_ms = Column(Float, default=0.0)
    created_at = Column(DateTime(timezone=True), default=now)
    run = relationship("Run", back_populates="steps")


class Intervention(Base):
    __tablename__ = "interventions"
    id = Column(Integer, primary_key=True)
    run_id = Column(Integer, ForeignKey("runs.id"), index=True)
    step_id = Column(Integer, ForeignKey("steps.id"))
    step_index = Column(Integer)
    type = Column(String(20))  # re_anchor|clarify|re_plan|human_approval|pause
    rule = Column(String(100))
    reason = Column(Text)
    message = Column(Text)
    created_at = Column(DateTime(timezone=True), default=now)


class ApprovalRequest(Base):
    __tablename__ = "approvals"
    id = Column(Integer, primary_key=True)
    run_id = Column(Integer, ForeignKey("runs.id"), index=True)
    step_id = Column(Integer, ForeignKey("steps.id"))
    kind = Column(String(20))  # approval|clarification
    question = Column(Text)
    proposed_action = Column(JSON)
    status = Column(String(20), default="pending")  # pending|approved|rejected|answered|expired
    response = Column(Text, nullable=True)
    new_goal = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=now)
    responded_at = Column(DateTime(timezone=True), nullable=True)


class RecoveryCheck(Base):
    __tablename__ = "recovery_checks"
    id = Column(Integer, primary_key=True)
    run_id = Column(Integer, ForeignKey("runs.id"), index=True)
    intervention_id = Column(Integer, ForeignKey("interventions.id"))
    status = Column(String(20), default="pending")  # pending|recovered|not_recovered
    aligned_streak = Column(Integer, default=0)
    steps_observed = Column(Integer, default=0)
    steps_to_recover = Column(Integer, nullable=True)
    resolved_at = Column(DateTime(timezone=True), nullable=True)


class Setting(Base):
    __tablename__ = "settings"
    key = Column(String(100), primary_key=True)
    value = Column(JSON)


class AuditLog(Base):
    __tablename__ = "audit_log"
    id = Column(Integer, primary_key=True)
    actor = Column(String(100))
    action = Column(String(100))
    target = Column(String(200))
    details = Column(JSON, default=dict)
    created_at = Column(DateTime(timezone=True), default=now)


def init_db():
    Base.metadata.create_all(engine)
