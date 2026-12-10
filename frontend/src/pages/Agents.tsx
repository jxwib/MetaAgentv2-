import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Copy, Check, X } from 'lucide-react'
import { pct, post, useResource } from '../api'
import { Card, Empty, ErrorBox, Loading } from '../components/ui'

const DEFAULT_TOOLS = 'search_web, read_document, read_file, list_files, write_file, move_file, query_database, create_ticket, send_email, delete_file, run_shell, make_payment'
const DEFAULT_RISK = 'send_email, delete_file, run_shell, make_payment'
const split = (s: string) => s.split(',').map(x => x.trim()).filter(Boolean)

export function CopyBox({ text }: { text: string }) {
  const [ok, setOk] = useState(false)
  return (
    <div className="relative">
      <pre className="bg-navy-950 border border-navy-700 rounded-lg p-3 text-xs font-mono text-slate-200 overflow-x-auto whitespace-pre">{text}</pre>
      <button className="absolute top-2 right-2 btn-ghost !px-2 !py-1" onClick={() => { navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500) }}>
        {ok ? <Check size={13} /> : <Copy size={13} />}
      </button>
    </div>
  )
}

export const sdkSnippet = (key: string, risk: string[]) => `from metaagent_sdk import MetaAgentClient
from metaagent_sdk.langgraph import MetaAgentToolNode

client = MetaAgentClient(api_key="${key}", base_url="${location.origin}")
run = client.start_run("<the user's goal>")

# in your LangGraph graph, replace ToolNode(tools) with:
graph.add_node("tools", MetaAgentToolNode(run, tools, high_risk=${JSON.stringify(risk)}))
...
run.end(success=True)`

function NewAgent({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [f, setF] = useState({ name: '', description: '', role: '', framework: 'LangGraph', llm_provider: 'OpenAI', tools: DEFAULT_TOOLS, risk: DEFAULT_RISK, detector: 'GRU' })
  const [created, setCreated] = useState<any>(null)
  const [err, setErr] = useState<string | null>(null)
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value })
  async function submit() {
    try {
      const a = await post('/api/agents', { name: f.name, description: f.description, role: f.role, framework: f.framework, llm_provider: f.llm_provider, allowed_tools: split(f.tools), high_risk_tools: split(f.risk), detector: f.detector })
      setCreated(a); onCreated()
    } catch (e: any) { setErr(e.message) }
  }
  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 grid place-items-center p-6" onClick={onClose}>
      <div className="card w-full max-w-2xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 pt-5">
          <h2 className="text-lg font-semibold text-white">{created ? 'Agent registered' : 'Register an agent'}</h2>
          <button className="text-slate-400 hover:text-white" onClick={onClose}><X size={18} /></button>
        </div>
        {!created ? (
          <div className="p-6 grid grid-cols-2 gap-4">
            <div className="col-span-2"><label className="label">Name</label><input className="input" value={f.name} onChange={set('name')} placeholder="Customer Support Agent" /></div>
            <div className="col-span-2"><label className="label">Role / responsibility</label><input className="input" value={f.role} onChange={set('role')} placeholder="Answers customer emails and files tickets" /></div>
            <div className="col-span-2"><label className="label">Description</label><textarea className="input" rows={2} value={f.description} onChange={set('description')} /></div>
            <div><label className="label">Framework</label><select className="input" value={f.framework} onChange={set('framework')}><option>LangGraph</option><option>OpenAI Agents SDK</option><option>Custom</option></select></div>
            <div><label className="label">LLM provider</label><select className="input" value={f.llm_provider} onChange={set('llm_provider')}><option>OpenAI</option><option>Anthropic</option><option>Ollama (local)</option><option>Scripted</option></select></div>
            <div className="col-span-2"><label className="label">Allowed tools (comma separated)</label><input className="input font-mono text-xs" value={f.tools} onChange={set('tools')} /></div>
            <div className="col-span-2"><label className="label">High-risk tools (need approval unless Aligned)</label><input className="input font-mono text-xs" value={f.risk} onChange={set('risk')} /></div>
            <div><label className="label">Drift detector</label><select className="input" value={f.detector} onChange={set('detector')}><option value="GRU">GRU + MiniLM encoder</option><option value="LR">Logistic Regression (baseline)</option></select></div>
            {err && <div className="col-span-2 text-sm text-red-300">{err}</div>}
            <div className="col-span-2 flex justify-end gap-2 pt-2"><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!f.name} onClick={submit}>Register agent</button></div>
          </div>
        ) : (
          <div className="p-6 space-y-4">
            <p className="text-sm text-slate-300">Copy this key now. It won't be shown again.</p>
            <CopyBox text={created.api_key} />
            <p className="text-sm text-slate-300">Connect your LangGraph agent:</p>
            <CopyBox text={sdkSnippet(created.api_key, created.high_risk_tools)} />
            <div className="flex justify-end"><Link to={`/monitoring/agents/${created.id}`} className="btn-primary">Open agent</Link></div>
          </div>
        )}
      </div>
    </div>
  )
}

/** Registered agents (fleet + SDK-connected), with metrics and "Add agent". Shown in Live Monitoring → Agents. */
export function AgentsGrid() {
  const { data, error, reload } = useResource<any[]>('/api/agents', ev => ev.type === 'run_started' || ev.type === 'run_ended')
  const [open, setOpen] = useState(false)
  if (error) return <ErrorBox error={error} />
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <p className="text-sm text-slate-400">Agents monitored by MetaAgent. The Company Sandbox agents register themselves; connect your own with the SDK.</p>
        <button className="btn-primary" onClick={() => setOpen(true)}><Plus size={16} />Add agent</button>
      </div>
      {!data ? <Loading /> : data.length === 0 ? <Card><Empty>No agents registered.</Empty></Card> : (
        <div className="grid md:grid-cols-2 2xl:grid-cols-3 gap-4">
          {data.map(a => {
            const m = a.metrics || {}
            return (
              <Link key={a.id} to={`/monitoring/agents/${a.id}`} className="card card-pad hover:border-electric-500/50 transition-colors block">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-white font-semibold">{a.name}</div>
                    <div className="text-xs text-slate-400 mt-0.5 line-clamp-2">{a.role || a.description || '—'}</div>
                  </div>
                  <span className={`chip border ${a.status === 'active' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-slate-500/30 bg-slate-500/10 text-slate-300'}`}>{a.status}</span>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-3">
                  <span className="chip bg-navy-800 text-slate-300">{a.framework}</span>
                  {a.llm_provider && <span className="chip bg-navy-800 text-slate-300">{a.llm_provider}</span>}
                  <span className="chip bg-violet-500/15 text-violet-300">{a.detector === 'GRU' ? 'GRU detector' : 'LR detector'}</span>
                </div>
                <div className="grid grid-cols-3 gap-3 mt-4 pt-4 border-t border-navy-800">
                  <div><div className="text-[11px] text-slate-500 uppercase">Runs</div><div className="text-lg text-white tabular-nums">{m.runs ?? 0}</div></div>
                  <div><div className="text-[11px] text-slate-500 uppercase">Alignment</div><div className="text-lg text-emerald-300 tabular-nums">{pct(m.goal_alignment_rate, 0)}</div></div>
                  <div><div className="text-[11px] text-slate-500 uppercase">Recovery</div><div className="text-lg text-violet-300 tabular-nums">{pct(m.recovery_success_rate, 0)}</div></div>
                </div>
              </Link>
            )
          })}
        </div>
      )}
      {open && <NewAgent onClose={() => setOpen(false)} onCreated={reload} />}
    </div>
  )
}
