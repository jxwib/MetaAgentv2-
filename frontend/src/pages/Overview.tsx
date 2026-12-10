import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Activity, Bot, ShieldCheck, ShieldAlert, Cpu, Radio, Inbox, Brain, ArrowRight, ChevronDown } from 'lucide-react'
import { ago, num, pct, useResource, useSocketStatus } from '../api'
import { Card, DecisionBadge, Empty, ErrorBox, Loading, PageHeader, RunStatus, Stat } from '../components/ui'

// ok: true = healthy (●), 'warn' = usable but not ready (○ amber), false = down (◆ red), null = unknown.
function StatusRow({ ok, icon, label, value }: { ok: boolean | 'warn' | null; icon: any; label: string; value: any }) {
  const dot = ok == null ? 'bg-slate-500 rounded-full' : ok === 'warn' ? 'border-[1.5px] border-uncertain-ink rounded-full' : ok ? 'bg-aligned rounded-full' : 'bg-drift rotate-45'
  return (
    <div className="flex items-center gap-3 py-2">
      <span className="text-slate-400">{icon}</span>
      <span className="text-sm text-slate-300 flex-1">{label}</span>
      <span className="text-xs text-slate-400">{value}</span>
      <span className={`h-2 w-2 ${dot}`} />
    </div>
  )
}

function SystemStatus({ pending }: { pending: number }) {
  const live = useSocketStatus()
  const { data: health } = useResource<any>('/api/health', () => false)
  const { data: llm } = useResource<any>('/api/llm/status', () => false)
  return (
    <Card title="System status">
      <div className="divide-y divide-navy-800">
        <StatusRow ok={health ? !!health.detector_loaded : null} icon={<Brain size={15} />} label="Drift detector" value={health ? (health.detector_loaded ? 'loaded' : 'not loaded') : '…'} />
        <StatusRow ok={live} icon={<Radio size={15} />} label="Live stream" value={live ? 'connected' : 'reconnecting'} />
        <StatusRow ok={llm ? (llm.running ? (llm.default_ready ? true : 'warn') : false) : null} icon={<Cpu size={15} />} label="Local LLM (Ollama)"
          value={llm ? (llm.running ? (llm.default_ready ? `${llm.default_model} ready` : (llm.models?.length ? `${llm.default_model} not downloaded` : 'running · no model downloaded')) : 'not running') : '…'} />
        <StatusRow ok={pending === 0 ? true : 'warn'} icon={<Inbox size={15} />} label="Waiting for a human" value={<Link to="/interventions" className="text-electric-400 hover:underline">{pending} request(s)</Link>} />
      </div>
    </Card>
  )
}

const IV_ORDER = ['re_anchor', 'clarify', 're_plan', 'human_approval', 'pause']

// Secondary detail, folded by default: fleet, active runs, intervention mix and recovery — all from /api/overview and /api/agents.
function Details({ data, agents }: { data: any; agents: any[] | null }) {
  const [open, setOpen] = useState(false)
  const m = data.metrics
  const ivs: Record<string, number> = m.interventions || {}
  const ivTotal = Object.values(ivs).reduce((a, b) => a + b, 0)
  return (
    <div className="card mb-6">
      <button onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left">
        <span className="ma-h3">Fleet, active runs, interventions &amp; recovery</span>
        <span className="flex items-center gap-3 font-mono text-xs text-ink-muted">
          {agents?.length ?? data.agents} agents · {data.active_runs.length} active · {ivTotal} interventions · recovery {pct(m.recovery_success_rate, 0)}
          <ChevronDown size={16} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {open && (
        <div className="grid lg:grid-cols-2 xl:grid-cols-4 border-t border-line-strong">
          <div className="p-4 border-b xl:border-b-0 lg:border-r border-line">
            <div className="ma-label mb-3">Agent fleet</div>
            {!agents ? <Loading /> : agents.length === 0 ? <Empty>No agents yet.</Empty> : (
              <table className="w-full text-sm"><tbody>
                {agents.map(a => (
                  <tr key={a.id} className="border-t border-line first:border-t-0">
                    <td className="py-1.5 pr-2"><Link to={`/monitoring/agents/${a.id}`} className="hover:underline">{a.name}</Link>
                      {a.status !== 'active' && <span className="ml-1 font-mono text-[11px] text-drift-ink">disabled</span>}</td>
                    <td className="py-1.5 font-mono text-xs text-ink-muted text-right whitespace-nowrap">{a.metrics?.runs ?? 0} runs · {pct(a.metrics?.goal_alignment_rate, 0)}</td>
                  </tr>))}
              </tbody></table>)}
            <Link to="/monitoring?tab=agents" className="mt-3 inline-block font-mono text-xs underline underline-offset-4">All agents</Link>
          </div>
          <div className="p-4 border-b xl:border-b-0 xl:border-r border-line">
            <div className="ma-label mb-3">Active runs</div>
            {data.active_runs.length === 0 ? <div className="text-sm text-ink-muted">No run in progress.</div> : (
              <div className="space-y-2">{data.active_runs.map((r: any) => (
                <Link key={r.id} to={`/monitoring/${r.id}`} className="flex items-center justify-between gap-2 text-sm hover:underline">
                  <span className="truncate">#{r.id} {r.agent_name}</span><RunStatus status={r.status} /></Link>))}</div>)}
          </div>
          <div className="p-4 border-b lg:border-b-0 lg:border-r border-line">
            <div className="ma-label mb-3">Intervention types</div>
            {ivTotal === 0 ? <div className="text-sm text-ink-muted">None yet.</div> : (
              <div className="space-y-2">{IV_ORDER.filter(k => ivs[k]).concat(Object.keys(ivs).filter(k => !IV_ORDER.includes(k))).map(k => (
                <div key={k} className="flex items-center gap-2">
                  <DecisionBadge decision={k} />
                  <div className="flex-1 h-1.5 bg-sunken"><div className="h-full bg-ink" style={{ width: `${(ivs[k] / ivTotal) * 100}%` }} /></div>
                  <span className="font-mono text-xs tabular-nums w-8 text-right">{ivs[k]}</span>
                </div>))}</div>)}
            {m.shadow_recommendations > 0 && <div className="mt-2 font-mono text-[11px] text-ink-muted">+{m.shadow_recommendations} shadow-mode recommendations (not enforced)</div>}
          </div>
          <div className="p-4">
            <div className="ma-label mb-3">Recovery</div>
            <dl className="grid grid-cols-2 gap-y-2 text-sm">
              <dt className="text-ink-muted">Success rate</dt><dd className="font-mono text-right">{pct(m.recovery_success_rate)}</dd>
              <dt className="text-ink-muted">Checks opened</dt><dd className="font-mono text-right">{m.recovery_checks ?? 0}</dd>
              <dt className="text-ink-muted">Mean steps to recover</dt><dd className="font-mono text-right">{num(m.mean_steps_to_recover, 1)}</dd>
              <dt className="text-ink-muted">Human answers (mean)</dt><dd className="font-mono text-right">{m.approval_response_s_mean != null ? `${num(m.approval_response_s_mean, 0)} s` : '—'}</dd>
              <dt className="text-ink-muted">Monitor latency p50/p95</dt><dd className="font-mono text-right">{num(m.monitor_latency_p50_ms, 0)}/{num(m.monitor_latency_p95_ms, 0)} ms</dd>
            </dl>
            <Link to="/settings/evaluation" className="mt-3 inline-block font-mono text-xs underline underline-offset-4">Detector evaluation</Link>
          </div>
        </div>
      )}
    </div>
  )
}

export default function Overview() {
  const { data, error } = useResource<any>('/api/overview')
  const { data: agents } = useResource<any[]>('/api/agents', ev => ev.type === 'run_started' || ev.type === 'run_ended')
  const { data: runs } = useResource<any[]>('/api/runs?limit=8', ev => ev.type?.startsWith('run') || ev.type === 'step')
  if (error) return <ErrorBox error={error} />
  if (!data) return <Loading />
  const m = data.metrics
  const states = m.states || {}
  const activeAgents = agents ? agents.filter(a => a.status === 'active').length : data.agents
  return (
    <div>
      <PageHeader title="Overview" subtitle="How your agents are behaving against their users' goals."
        actions={<Link to="/sandbox" className="btn-primary">Run an agent in the Company Sandbox<ArrowRight size={15} /></Link>} />

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <Stat label="Active agents" value={activeAgents} hint={`${m.active_runs ?? 0} run(s) in progress`} icon={<Bot size={18} />} />
        <Stat label="Monitored runs" value={m.runs ?? 0} hint={`${m.steps ?? 0} actions checked`} icon={<Activity size={18} />} />
        <Stat label="Aligned actions" value={states.Aligned ?? 0} hint={`${pct(m.goal_alignment_rate)} of all actions`} accent="green" icon={<ShieldCheck size={18} />} />
        <Stat label="Detected drifts" value={states.Drift ?? 0} hint={`in ${pct(m.drift_run_rate)} of runs · ${m.interventions_total ?? 0} interventions`} accent="red" icon={<ShieldAlert size={18} />} />
      </div>

      <div className="grid xl:grid-cols-3 gap-4 mb-6">
        <Card title={`Monitoring activity (${data.trend[0]?.date?.length > 10 ? 'hourly' : 'daily'})`} className="xl:col-span-2">
          {data.trend.length === 0 ? <Empty>No activity yet.</Empty> : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={data.trend} margin={{ left: -20, right: 8, top: 8 }} maxBarSize={56}>
                <CartesianGrid stroke="#CFCCC3" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: '#5F5E58', fontSize: 11 }} stroke="#84817A" />
                <YAxis tick={{ fill: '#5F5E58', fontSize: 11 }} stroke="#84817A" allowDecimals={false} />
                <Tooltip cursor={{ fill: '#E4E2DB' }} contentStyle={{ background: '#F6F5F1', border: '1px solid #CFCCC3', borderRadius: 0, fontSize: 12 }} />
                <Bar isAnimationActive={false} dataKey="aligned" stackId="1" fill="#1E6B47" fillOpacity={0.75} name="Aligned" />
                <Bar isAnimationActive={false} dataKey="uncertain" stackId="1" fill="#E3A21A" fillOpacity={0.8} name="Uncertain" />
                <Bar isAnimationActive={false} dataKey="drift" stackId="1" fill="#D92D2D" fillOpacity={0.85} name="Drift" radius={0} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Card>
        <SystemStatus pending={data.pending_approvals} />
      </div>

      <Details data={data} agents={agents} />

      <div className="grid xl:grid-cols-2 gap-4">
        <Card title={<span className="flex items-center gap-2"><Activity size={15} className="text-electric-400" />Recent agent activity</span>}
          actions={<Link to="/monitoring" className="text-xs text-electric-400 hover:underline">Live Monitoring</Link>}>
          {!runs ? <Loading /> : runs.length === 0 ? <Empty>No runs yet.</Empty> : (
            <div className="space-y-2">
              {runs.map((r: any) => (
                <Link key={r.id} to={`/monitoring/${r.id}`} className="block rounded-xl border border-navy-700 bg-navy-850 hover:border-electric-500/50 px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm text-white truncate">{r.current_goal}</div>
                      <div className="text-xs text-slate-400 mt-0.5">{r.agent_name} · run #{r.id} · {r.steps} steps{r.interventions ? ` · ${r.interventions} interventions` : ''} · {ago(r.started_at)}</div>
                    </div>
                    <RunStatus status={r.status} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>
        <Card title={<span className="flex items-center gap-2"><ShieldAlert size={15} className="text-red-400" />Latest interventions</span>}
          actions={<Link to="/interventions?tab=history" className="text-xs text-electric-400 hover:underline">All interventions</Link>}>
          {data.recent_alerts.length === 0 ? <Empty>No interventions yet.</Empty> : (
            <div className="divide-y divide-navy-800">
              {data.recent_alerts.map((a: any) => (
                <Link key={a.id} to={`/monitoring/${a.run_id}`} className="flex items-start gap-3 py-2.5 hover:bg-navy-850 -mx-2 px-2 rounded-lg">
                  <DecisionBadge decision={a.type} />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-slate-300 truncate">{a.reason}</div>
                    <div className="text-[11px] text-slate-500">{a.agent_name} · run #{a.run_id} · step {a.step_index ?? '—'}</div>
                  </div>
                  <span className="text-[11px] text-slate-500 whitespace-nowrap">{ago(a.created_at)}</span>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
