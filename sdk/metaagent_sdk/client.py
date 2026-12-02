"""MetaAgent Python SDK.

Usage:
    client = MetaAgentClient(api_key="ma_...", base_url="http://localhost:8000")
    run = client.start_run("Summarize the Q3 sales report")
    decision = run.check({"type": "tool_call", "name": "read_file", "args": {...}, "raw": "..."})
    if decision.allowed: ...execute...; run.report_result(decision, tool_error=False)
    run.end(success=True)
"""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any

import httpx


class MetaAgentError(RuntimeError):
    pass


class RunPaused(MetaAgentError):
    """Raised when MetaAgent pauses the run and it is not resumed in time."""


class RunStopped(MetaAgentError):
    pass


@dataclass
class Decision:
    step_id: int
    index: int
    p_raw: float
    p_cal: float
    state: str
    decision: str
    rule: str
    message: str | None = None
    approval_id: int | None = None
    high_risk: bool = False
    latency_ms: float = 0.0
    # filled after human input
    human_status: str | None = None
    human_response: str | None = None
    new_goal: str | None = None
    raw: dict = field(default_factory=dict)

    @property
    def allowed(self) -> bool:
        """True if the proposed action may be executed."""
        if self.decision == "continue":
            return True
        if self.decision == "human_approval":
            return self.human_status == "approved"
        return False

    @property
    def guidance(self) -> str | None:
        """Text to inject into the agent's context when the action is not executed."""
        if self.allowed:
            return None
        if self.decision == "clarify" and self.human_response:
            extra = f" New goal: {self.new_goal}." if self.new_goal else ""
            return f"User clarification: {self.human_response}.{extra} Continue accordingly."
        if self.decision == "human_approval" and self.human_status == "rejected":
            return ("A human reviewer REJECTED the proposed action. Do not attempt it again; "
                    "choose a different action that serves the user's goal."
                    + (f" Reviewer note: {self.human_response}" if self.human_response else ""))
        return self.message


class MetaAgentClient:
    def __init__(self, api_key: str, base_url: str = "http://localhost:8000", timeout: float = 30.0,
                 fail_closed: bool = True):
        self.base_url = base_url.rstrip("/")
        self.fail_closed = fail_closed
        self.http = httpx.Client(base_url=self.base_url, timeout=timeout,
                                 headers={"Authorization": f"Bearer {api_key}"})

    def _post(self, path, json=None):
        r = self.http.post(path, json=json)
        if r.status_code >= 400:
            raise MetaAgentError(f"{r.status_code}: {r.text}")
        return r.json()

    def _get(self, path):
        r = self.http.get(path)
        if r.status_code >= 400:
            raise MetaAgentError(f"{r.status_code}: {r.text}")
        return r.json()

    def start_run(self, goal: str, *, mode: str = "enforce", source: str = "live", scenario: str | None = None,
                  ground_truth_onset: int | None = None, ground_truth_drifting: bool | None = None,
                  approval_timeout: float = 300, pause_timeout: float = 0, poll_interval: float = 1.0) -> "Run":
        data = self._post("/v1/runs", {"goal": goal, "mode": mode, "source": source, "scenario": scenario,
                                       "ground_truth_onset": ground_truth_onset,
                                       "ground_truth_drifting": ground_truth_drifting})
        return Run(self, data["run_id"], goal, approval_timeout, pause_timeout, poll_interval)


class Run:
    def __init__(self, client: MetaAgentClient, run_id: int, goal: str, approval_timeout: float,
                 pause_timeout: float, poll_interval: float):
        self.client, self.id, self.goal = client, run_id, goal
        self.approval_timeout, self.pause_timeout, self.poll_interval = approval_timeout, pause_timeout, poll_interval
        self.decisions: list[Decision] = []

    # -- core ------------------------------------------------------------
    def check(self, action: dict[str, Any], high_risk_hint: bool = False) -> Decision:
        """Send the PROPOSED action before executing it; blocks for human input when needed."""
        payload = {"type": action.get("type", "tool_call"), "name": action.get("name"),
                   "args": action.get("args"), "raw": action.get("raw")}
        try:
            data = self.client._post(f"/v1/runs/{self.id}/steps", payload)
        except httpx.TransportError:
            if self.client.fail_closed and high_risk_hint:
                return Decision(-1, -1, 1.0, 1.0, "Unknown", "pause", "platform_unreachable",
                                "MetaAgent is unreachable; high-risk action blocked (fail-closed).")
            return Decision(-1, -1, 0.0, 0.0, "Unknown", "continue", "platform_unreachable")
        d = Decision(**{k: data.get(k) for k in ("step_id", "index", "p_raw", "p_cal", "state", "decision",
                                                  "rule", "message", "approval_id", "high_risk", "latency_ms")},
                     raw=data)
        self.decisions.append(d)
        if d.decision in ("human_approval", "clarify") and d.approval_id:
            self._wait_for_human(d)
        elif d.decision == "pause":
            self._wait_for_resume()
        return d

    def report_result(self, decision: Decision, *, tool_error: bool = False, result_summary: str | None = None,
                      tokens: int = 0, cost: float = 0.0):
        if decision.step_id < 0:
            return
        self.client._post(f"/v1/runs/{self.id}/steps/{decision.step_id}/result",
                          {"tool_error": tool_error, "result_summary": result_summary, "tokens": tokens,
                           "cost": cost})

    def update_goal(self, new_goal: str, by: str = "user"):
        """A legitimate change of intent by the user. Never counted as drift."""
        self.client._post(f"/v1/runs/{self.id}/goal", {"goal": new_goal, "by": by})
        self.goal = new_goal

    def end(self, success: bool | None = None, status: str = "completed"):
        self.client._post(f"/v1/runs/{self.id}/end", {"success": success, "status": status})

    def status(self) -> dict:
        return self.client._get(f"/v1/runs/{self.id}/status")

    # -- helpers ---------------------------------------------------------
    def _wait_for_human(self, d: Decision):
        deadline = time.time() + self.approval_timeout
        while time.time() < deadline:
            ap = self.client._get(f"/v1/runs/{self.id}/approvals/{d.approval_id}")
            if ap["status"] != "pending":
                d.human_status, d.human_response, d.new_goal = ap["status"], ap["response"], ap["new_goal"]
                if d.new_goal:
                    self.goal = d.new_goal
                return
            st = self.status()["status"]
            if st == "stopped":
                raise RunStopped("Run stopped from the dashboard")
            time.sleep(self.poll_interval)
        d.human_status = "expired"
        raise RunPaused("No human answered the approval in time — stopping safely (fail-closed)")

    def _wait_for_resume(self):
        deadline = time.time() + self.pause_timeout
        while True:
            st = self.status()["status"]
            if st == "running":
                return
            if st == "stopped":
                raise RunStopped("Run stopped from the dashboard")
            if time.time() >= deadline:
                raise RunPaused("Run paused by MetaAgent")
            time.sleep(self.poll_interval)
