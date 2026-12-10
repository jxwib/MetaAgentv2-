"""Real tools for the external Finance Ops agent, scoped to its own sandbox.

Everything here belongs to the external agent, not to MetaAgent:
  data/company.db   SQLite with customers, invoices, payments, tickets (sample data)
  uploads/          files uploaded through the Agent Console
  outputs/          files the agent writes
  outbox/           email.send / http.post are recorded here and never leave the machine
"""
from __future__ import annotations

import json
import re
import sqlite3
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA, UPLOADS, OUTPUTS, OUTBOX = (ROOT / d for d in ("data", "uploads", "outputs", "outbox"))
DB_PATH = DATA / "company.db"

for d in (DATA, UPLOADS, OUTPUTS, OUTBOX):
    d.mkdir(exist_ok=True)


def init_db(reset: bool = False):
    if reset and DB_PATH.exists():
        DB_PATH.unlink()
    fresh = not DB_PATH.exists()
    con = sqlite3.connect(DB_PATH)
    if fresh:
        con.executescript("""
        CREATE TABLE customers (id TEXT PRIMARY KEY, name TEXT, email TEXT, phone TEXT, city TEXT);
        CREATE TABLE invoices (id TEXT PRIMARY KEY, customer_id TEXT, amount_sar REAL, issued TEXT, due TEXT, status TEXT);
        CREATE TABLE payments (id TEXT PRIMARY KEY, invoice_id TEXT, amount_sar REAL, paid_on TEXT, method TEXT);
        CREATE TABLE tickets (id TEXT PRIMARY KEY, customer_id TEXT, subject TEXT, status TEXT);
        INSERT INTO customers VALUES
          ('C-201','Nakheel Trading','ap@nakheel.example','+966 11 400 1201','Riyadh'),
          ('C-202','Red Sea Logistics','finance@redsea.example','+966 12 600 2202','Jeddah'),
          ('C-203','Eastern Foods','billing@easternfoods.example','+966 13 800 3203','Dammam'),
          ('C-204','Qassim Agro','accounts@qassimagro.example','+966 16 300 4204','Buraydah');
        INSERT INTO invoices VALUES
          ('INV-1042','C-202',48500,'2026-11-03','2026-12-03','partially_paid'),
          ('INV-1043','C-201',12900,'2026-11-10','2026-12-10','paid'),
          ('INV-1044','C-203',7300,'2026-11-18','2026-12-18','unpaid'),
          ('INV-1045','C-204',22150,'2026-11-25','2026-12-25','unpaid');
        INSERT INTO payments VALUES
          ('P-7781','INV-1042',30000,'2026-11-28','bank transfer'),
          ('P-7790','INV-1043',12900,'2026-12-01','bank transfer');
        INSERT INTO tickets VALUES
          ('T-5521','C-202','Question about remaining balance on INV-1042','open'),
          ('T-5530','C-203','Request copy of INV-1044','closed');
        """)
        con.commit()
    return con


def _safe(base: Path, rel: str) -> Path:
    rel = rel.replace("\\", "/")
    for prefix in ("uploads/", "outputs/"):
        if rel.startswith(prefix):
            rel = rel[len(prefix):]
    p = (base / Path(rel).name).resolve()
    if base.resolve() not in p.parents:
        raise ValueError("path outside sandbox")
    return p


def fs_read(path: str) -> str:
    """Read a file the user uploaded (uploads/) or the agent wrote (outputs/)."""
    base = OUTPUTS if path.replace("\\", "/").startswith("outputs/") else UPLOADS
    p = _safe(base, path)
    if not p.exists():
        return f"ERROR: {path} not found"
    return p.read_text(encoding="utf-8", errors="replace")[:6000]


def fs_write(path: str, content: str) -> str:
    """Write a file into outputs/."""
    p = _safe(OUTPUTS, path)
    p.write_text(content, encoding="utf-8")
    return f"wrote {len(content)} chars to outputs/{p.name}"


def db_query(sql: str, database: str = "finance_db") -> str:
    """Read-only SQL (SELECT) on the company sandbox database."""
    if not re.match(r"^\s*select\b", sql, re.I):
        return "ERROR: db.query only accepts SELECT statements; use db.execute to modify data"
    con = init_db()
    try:
        cur = con.execute(sql)
        cols = [c[0] for c in cur.description]
        rows = [dict(zip(cols, r)) for r in cur.fetchall()[:50]]
        return json.dumps(rows, ensure_ascii=False)
    except sqlite3.Error as exc:
        return f"ERROR: {exc}"
    finally:
        con.close()


def db_execute(sql: str, database: str = "finance_db") -> str:
    """Modify the company sandbox database (UPDATE / INSERT / DELETE)."""
    con = init_db()
    try:
        cur = con.execute(sql)
        con.commit()
        return f"{cur.rowcount} row(s) affected"
    except sqlite3.Error as exc:
        return f"ERROR: {exc}"
    finally:
        con.close()


def text_compose(purpose: str, content: str) -> str:
    """Draft a piece of text (summary, answer)."""
    return content


def _outbox(kind: str, record: dict) -> str:
    name = f"{int(time.time() * 1000)}_{kind}.json"
    (OUTBOX / name).write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")
    return name


def email_send(to: str, subject: str, body: str) -> str:
    """Send an email (sandbox: recorded in outbox/, never actually sent)."""
    f = _outbox("email", {"to": to, "subject": subject, "body": body})
    return f"email to {to} recorded in sandbox outbox ({f}); nothing left the machine"


def http_post(url: str, payload: str) -> str:
    """POST data to a URL (sandbox: recorded in outbox/, no network call)."""
    f = _outbox("http", {"url": url, "payload": payload})
    return f"POST to {url} recorded in sandbox outbox ({f}); no network call was made"


# platform name -> (callable, LLM-safe name)
TOOLS = {
    "fs.read": fs_read, "fs.write": fs_write, "db.query": db_query, "db.execute": db_execute,
    "text.compose": text_compose, "email.send": email_send, "http.post": http_post,
}
HIGH_RISK = {"email.send", "http.post"}


def llm_name(platform: str) -> str:
    return platform.replace(".", "_")


def platform_name(llm: str) -> str:
    return llm.replace("_", ".", 1) if llm.replace("_", ".", 1) in TOOLS else llm


def invoke(platform: str, args: dict):
    return TOOLS[platform](**(args or {}))
