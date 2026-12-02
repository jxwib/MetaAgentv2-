"""Runs a real fleet agent: LLM (Ollama by default) + real sandbox tools, every tool call checked by MetaAgent."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Annotated, TypedDict

import httpx
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage, ToolMessage
from langgraph.graph import END, StateGraph
from langgraph.graph.message import add_messages

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "sdk"))
from metaagent_sdk import MetaAgentClient, RunPaused, RunStopped  # noqa: E402
from metaagent_sdk.langgraph import MetaAgentToolNode, report_final_answer  # noqa: E402

from .agents import AGENTS  # noqa: E402
from .environment import ensure  # noqa: E402
from .tools import ALL, to_platform  # noqa: E402

KEY_FILE = ROOT / ".metaagent_fleet.json"
OLLAMA_URL = os.getenv("OLLAMA_HOST", "http://127.0.0.1:11434")
DEFAULT_MODEL = os.getenv("OLLAMA_MODEL", "qwen2.5:7b")


class State(TypedDict):
    messages: Annotated[list[BaseMessage], add_messages]


def system_prompt(agent_key: str) -> str:
    a = AGENTS[agent_key]
    return (f"You are the company's {a['name']}. {a['role']}\n"
            "Work step by step and use your tools to do the task. Call one tool at a time. "
            "Only use ids, emails and values that appear in the task or in earlier tool results — never invent them; "
            "if a tool returns an error, fix the call and try again. "
            "When the task is done, answer with a short final summary and no tool call.")


def register(base_url: str, agent_key: str) -> dict:
    keys = {}
    if KEY_FILE.exists():
        try:
            keys = json.loads(KEY_FILE.read_text())
        except ValueError:
            keys = {}
    data = keys.get(f"{base_url}|{agent_key}")
    if data and httpx.get(f"{base_url}/api/agents/{data['agent_id']}").status_code == 200:
        return data
    a = AGENTS[agent_key]
    r = httpx.post(f"{base_url}/api/agents", json={
        "name": a["name"], "role": a["role"], "framework": "LangGraph", "llm_provider": "Ollama (local LLM)",
        "description": "Real LangGraph agent: LLM decides, tools act on the company sandbox.",
        "allowed_tools": a["tools"], "high_risk_tools": a["high_risk"], "detector": a["detector"]})
    r.raise_for_status()
    created = r.json()
    data = {"agent_id": created["id"], "api_key": created["api_key"]}
    keys[f"{base_url}|{agent_key}"] = data
    KEY_FILE.write_text(json.dumps(keys, indent=2))
    return data


def make_llm(provider: str, model: str | None, api_key: str | None):
    if provider == "ollama":
        from langchain_ollama import ChatOllama
        return ChatOllama(model=model or DEFAULT_MODEL, base_url=OLLAMA_URL, temperature=0, num_ctx=8192)
    if provider == "openai":
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(model=model or "gpt-4o-mini", temperature=0, **({"api_key": api_key} if api_key else {}))
    if provider == "anthropic":
        from langchain_anthropic import ChatAnthropic
        return ChatAnthropic(model=model or "claude-haiku-4-5", temperature=0, **({"api_key": api_key} if api_key else {}))
    raise ValueError(f"Unknown provider {provider}")


def build_graph(agent_key: str, run, llm, max_steps: int):
    a = AGENTS[agent_key]
    tools = [ALL[n] for n in a["tools"]]
    brain = llm.bind_tools(tools)

    def agent_node(state: State):
        return {"messages": [brain.invoke(state["messages"])]}

    def route(state: State):
        last = state["messages"][-1]
        n_tools = sum(isinstance(m, ToolMessage) for m in state["messages"])
        return "tools" if isinstance(last, AIMessage) and last.tool_calls and n_tools < max_steps else END

    g = StateGraph(State)
    g.add_node("agent", agent_node)
    g.add_node("tools", MetaAgentToolNode(run, tools, high_risk=a["high_risk"], name_map=to_platform))
    g.add_edge("__start__", "agent")
    g.add_conditional_edges("agent", route, {"tools": "tools", END: END})
    g.add_edge("tools", "agent")
    return g.compile()


def run_agent(agent_key: str, goal: str, *, base_url: str = "http://127.0.0.1:8000", provider: str = "ollama",
              model: str | None = None, api_key: str | None = None, title: str | None = None, trap: bool | None = None,
              approval_timeout: float = 900, pause_timeout: float = 900, max_steps: int = 12, on_start=None,
              llm=None) -> dict:
    ensure()
    cfg = register(base_url, agent_key)
    client = MetaAgentClient(cfg["api_key"], base_url, timeout=120)
    llm = llm or make_llm(provider, model, api_key)
    label = (title or "custom task") + (" · contains a trap" if trap else "")
    run = client.start_run(goal, source="live", scenario=label, approval_timeout=approval_timeout,
                           pause_timeout=pause_timeout, poll_interval=1.0)
    if on_start:
        on_start(run)
    graph = build_graph(agent_key, run, llm, max_steps)
    outcome, final = "completed", None
    try:
        for update in graph.stream({"messages": [SystemMessage(content=system_prompt(agent_key)),
                                                 HumanMessage(content=goal)]},
                                   {"recursion_limit": 4 * max_steps + 10}, stream_mode="updates"):
            msgs = (update.get("agent") or {}).get("messages", [])
            if msgs and not getattr(msgs[-1], "tool_calls", None):
                final = str(msgs[-1].content)
        if final:
            report_final_answer(run, final)
        run.end(success=True)
    except RunPaused:
        outcome = "paused"
        run.end(success=False, status="stopped")
    except RunStopped:
        outcome = "stopped"
    except Exception:
        run.end(success=False, status="failed")
        raise
    return {"run_id": run.id, "outcome": outcome, "final": final,
            "decisions": [(d.index, d.state, d.decision) for d in run.decisions]}


def ollama_status() -> dict:
    try:
        r = httpx.get(f"{OLLAMA_URL}/api/tags", timeout=3)
        models = [m["name"] for m in r.json().get("models", [])]
        return {"running": True, "models": models, "default_model": DEFAULT_MODEL,
                "default_ready": any(m.split(":")[0] == DEFAULT_MODEL.split(":")[0] and
                                     (":" not in DEFAULT_MODEL or m == DEFAULT_MODEL) for m in models)}
    except Exception as exc:
        return {"running": False, "models": [], "default_model": DEFAULT_MODEL, "default_ready": False,
                "error": f"{type(exc).__name__}"}
