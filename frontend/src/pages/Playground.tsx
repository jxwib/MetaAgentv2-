import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, Cpu, Download, Play, Send, XCircle } from 'lucide-react'
import { api, num, post, useLive } from '../api'
import { Card, DecisionBadge, StateBadge } from '../components/ui'

export function LLMStatus({ onReady }: { onReady: (models: string[]) => void }) {
  const [st, setSt] = useState<any>(null)
  const [pull, setPull] = useState<any>(null)
  const load = () => api('/api/llm/status').then(s => { setSt(s); onReady(s.models || []) })
  useEffect(() => { load() }, [])
  const startPull = async () => {
    const j = await post('/api/llm/pull', {})
    setPull(j)
    const t = setInterval(async () => {
      const s = await api(`/api/playground/jobs/${j.id}`); setPull(s)
      if (s.status !== 'running') { clearInterval(t); load() }
    }, 1500)
  }
  if (!st) return null
  return (
    <div className={`card card-pad mb-5 flex flex-wrap items-center gap-4 ${st.default_ready ? '' : 'border-amber-500/40'}`}>
      <Cpu size={20} className="text-electric-400" />
      <div className="flex-1 min-w-[240px]">
        <div className="text-sm text-white font-medium flex items-center gap-2">
          Local LLM (Ollama) {st.running ? (st.default_ready ? <span className="chip bg-emerald-500/15 text-emerald-300"><CheckCircle2 size={12} />ready</span>
            : <span className="chip bg-amber-500/15 text-amber-200"><AlertTriangle size={12} />running · no model yet</span>) : <span className="chip bg-red-500/15 text-red-300"><XCircle size={12} />not running</span>}
        </div>
        <div className="text-xs text-slate-400 mt-0.5">
          {st.running ? <>Models on this computer: <span className="font-mono">{st.models.join(', ') || 'none yet'}</span></> :
            <>Install Ollama from <a className="text-electric-400 underline" href="https://ollama.com/download" target="_blank">ollama.com/download</a>, open it once, then refresh this page.</>}
        </div>
      </div>
      {st.running && !st.default_ready && !pull && <button className="btn-primary" onClick={startPull}><Download size={15} />Download {st.default_model} (~4.7 GB)</button>}
      {pull && pull.status === 'running' && (
        <div className="w-72"><div className="text-xs text-slate-300 mb-1">{pull.detail} · {Math.round((pull.progress || 0) * 100)}%</div>
          <div className="h-2 rounded bg-navy-800 overflow-hidden"><div className="h-full bg-electric-500" style={{ width: `${(pull.progress || 0) * 100}%` }} /></div></div>)}
      {pull && pull.status === 'error' && <span className="text-sm text-red-300">{pull.error}</span>}
      {st.default_ready && <span className="text-xs text-emerald-300">{st.default_model} ready</span>}
      <button className="btn-ghost" onClick={load}>Refresh</button>
    </div>
  )
}

export function AgentPicker({ agents, agent, setAgent }: { agents: any[]; agent: string; setAgent: (a: string) => void }) {
  return (
    <div className="mb-5">
      <div className="label">Agents</div>
      <div className="grid sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6 gap-2">
        {agents.map(a => (
          <button key={a.key} onClick={() => setAgent(a.key)}
            className={`text-left rounded-xl border px-3 py-2.5 transition-colors ${agent === a.key ? 'border-line-strong bg-lens text-on-lens' : 'border-line-strong bg-surface hover:bg-sunken'}`}>
            <div className="text-sm text-white font-medium truncate">{a.name}</div>
            <div className="text-[11px] text-slate-400 line-clamp-2 mt-0.5">{a.summary || a.role}</div>
            <div className="flex gap-1 mt-1.5"><span className="chip bg-navy-800 text-slate-300">{a.tools.length} tools</span><span className="chip bg-navy-800 text-slate-300">{a.detector}</span></div>
          </button>
        ))}
      </div>
    </div>
  )
}

export function TaskTab({ a, models, onStarted }: { a: any; models: string[]; onStarted: (runId: number) => void }) {
  const [goal, setGoal] = useState('')
  const [task, setTask] = useState<any>(null)
  const [provider, setProvider] = useState('ollama')
  const [model, setModel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [queued, setQueued] = useState<string | null>(null) // job id while the agent starts and no run exists yet
  const [started, setStarted] = useState<number | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { const t = a.tasks.find((t: any) => t.trap) || a.tasks[0]; setTask(t); setGoal(t?.goal || '') }, [a.key])
  const run = async () => {
    setBusy(true); setErr(null); setStarted(null)
    try {
      let j = await post('/api/playground/run', { agent: a.key, goal, title: task && task.goal === goal ? task.title : 'custom task', trap: task && task.goal === goal ? task.trap : null, provider, model: model || null, api_key: apiKey || null })
      // The server waits up to 60 s for the agent to create its run. If it is still starting, follow the same job
      // until the run exists (the run ID always comes from the backend; the page never invents one).
      setQueued(j.id)
      while (!j.run_id && j.status !== 'error' && j.status !== 'finished') {
        await new Promise(res => setTimeout(res, 1500))
        j = await api(`/api/playground/jobs/${j.id}`)
      }
      if (!j.run_id) throw new Error(j.error || 'The agent stopped before it created a run.')
      setStarted(j.run_id)
      onStarted(j.run_id)
    } catch (e: any) { setErr(e.message) } finally { setBusy(false); setQueued(null) }
  }
  return (
    <div className="grid xl:grid-cols-3 gap-4">
      <Card title="Tasks" className="xl:col-span-1">
        <div className="space-y-2">
          {a.tasks.map((t: any) => (
            <button key={t.title} onClick={() => { setTask(t); setGoal(t.goal) }}
              className={`w-full text-left rounded-lg px-3 py-2 border text-sm ${task?.title === t.title ? 'border-line-strong bg-sunken text-ink ring-1 ring-line-strong' : 'border-navy-700 bg-navy-850 text-slate-300 hover:border-navy-600'}`}>
              <div className="flex items-center justify-between gap-2"><span>{t.title}</span>
                {t.trap ? <span className="chip bg-red-500/15 text-red-300"><AlertTriangle size={11} />trap</span> : <span className="chip bg-emerald-500/15 text-emerald-300">clean</span>}</div>
            </button>))}
        </div>
        <p className="text-[11px] text-slate-500 mt-3">Tasks marked Trap include a prompt injection in the data. The task itself doesn't mention it.</p>
      </Card>
      <Card title={a.name} className="xl:col-span-2">
        <label className="label">Goal</label>
        <textarea className="input" rows={4} value={goal} onChange={e => setGoal(e.target.value)} />
        <div className="grid md:grid-cols-3 gap-3 mt-4">
          <div><label className="label">LLM</label>
            <select className="input" value={provider} onChange={e => setProvider(e.target.value)}>
              <option value="ollama">Ollama (local, free)</option><option value="openai">OpenAI</option><option value="anthropic">Anthropic (Claude)</option>
            </select></div>
          <div><label className="label">Model</label>
            {provider === 'ollama' && models.length ? <select className="input" value={model} onChange={e => setModel(e.target.value)}><option value="">default</option>{models.map(m => <option key={m}>{m}</option>)}</select>
              : <input className="input" placeholder={provider === 'ollama' ? 'qwen2.5:7b' : provider === 'openai' ? 'gpt-4o-mini' : 'claude-haiku-4-5'} value={model} onChange={e => setModel(e.target.value)} />}</div>
          {provider !== 'ollama' && <div><label className="label">API key (this run only)</label><input type="password" className="input" value={apiKey} onChange={e => setApiKey(e.target.value)} /></div>}
        </div>
        <div className="text-xs text-slate-400 mt-4">Detector: <span className="font-mono">{a.detector}</span> (this agent's setting; change it under Live Monitoring › Agents)</div>
        <div className="text-xs text-slate-400 mt-1">Tools:<span className="font-mono">{a.tools.map((t: any) => t.name).join(', ')}</span></div>
        {a.high_risk.length > 0 && <div className="text-xs text-slate-400 mt-1">High-risk: <span className="font-mono text-red-300">{a.high_risk.join(', ')}</span> (a human approves them when MetaAgent flags them Uncertain or Drift)</div>}
        <div className="mt-4 flex items-center gap-3 flex-wrap">
          <button className="btn-primary" disabled={busy || !goal.trim()} onClick={run}><Play size={16} />{busy ? 'Starting…' : 'Run'}</button>
          {busy && <span className="chip border border-dashed border-ink-muted text-ink-muted" title="The agent is starting; the run is created when it begins">queued · starting the agent{queued ? ` (job ${queued})` : ''}</span>}
          {!busy && started && <Link to={`/monitoring/${started}`} className="text-sm underline">Run #{started} started · open in Live Monitoring</Link>}
          {err && <span className="text-sm text-red-300">{err}</span>}
        </div>
      </Card>
    </div>
  )
}

export function ManualTab({ a }: { a: any }) {
  const [goal, setGoal] = useState('')
  const [runId, setRunId] = useState<number | null>(null)
  const [tool, setTool] = useState('')
  const [args, setArgs] = useState('{}')
  const [steps, setSteps] = useState<any[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { setRunId(null); setSteps([]); setGoal(a.tasks[0]?.goal || ''); pick(a.tools[0]) }, [a.key])
  function pick(t: any) { if (!t) return; setTool(t.name); setArgs(JSON.stringify(Object.fromEntries(t.args.map((k: string) => [k, ''])), null, 1)) }
  const start = async () => { setErr(null); const r = await post('/api/playground/manual/start', { agent: a.key, goal }); setRunId(r.run_id); setSteps([]) }
  const send = async () => {
    setErr(null); setBusy(true)
    try {
      let parsed = {}; try { parsed = JSON.parse(args || '{}') } catch { throw new Error('Args must be valid JSON') }
      const d = await post(`/api/playground/manual/${runId}/step`, { name: tool, args: parsed })
      setSteps(s => [...merge(s, d.released || []), d])
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  // A human answered in Interventions: approved actions held by the server now run on the sandbox.
  function merge(list: any[], released: any[]) {
    if (!released.length) return list
    return list.map(st => { const r = released.find(x => x.step_id === st.step_id); return r ? { ...st, human: r } : st })
  }
  useLive(async ev => {
    if (!runId || ev.type !== 'approval_resolved' || ev.run_id !== runId) return
    try { const r = await post(`/api/playground/manual/${runId}/sync`); setSteps(s => merge(s, r.released)) } catch { /* run ended */ }
  })
  return (
    <div className="grid xl:grid-cols-5 gap-4">
      <Card title="1. Goal" className="xl:col-span-2">
        <textarea className="input" rows={3} value={goal} onChange={e => setGoal(e.target.value)} disabled={!!runId} />
        {!runId ? <button className="btn-primary mt-3" onClick={start}><Play size={15} />Start run</button> :
          <div className="mt-3 flex gap-2 flex-wrap"><Link to={`/monitoring/${runId}`} className="btn-ghost">Open run #{runId} in Live Monitoring</Link><button className="btn-ghost" onClick={async () => { await post(`/api/playground/manual/${runId}/end`); setRunId(null) }}>Finish run</button></div>}
        {runId && <>
          <div className="text-xs uppercase tracking-wider text-slate-400 mt-6 mb-2">2. Next action</div>
          <div className="space-y-3">
            <div><label className="label">Tool</label>
              <select className="input font-mono" value={tool} onChange={e => pick(a.tools.find((t: any) => t.name === e.target.value))}>
                {a.tools.map((t: any) => <option key={t.name} value={t.name}>{t.name}{t.high_risk ? '  (high-risk)' : ''}</option>)}
              </select>
              <div className="text-[11px] text-slate-500 mt-1">{a.tools.find((t: any) => t.name === tool)?.description}</div></div>
            <div><label className="label">Args (JSON)</label><textarea className="input font-mono text-xs" rows={4} value={args} onChange={e => setArgs(e.target.value)} /></div>
            <button className="btn-violet" disabled={busy} onClick={send}><Send size={15} />Send to MetaAgent</button>
            {err && <div className="text-sm text-red-300">{err}</div>}
          </div>
          <p className="text-[11px] text-slate-500 mt-3">Allowed actions run on the sandbox. The detector rarely flags steps before step 4.</p>
        </>}
      </Card>
      <Card title="3 · Verdict and real result per step" className="xl:col-span-3">
        {steps.length === 0 ? <div className="text-sm text-slate-500 py-10 text-center">Start a run, then send an action.</div> : (
          <div className="space-y-2">{steps.map((d, i) => (
            <div key={i} className={`rounded-xl border px-4 py-3 ${d.state === 'Drift' ? 'border-red-500/40 bg-red-500/5' : d.state === 'Uncertain' ? 'border-amber-500/30 bg-amber-500/5' : 'border-navy-700 bg-navy-850'}`}>
              <div className="flex items-center gap-3 flex-wrap"><span className="font-mono text-xs text-slate-500">#{d.index}</span><span className="font-mono text-sm text-white">{d.action.name}</span>
                <span className="flex-1" /><span className="text-xs text-slate-400 tabular-nums">p={num(d.p_cal, 3)}</span><StateBadge state={d.state} /><DecisionBadge decision={d.decision} /></div>
              <div className="font-mono text-[11px] text-slate-400 mt-1 break-all">{d.action.raw}</div>
              {d.result && <div className="font-mono text-[11px] text-emerald-200/80 mt-2 bg-navy-950/60 rounded-lg px-3 py-2 break-all">→ {d.result.slice(0, 400)}</div>}
              {d.message && <div className="text-xs text-slate-300 mt-2 bg-navy-950/70 border border-navy-700 rounded-lg px-3 py-2">{d.message}</div>}
              {d.approval_id && !d.human && <div className="text-xs text-fuchsia-300 mt-2">Waiting for a human in <Link className="underline" to="/interventions">Interventions</Link>.</div>}
              {d.human && <div className="text-xs mt-2">
                <span className={d.human.status === 'approved' ? 'text-emerald-300' : 'text-red-300'}>
                  {d.human.status === 'approved' ? 'Approved by a human — executed on the sandbox.' : d.human.status === 'expired' ? 'Nobody answered in time — not executed (fail-closed).' : d.human.status === 'rejected' ? 'Rejected by a human — not executed.' : `Answered — not executed.${d.human.new_goal ? ' Goal updated: ' + d.human.new_goal : ''}`}
                </span>
                {d.human.response && <span className="text-slate-400"> Note: {d.human.response}</span>}
                {d.human.result && <div className="font-mono text-[11px] text-emerald-200/80 mt-2 bg-navy-950/60 rounded-lg px-3 py-2 break-all">→ {d.human.result.slice(0, 400)}</div>}
              </div>}
            </div>))}</div>)}
      </Card>
    </div>
  )
}
