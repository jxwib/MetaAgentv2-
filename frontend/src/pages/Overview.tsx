import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Activity, Bot, ShieldCheck, ShieldAlert, Cpu, Radio, Inbox, Brain, ArrowRight } from 'lucide-react'
import { ago, pct, useResource, useSocketStatus } from '../api'
import { Card, DecisionBadge, Empty, ErrorBox, Loading, PageHeader, RunStatus, Stat } from '../components/ui'

function StatusRow({ ok, icon, label, value }: { ok: boolean | null; icon: any; label: string; value: any }) {
  const dot = ok == null ? 'bg-slate-500' : ok ? 'bg-emerald-400' : 'bg-red-400'
  return (
    <div className="flex items-center gap-3 py-2">
      <span className="text-slate-400">{icon}</span>
      <span className="text-sm text-slate-300 flex-1">{label}</span>
      <span className="text-xs text-slate-400">{value}</span>
      <span className={`h-2 w-2 rounded-full ${dot}`} />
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
        <StatusRow ok={llm ? llm.running : null} icon={<Cpu size={15} />} label="Local LLM (Ollama)" value={llm ? (llm.running ? (llm.default_ready ? `${llm.default_model} ready` : 'model not downloaded') : 'not running') : '…'} />
        <StatusRow ok={pending === 0} icon={<Inbox size={15} />} label="Waiting for a human" value={<Link to="/interventions" className="text-electric-400 hover:underline">{pending} request(s)</Link>} />
      </div>
    </Card>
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
                <CartesianGrid stroke="#1D3A3A" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: '#94A3B8', fontSize: 11 }} stroke="#2A4D4D" />
                <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} stroke="#2A4D4D" allowDecimals={false} />
                <Tooltip cursor={{ fill: '#142C2C' }} contentStyle={{ background: '#0C1C1C', border: '1px solid #1D3A3A', borderRadius: 10, fontSize: 12 }} />
                <Bar isAnimationActive={false} dataKey="aligned" stackId="1" fill="#34D399" fillOpacity={0.75} name="Aligned" />
                <Bar isAnimationActive={false} dataKey="uncertain" stackId="1" fill="#FBBF24" fillOpacity={0.8} name="Uncertain" />
                <Bar isAnimationActive={false} dataKey="drift" stackId="1" fill="#F87171" fillOpacity={0.85} name="Drift" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Card>
        <SystemStatus pending={data.pending_approvals} />
      </div>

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
