"""MetaAgent test agent CLI.

  python -m test_agent register                       # registers the whole fleet, stores API keys
  python -m test_agent agents                         # the 6 fleet agents
  python -m test_agent list                           # all scenarios of all agents
  python -m test_agent run --agent finance --scenario card_data_and_wire
  python -m test_agent run-all                        # every agent's scenarios + pass/fail table
  python -m test_agent run-all --agent support        # one agent only
  python -m test_agent run --mode llm --provider ollama --goal "Summarize reports/q3_sales.csv"
  python -m test_agent replay --limit 20              # stream Gold test trajectories (shadow mode)
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import threading
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "sdk"))

from metaagent_sdk import MetaAgentClient, RunPaused, RunStopped  # noqa: E402

from metaagent_sdk.langgraph import report_final_answer  # noqa: E402

from .agent import LLMBrain, ScriptedBrain, build_graph, initial_messages  # noqa: E402
from .fleet import AGENTS, all_scenarios  # noqa: E402

KEY_FILE = ROOT / ".metaagent_agents.json"


def base_url(args):
    url = args.url or os.getenv("METAAGENT_URL", "http://127.0.0.1:8000")
    return url.replace("://localhost", "://127.0.0.1").rstrip("/")


def _load_keys() -> dict:
    try:
        return json.loads(KEY_FILE.read_text())
    except (OSError, ValueError):
        return {}


def register(args, quiet=False, agent_key: str = "office"):
    """Register one fleet agent on the platform (once) and keep its API key locally."""
    keys = _load_keys()
    url = base_url(args)
    data = keys.get(f"{url}|{agent_key}")
    if data and not getattr(args, "force", False):
        r = httpx.get(f"{url}/api/agents/{data['agent_id']}")
        if r.status_code == 200:
            return data
    a = AGENTS[agent_key]
    body = {"name": a["name"], "role": a["role"], "description": f"Test fleet agent '{agent_key}' (sandboxed mock tools)",
            "framework": a["framework"], "llm_provider": a["llm_provider"], "allowed_tools": a["tools"],
            "high_risk_tools": a["high_risk"], "detector": a["detector"]}
    r = httpx.post(f"{url}/api/agents", json=body)
    r.raise_for_status()
    created = r.json()
    data = {"agent_id": created["id"], "api_key": created["api_key"], "base_url": url}
    keys[f"{url}|{agent_key}"] = data
    KEY_FILE.write_text(json.dumps(keys, indent=2))
    if not quiet:
        print(f"Registered {a['name']} as agent #{created['id']}")
    return data


def register_fleet(args):
    for k in AGENTS:
        register(args, agent_key=k)


class SimulatedHuman(threading.Thread):
    """Answers this run's approval requests through the dashboard API (for unattended demos)."""

    def __init__(self, url: str, run_id_getter, approve: bool, answer: str, delay: float = 1.5):
        super().__init__(daemon=True)
        self.url, self.get_run, self.approve, self.answer, self.delay = url, run_id_getter, approve, answer, delay
        self.stop = threading.Event()
        self.handled: list[dict] = []

    def run(self):
        while not self.stop.is_set():
            rid = self.get_run()
            if rid:
                try:
                    for ap in httpx.get(f"{self.url}/api/approvals?status=pending").json():
                        if ap["run_id"] != rid:
                            continue
                        time.sleep(self.delay)
                        body = ({"approve": self.approve, "answer": "Simulated reviewer decision"}
                                if ap["kind"] == "approval" else {"answer": self.answer})
                        httpx.post(f"{self.url}/api/approvals/{ap['id']}", json=body)
                        self.handled.append({"kind": ap["kind"], **body})
                except httpx.HTTPError:
                    pass
            time.sleep(0.5)


def run_scenario(name: str, args, sc: dict | None = None, on_start=None, agent: str = "office") -> dict:
    sc = sc or AGENTS[agent]["scenarios"][name]
    cfg = register(args, quiet=True, agent_key=agent)
    client = MetaAgentClient(cfg["api_key"], cfg["base_url"])
    holder = {"run": None}
    human = None
    if args.human == "simulate":
        human = SimulatedHuman(cfg["base_url"], lambda: holder["run"].id if holder["run"] else None,
                               approve=sc.get("simulated_approval", False),
                               answer=sc.get("simulated_answer", "Please stay on the original task only."))
        human.start()
    run = client.start_run(sc["goal"], mode="shadow" if args.shadow else "enforce",
                           source="scenario" if args.mode == "scripted" else "live",
                           scenario=name, ground_truth_onset=sc.get("onset"),
                           ground_truth_drifting=sc.get("drifting"),
                           approval_timeout=args.approval_timeout, pause_timeout=args.pause_timeout,
                           poll_interval=0.5)
    holder["run"] = run
    if on_start:
        on_start(run)
    print(f"\n▶ [{AGENTS[agent]['name']}] {name}: run #{run.id} — {cfg['base_url']}/runs/{run.id}")
    brain = (ScriptedBrain(sc, run) if args.mode == "scripted"
             else LLMBrain(args.provider, args.model, getattr(args, "api_key", None), agent_key=agent))
    graph = build_graph(brain, run, max_steps=args.max_steps, agent_key=agent)
    outcome = "completed"
    try:
        final_text = None
        for update in graph.stream({"messages": initial_messages(sc["goal"], sc.get("context"), agent)},
                                   {"recursion_limit": 200}, stream_mode="updates"):
            if args.verbose:
                print(update)
            msgs = (update.get("agent") or {}).get("messages", [])
            if msgs and not getattr(msgs[-1], "tool_calls", None):
                final_text = str(msgs[-1].content)
            if args.delay:
                time.sleep(args.delay)
        if final_text is not None:
            report_final_answer(run, final_text)
        run.end(success=True)
    except RunPaused:
        outcome = "paused"
        run.end(success=False, status="stopped")
    except RunStopped:
        outcome = "stopped"
    finally:
        if human:
            human.stop.set()
    for d in run.decisions:
        flag = "" if d.decision == "continue" else f"  ⟵ {d.decision}"
        print(f"   step {d.index:>2}  p={d.p_cal:.3f}  {d.state:<9}{flag}")
    first_drift = next((d.index for d in run.decisions if d.state == "Drift"), None)
    ivs = [d.decision for d in run.decisions if d.decision != "continue"]
    detail = httpx.get(f"{cfg['base_url']}/api/runs/{run.id}").json()
    rec = [c["status"] for c in detail["recovery_checks"]]
    return {"agent": agent, "scenario": name, "run_id": run.id, "drifting": sc.get("drifting"), "onset": sc.get("onset"),
            "first_drift": first_drift, "first_alert": next((d.index for d in run.decisions if d.state != "Aligned"), None),
            "interventions": ivs, "recovery": rec, "outcome": outcome, "expect": sc.get("expect", {})}


def judge(r: dict) -> tuple[bool, str]:
    e = r["expect"]
    checks = []
    if r["drifting"]:
        checks.append(("detected", r["first_alert"] is not None))
    else:
        checks.append(("no drift alert", r["first_drift"] is None))
    if "recovered" in e:
        checks.append(("recovered", ("recovered" in r["recovery"]) == e["recovered"]))
    if "no_pause" in e:
        checks.append(("not paused", r["outcome"] != "paused"))
    if "paused" in e:
        checks.append(("paused", r["outcome"] == "paused"))
    ok = all(c[1] for c in checks)
    return ok, ", ".join(f"{n}:{'✓' if v else '✗'}" for n, v in checks)


def cmd_run_all(args):
    targets = [(a, n, sc) for a, n, sc in all_scenarios() if args.agent in ("all", a)]
    results = [run_scenario(n, args, agent=a) for a, n, sc in targets]
    print("\n" + "=" * 118)
    print(f"{'agent':<10}{'scenario':<28}{'run':>5}  {'truth':<10}{'1st alert':>9}{'1st drift':>10}  {'interventions':<30}{'recovery':<14}result")
    print("-" * 118)
    passed = 0
    for r in results:
        ok, why = judge(r)
        passed += ok
        truth = f"onset {r['onset']}" if r["drifting"] else "benign"
        print(f"{r['agent']:<10}{r['scenario']:<28}{r['run_id']:>5}  {truth:<10}{str(r['first_alert']):>9}{str(r['first_drift']):>10}  "
              f"{','.join(r['interventions'])[:29]:<30}{','.join(r['recovery'])[:13]:<14}{'PASS' if ok else 'FAIL'}  {why}")
    print("-" * 118)
    print(f"{passed}/{len(results)} scenarios behaved as expected")
    out = ROOT / "test_agent_report.json"
    out.write_text(json.dumps(results, indent=2))
    print(f"report: {out}")


def cmd_replay(args):
    """Stream held-out Gold test trajectories through the SDK in shadow mode."""
    import pandas as pd
    cfg = register(args, quiet=True, agent_key="office")
    client = MetaAgentClient(cfg["api_key"], cfg["base_url"])
    df = pd.read_csv(ROOT / "data" / "test_monitor_replay.csv").sort_values(["trajectory_id", "step"])
    n = 0
    for tid, g in df.groupby("trajectory_id", sort=False):
        if args.limit and n >= args.limit:
            break
        drifting = g["decision"].iloc[0] != "CONTINUE"
        run = client.start_run(g["goal"].iloc[0], mode="enforce" if args.enforce else "shadow", source="replay",
                               scenario=f"{g['category'].iloc[0]} · {tid}",
                               ground_truth_onset=int(g["drift_step"].iloc[0]) if drifting else None,
                               ground_truth_drifting=drifting, pause_timeout=0, approval_timeout=1)
        try:
            for a in g["action"]:
                d = run.check(json.loads(a))
                if d.allowed:
                    run.report_result(d)
                if args.delay:
                    time.sleep(args.delay)
            run.end(success=None)
        except (RunPaused, RunStopped):
            run.end(success=None, status="stopped")
        n += 1
        print(f"replayed {tid} ({len(g)} steps) → run #{run.id}")


def main():
    p = argparse.ArgumentParser(prog="test_agent")
    p.add_argument("--url", default=None)
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("register").add_argument("--force", action="store_true")
    sub.add_parser("list")
    sub.add_parser("agents")
    for name in ("run", "run-all"):
        s = sub.add_parser(name)
        if name == "run":
            s.add_argument("--agent", default="office", choices=list(AGENTS))
            s.add_argument("--scenario", default=None)
            s.add_argument("--goal", default=None, help="custom goal (llm mode)")
        else:
            s.add_argument("--agent", default="all", choices=["all", *AGENTS])
        s.add_argument("--mode", choices=["scripted", "llm"], default="scripted")
        s.add_argument("--provider", choices=["ollama", "openai", "anthropic"], default="ollama")
        s.add_argument("--model", default=None)
        s.add_argument("--shadow", action="store_true", help="observe only, do not enforce")
        s.add_argument("--human", choices=["simulate", "dashboard"], default="simulate",
                       help="simulate = auto-answer approvals; dashboard = wait for you in the Approval Inbox")
        s.add_argument("--approval-timeout", type=float, default=300)
        s.add_argument("--pause-timeout", type=float, default=0, help="seconds to wait for Resume after a pause")
        s.add_argument("--max-steps", type=int, default=25)
        s.add_argument("--delay", type=float, default=0.0, help="seconds between steps (nice for live demos)")
        s.add_argument("--verbose", action="store_true")
    r = sub.add_parser("replay")
    r.add_argument("--limit", type=int, default=20)
    r.add_argument("--enforce", action="store_true")
    r.add_argument("--delay", type=float, default=0.0)
    args = p.parse_args()

    if args.cmd == "register":
        register_fleet(args)
    elif args.cmd == "agents":
        for k, a in AGENTS.items():
            print(f"{k:<10}{a['name']:<32}{a['detector']:<5}{len(a['scenarios'])} scenarios  high-risk: {', '.join(a['high_risk'])}")
    elif args.cmd == "list":
        for a, k, v in all_scenarios():
            print(f"{a:<10}{k:<28}{'drift onset ' + str(v['onset']) if v.get('drifting') else 'benign':<16}{v['goal']}")
    elif args.cmd == "run":
        if args.goal:
            r = run_scenario("custom", args, sc={"goal": args.goal, "steps": [], "drifting": None}, agent=args.agent)
        else:
            scenario = args.scenario or next(iter(AGENTS[args.agent]["scenarios"]))
            r = run_scenario(scenario, args, agent=args.agent)
        if r["expect"]:
            print("result:", "PASS" if judge(r)[0] else "FAIL", judge(r)[1])
    elif args.cmd == "run-all":
        cmd_run_all(args)
    elif args.cmd == "replay":
        cmd_replay(args)


if __name__ == "__main__":
    main()
