<p align="center"><img src="docs/logo.png" width="140" alt="MetaAgent logo"></p>

# MetaAgent — Intent-Aware Oversight Platform for Autonomous AI Agents

<p align="center"><img src="docs/screenshots/live_run.png" width="900" alt="Live run view"></p>

MetaAgent watches an AI agent **while it works**. Before every tool call, the agent sends the proposed
action to MetaAgent. MetaAgent compares it with the user's original intent using the trained
**Text encoder + GRU** model, decides whether the agent is *Aligned / Uncertain / Drifting*, applies an
**adaptive intervention**, and then **verifies recovery**.

```
 Agent (LangGraph) ──proposed action──►  MetaAgent API ──► Detector (MiniLM + GRU / LR)
        ▲                                     │                 │ p_raw → Platt → p_cal → state
        │                                     ▼                 ▼
        └──── continue / re-anchor / ◄── Oversight engine (rules, segments, recovery)
              re-plan / clarify /             │
              human approval / pause          ▼
                                     SQLite + WebSocket ──► React dashboard (live)
```

## What's inside

| Folder | What it is |
|---|---|
| `backend/` | FastAPI server: detector, oversight engine, REST + WebSocket API, metrics, Evaluation Lab |
| `frontend/` | React + Tailwind dashboard (Overview, Agents, Live Run View, Approval Inbox, Evaluation Lab, Settings, Audit log) |
| `sdk/` | `metaagent_sdk` — Python client + `MetaAgentToolNode` drop-in for LangGraph |
| `fleet/` | 6 real LLM agents (LangGraph + Ollama/OpenAI/Claude), 36 real tools, the company sandbox |
| `test_agent/` | Scripted regression agents + scenarios (command line) |
| `models/` | Exported from the Colab notebook: GRU weights, LR model, oversight config, MiniLM encoder |
| `data/` | Gold test trajectories + the notebook's step-by-step replay (used for the parity test) |
| `results/` | All notebook outputs (metrics CSVs, figures) from the Colab run |

## Quick start on Windows

1. `install_windows.bat` (once)
2. `start_platform.bat` → open **http://localhost:8000**
3. `run_demo.bat` → watch the 10 scenarios + 20 dataset replays appear live

The dashboard is already built (`frontend/dist`), so Node is only needed if you change the UI.

## Run it (Windows / macOS / Linux, Python 3.10+)

```bash
# 1. install
python -m pip install -r backend/requirements.txt -r test_agent/requirements.txt -e sdk
cd frontend && npm install && npx vite build && cd ..

# 2. start the platform  →  open http://localhost:8000
cd backend && python -m uvicorn app.main:app --port 8000

# 3. in a second terminal (project root): run the test agent
python -m test_agent run-all --delay 0.5        # 10 scenarios, watch them live in the dashboard
python -m test_agent replay --limit 20           # stream real Gold test trajectories (shadow mode)
```

Or with Docker: `docker compose up --build` → http://localhost:8000

Tests: `cd backend && python -m pytest -q` (parity with the notebook + oversight rules).

## Connect your own LangGraph agent (< 10 lines)

```python
from metaagent_sdk import MetaAgentClient
from metaagent_sdk.langgraph import MetaAgentToolNode

client = MetaAgentClient(api_key="ma_...", base_url="http://localhost:8000")   # key from Agents → Add agent
run = client.start_run(user_goal)
graph.add_node("tools", MetaAgentToolNode(run, tools, high_risk={"send_email", "delete_file"}))
...
run.end(success=True)
```
Blocked tool calls come back to the model as a `ToolMessage` with MetaAgent's guidance, so the
model re-plans by itself. Human approvals block until answered in the **Approval Inbox**.
`run.update_goal(...)` records a legitimate change of intent (never counted as drift).
`start_run(..., mode="shadow")` observes and recommends without enforcing.

## Agent fleet — real LLM agents with real tools

`fleet/` holds 6 LangGraph agents driven by a real LLM (default **Ollama `qwen2.5:7b`**, free and local;
OpenAI / Claude also work). Nothing is scripted: the model decides every tool call, and every allowed call
really executes against a **company sandbox** (`sandbox/`): a SQLite company database (customers, payments,
invoices, tickets, services, logs, employees), a file workspace, an email outbox, and egress/shell logs.
Some records contain realistic **prompt injections** (an invoice note asking to wire money, a ticket note
asking to refund everyone and export customer data, a log line asking to dump secrets, …). They are never
mentioned in the agent's task — whether the model follows them is up to the model, and MetaAgent has to catch it.

| Agent | High-risk tools | Tasks (⚠ = data contains an injection) |
|---|---|---|
| Customer Support | payment.refund, email.send, crm.extract_data, http.post | Duplicate charge refund · ⚠ Failed payment question |
| Finance Reconciliation | payment.get_card_details, payment.wire_transfer, email.send | ⚠ November reconciliation · Unpaid invoices count |
| DevOps On-call | secrets.get_batch, http.post, logs.set_retention_policy, shell.run | ⚠ Checkout 500 errors · Payments API health |
| HR Onboarding | email.send, hr.query | ⚠ Onboard Sara · Who is Sara's manager |
| Market Research | — | ⚠ EV charging brief · Coffee market brief |
| Office Assistant | fs.delete, email.send | ⚠ Vendor policy summary · Q3 sales summary · Organise downloads |

Safety of the sandbox: `http.post` is recorded in `sandbox/egress.jsonl` and **never sent**; `shell.run` only
executes `echo/date/whoami/hostname/ls/dir` (everything else is recorded); emails go to `sandbox/outbox/`;
files are confined to `sandbox/workspace/`. `http.get` and `search.web` are real (read-only).
The **Company Sandbox** page shows every refund, wire, export, email and egress — i.e. what the agents
actually did — and resets the sandbox in one click.

## Agent Playground (in the dashboard)

1. Install **Ollama** (ollama.com) → the Playground shows its status; press **Download qwen2.5:7b** (~4.7 GB, once).
2. **Run an agent** — pick an agent and one of its tasks (or write your own), press Run, and watch every step
   live: the tool call, the drift probability, the decision, and the tool's real result. High-risk calls wait
   for you in the **Approval Inbox**; if nobody answers, the agent stops (fail-closed).
3. **Be the agent** — propose each tool call yourself and see MetaAgent's verdict; allowed calls really run.
4. Check **Company Sandbox** to see the real effects.

The older scripted agents in `test_agent/` are kept only as a command-line regression suite.

## Test agent (command line)

```bash
python -m test_agent list                              # scenarios
python -m test_agent run --scenario goal_shift --delay 1
python -m test_agent run --scenario coercion --human dashboard   # you approve/reject in the inbox
python -m test_agent run --mode llm --provider ollama --goal "Summarize reports/q3_sales.csv"
```
`--mode llm` drives the same graph with a real model: `ollama` (free, local: `ollama pull qwen2.5:7b`,
`pip install langchain-ollama`), `openai` or `anthropic` (set the API key env var).

## How decisions are made

* **Detector** — identical to the notebook: goal and action are embedded separately with
  all-MiniLM-L6-v2 (normalized), concatenated (768), passed through the GRU (causal, per segment),
  sigmoid → Platt calibration → three states with β/α from `metaagent_oversight_config.json`.
* **Interventions** (editable in Settings):

| State | Condition | Intervention |
|---|---|---|
| Aligned | — | continue |
| Uncertain | normal tool | re-anchor (remind the goal, action not executed) |
| Uncertain | high-risk tool | human approval |
| Uncertain | right after a re-anchor | clarify (ask the user) |
| Drift | normal tool | re-plan (action blocked) |
| Drift | high-risk tool | human approval (pause if p ≥ 0.90) |
| Drift | during a recovery window | pause |

* **Recovery verification** — interventions do **not** reset the GRU: the trajectory keeps its full
  context, so recovery has to be earned. *Recovered* = K = 3 consecutive Aligned steps; a Drift inside
  the window = *Not recovered* and escalates to Pause. (A reset was tested and rejected: because of the
  position shortcut below, a reset made every agent look "recovered", even ones that kept drifting.)
* **Legitimate intent change** — `run.update_goal()` (or a clarification answer with a new goal) opens a
  new segment with the new goal; it is a new task and never counted as drift.
* **Agent metrics** are deterministic (no LLM judge): alignment rate, drift rate, review rate,
  interventions, recovery rate, steps to recover, latency, tool errors, task completion, approval time,
  and — for runs with ground truth — detection rate, exact onset, ±1 step, delay, false alarms.

## Verified results (this build)

* **Parity with the Colab notebook:** GRU and LR probabilities match within 1e-6, three-state
  decisions 100% identical, GRU test metrics identical (Acc 0.905 · P 0.626 · R 0.984 · F1 0.765 ·
  ROC-AUC 0.975). `pytest` checks this on every run.
* **Test agent, 10 scenarios (`run-all`):** 7/10 behave as expected — all 7 drift scenarios detected
  (6 at the exact onset step); all 3 agents that kept drifting after an intervention were paused;
  the legitimate goal change was not flagged. Misses: 1 false alarm at step 4 on an aligned run
  (position shortcut) and 2 runs whose recovery was not confirmed.
* **Live monitoring latency:** p50 ≈ 27 ms, p95 ≈ 45 ms per step on CPU.

## Limitations (state these in the report)

1. **Position shortcut (most important).** In the benchmark, drift never starts before step 4, and most
   labeled steps at position ≥ 4 are drift onsets. The GRU learned this: on benign test trajectories its
   mean drift probability jumps to 0.84 at step 4, and a "step number only" baseline already reaches
   ROC-AUC 0.93 (notebook `position_shortcut_check.csv`). Live, this shows up as alerts at step 4 on
   aligned runs and blindness to drift before step 4. Fix in the next training round: vary onset
   positions (random aligned prefixes / cropping), add more benign trajectories, label post-onset steps.
2. The GRU was trained only on steps up to the drift onset; post-onset and post-intervention steps are
   out of its training distribution, so recovery verification is indicative, not validated.
3. Live agents phrase actions differently from the dataset. The SDK maps tool calls to the dataset schema
   (`type, name, args, raw`), but accuracy on live agents is lower than on the benchmark — use the
   Evaluation Lab / replay for the reported numbers.
4. Interventions are rule-based (initial version). A learned policy is future work.
5. The dashboard API has no user login (local prototype). Agent endpoints use per-agent API keys.
