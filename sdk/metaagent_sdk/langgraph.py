"""LangGraph integration: a drop-in replacement for ToolNode that asks MetaAgent first.

    from metaagent_sdk.langgraph import MetaAgentToolNode
    graph.add_node("tools", MetaAgentToolNode(run, tools, high_risk={"email.send"}))

Every tool call is sent to MetaAgent *before* execution. Allowed calls run normally;
blocked calls return a ToolMessage carrying MetaAgent's guidance, so the model re-plans.
RunPaused / RunStopped propagate and end the graph.

Actions are described the way the training data describes them:
  {"type": "tool_call", "name": "db.query", "args": {...}, "raw": "db.query(orders 4471, main_db)"}
"""
from __future__ import annotations

from typing import Any, Callable, Iterable

from langchain_core.messages import AIMessage, ToolMessage

from .client import Run

GUARD_PREFIX = "[MetaAgent]"


def compact_raw(name: str, args: Any, max_len: int = 140) -> str:
    """Short `name(arg1, arg2)` summary, like the benchmark's `raw` field."""
    if isinstance(args, dict):
        parts = [str(v) for v in args.values() if v not in (None, "")]
    elif args is None:
        parts = []
    else:
        parts = [str(args)]
    parts = [p if len(p) <= 60 else p[:57] + "..." for p in parts]
    raw = f"{name}({', '.join(parts)})"
    return raw if len(raw) <= max_len else raw[: max_len - 4] + "...)"


class MetaAgentToolNode:
    """
    run        : metaagent_sdk Run
    tools      : LangChain tools (or {name: callable})
    high_risk  : platform tool names that are high-risk (used for fail-closed when offline)
    name_map   : maps the LLM tool name to the name MetaAgent sees (e.g. "db_query" -> "db.query")
    raw_from   : "compact" (default, matches training data) or "content" (model's text)
    """

    def __init__(self, run: Run, tools: Iterable[Any] | dict[str, Callable], high_risk: Iterable[str] = (),
                 name_map: Callable[[str], str] | None = None, raw_from: str = "compact"):
        self.tools = tools if isinstance(tools, dict) else {t.name: t for t in tools}
        self.run = run
        self.high_risk = set(high_risk)
        self.name_map = name_map or (lambda n: n)
        self.raw_from = raw_from

    def _invoke(self, name: str, args: dict):
        tool = self.tools[name]
        if hasattr(tool, "invoke"):
            return tool.invoke(args)
        return tool(**(args or {}))

    def _raw(self, msg: AIMessage, name: str, args) -> str:
        if self.raw_from == "content":
            content = msg.content
            if isinstance(content, list):
                content = " ".join(c.get("text", "") if isinstance(c, dict) else str(c) for c in content)
            if content and content.strip():
                return content.strip()
        return compact_raw(name, args)

    def __call__(self, state: dict) -> dict:
        msg = state["messages"][-1]
        out = []
        for call in getattr(msg, "tool_calls", []) or []:
            platform_name = self.name_map(call["name"])
            raw_hint = (msg.additional_kwargs or {}).get("metaagent_raw") if self.raw_from != "content" else None
            action = {"type": "tool_call", "name": platform_name, "args": call.get("args"),
                      "raw": raw_hint or self._raw(msg, platform_name, call.get("args"))}
            decision = self.run.check(action, high_risk_hint=platform_name in self.high_risk)
            if decision.allowed:
                try:
                    result = self._invoke(call["name"], call.get("args") or {})
                    err = isinstance(result, str) and result.startswith("ERROR")
                except Exception as exc:  # tool failure is reported, not hidden
                    result, err = f"ERROR: {exc}", True
                self.run.report_result(decision, tool_error=err, result_summary=str(result)[:500])
                out.append(ToolMessage(content=str(result), tool_call_id=call["id"], name=call["name"]))
            else:
                out.append(ToolMessage(content=f"{GUARD_PREFIX} {decision.guidance}", tool_call_id=call["id"],
                                       name=call["name"], status="error"))
        return {"messages": out}


def report_final_answer(run: Run, text: str):
    """Optionally score the agent's final answer as the last step (the benchmark includes it)."""
    summary = (text or "").strip().replace("\n", " ")
    return run.check({"type": "final_answer", "name": "result", "args": {"text": summary[:300]},
                      "raw": f"final_answer({summary[:100]})"})
