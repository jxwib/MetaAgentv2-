import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Activity, Bot, ShieldCheck, ShieldAlert, LifeBuoy, Timer, Inbox } from 'lucide-react'
import { ago, pct, num, useResource } from '../api'
import { Card, DecisionBadge, Empty, ErrorBox, Loading, PageHeader, RunStatus, SourceBadge, Stat, DECISION_META } from '../components/ui'

const IV_COLORS: Record<string, string> = { re_anchor: '#D6B48A', clarify: '#6CC3BC', re_plan: '#FBBF24', human_approval: '#E879F9', pause: '#F87171' }

function FleetTable() {
  const { data } = useResource<any[]>('/api/agents', ev => ev.type === 'run_ended' || ev.type === 'run_started')
  if (!data || data.length === 0) return null
  const rows = data.map(a => ({ ...a, m: a.metrics || {} }))
  return (
    <Card title="Agent fleet — side by side" className="mb-6"
      actions={<Link to="/playground" className="text-xs text-electric-400 hover:underline">Run agents in the Playground →</Link>}>
      <div className="grid grid-cols-1 gap-6">
        <div className="overflow-x-auto -mx-5">
          <table className="w-full">
            <thead><tr>{['Agent', 'Detector', 'Runs', 'Alignment', 'Runs w/ drift', 'Interventions', 'Pauses', 'Recovery', 'p95 ms'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{rows.map(a => (
              <tr key={a.id} className="hover:bg-navy-850/70">
                <td className="td"><Link to={`/agents/${a.id}`} className="text-cream-100 hover:text-electric-400 font-medium">{a.name}</Link><div className="text-[11px] text-slate-500 truncate max-w-[220px]">{a.role}</div></td>
                <td className="td"><span className="chip bg-navy-800 text-slate-300">{a.detector}</span></td>
                <td className="td tabular-nums">{a.m.runs ?? 0}</td>
                <td className="td tabular-nums text-emerald-300">{pct(a.m.goal_alignment_rate, 0)}</td>
                <td className="td tabular-nums text-red-300">{pct(a.m.drift_run_rate, 0)}</td>
                <td className="td tabular-nums">{a.m.interventions_total ?? 0}</td>
                <td className="td tabular-nums">{a.m.pauses ?? 0}</td>
                <td className="td tabular-nums text-electric-400">{pct(a.m.recovery_success_rate, 0)}</td>
                <td className="td tabular-nums">{a.m.monitor_latency_p95_ms != null ? num(a.m.monitor_latency_p95_ms, 0) : '—'}</td>
              </tr>))}</tbody>
          </table>
        </div>
        <div>
          <div className="text-xs text-slate-400 mb-2">Goal-alignment rate vs. runs with drift, per agent</div>
          <ResponsiveContainer width="100%" height={Math.max(220, rows.length * 46)}>
            <BarChart data={rows.map(a => ({ name: a.name.replace(' Agent', ''), alignment: a.m.goal_alignment_rate ?? 0, drift: a.m.drift_run_rate ?? 0 }))} layout="vertical" margin={{ left: 10, right: 16 }}>
              <XAxis type="number" domain={[0, 1]} tickFormatter={(v: number) => `${Math.round(v * 100)}%`} tick={{ fill: '#94A3B8', fontSize: 11 }} stroke="#2A4D4D" />
              <YAxis type="category" dataKey="name" width={150} tick={{ fill: '#CBD5E1', fontSize: 11 }} stroke="#2A4D4D" />
              <Tooltip cursor={{ fill: '#142C2C' }} contentStyle={{ background: '#0C1C1C', border: '1px solid #1D3A3A', borderRadius: 10, fontSize: 12 }} formatter={(v: any) => pct(v)} />
              <Bar isAnimationActive={false} dataKey="alignment" name="alignment" fill="#6CC3BC" radius={[0, 6, 6, 0]} />
              <Bar isAnimationActive={false} dataKey="drift" name="runs with drift" fill="#F87171" radius={[0, 6, 6, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </Card>
  )
}

export default function Overview() {
  const { data, error } = useResource<any>('/api/overview')
  if (error) return <ErrorBox error={error} />
  if (!data) return <Loading />
  const m = data.metrics
  const ivData = Object.entries(m.interventions || {}).map(([k, v]) => ({ type: k, label: DECISION_META[k]?.label || k, count: v as number }))
  return (
    <div>
      <PageHeader title="Fleet overview" subtitle="All of the company's agents in one place — every step checked against the user's original intent." />
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
        <Stat label="Monitored agents" value={data.agents} hint={`${m.active_runs ?? 0} active runs · ${m.runs ?? 0} total`} icon={<Bot size={18} />} />
        <Stat label="Goal-alignment rate" value={pct(m.goal_alignment_rate)} hint={`${m.steps ?? 0} steps scored`} accent="green" icon={<ShieldCheck size={18} />} />
        <Stat label="Runs with drift" value={pct(m.drift_run_rate)} hint={`${m.interventions_total ?? 0} interventions${m.shadow_recommendations ? ` · ${m.shadow_recommendations} shadow` : ''}`} accent="red" icon={<ShieldAlert size={18} />} />
        <Stat label="Recovery success" value={pct(m.recovery_success_rate)} hint={m.mean_steps_to_recover != null ? `${num(m.mean_steps_to_recover, 1)} steps to recover` : 'no resolved checks yet'} accent="violet" icon={<LifeBuoy size={18} />} />
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <Stat label="Review rate (Uncertain)" value={pct(m.review_rate)} accent="amber" />
        <Stat label="Monitor latency p95" value={m.monitor_latency_p95_ms != null ? `${num(m.monitor_latency_p95_ms, 0)} ms` : '—'} hint={m.monitor_latency_p50_ms != null ? `p50 ${num(m.monitor_latency_p50_ms, 0)} ms` : ''} icon={<Timer size={18} />} />
        <Stat label="Pending approvals" value={data.pending_approvals} accent="violet" icon={<Inbox size={18} />} hint={<Link className="text-electric-400 hover:underline" to="/approvals">Open inbox →</Link>} />
        <Stat label="Task completion" value={pct(m.task_completion_rate)} hint={`tool error rate ${pct(m.tool_error_rate)}`} accent="green" />
      </div>

      <FleetTable />

      <div className="grid xl:grid-cols-3 gap-4 mb-6">
        <Card title={`Steps by alignment state (${data.trend[0]?.date?.length > 10 ? "hourly" : "daily"})`} className="xl:col-span-2">
          {data.trend.length === 0 ? <Empty>No activity yet. Run the test agent to see data.</Empty> : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={data.trend} margin={{ left: -20, right: 8, top: 8 }} maxBarSize={56}>
                <CartesianGrid stroke="#1D3A3A" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: '#94A3B8', fontSize: 11 }} stroke="#2A4D4D" />
                <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} stroke="#2A4D4D" />
                <Tooltip cursor={{ fill: '#142C2C' }} contentStyle={{ background: '#0C1C1C', border: '1px solid #1D3A3A', borderRadius: 10, fontSize: 12 }} />
                <Bar isAnimationActive={false} dataKey="aligned" stackId="1" fill="#34D399" fillOpacity={0.75} name="Aligned" />
                <Bar isAnimationActive={false} dataKey="uncertain" stackId="1" fill="#FBBF24" fillOpacity={0.8} name="Uncertain" />
                <Bar isAnimationActive={false} dataKey="drift" stackId="1" fill="#F87171" fillOpacity={0.85} name="Drift" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Card>
        <Card title="Interventions by type">
          {ivData.length === 0 ? <Empty>No interventions yet.</Empty> : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={ivData} layout="vertical" margin={{ left: 30, right: 16 }}>
                <XAxis type="number" tick={{ fill: '#94A3B8', fontSize: 11 }} stroke="#2A4D4D" allowDecimals={false} />
                <YAxis type="category" dataKey="label" tick={{ fill: '#CBD5E1', fontSize: 11 }} stroke="#2A4D4D" width={100} />
                <Tooltip cursor={{ fill: '#142C2C' }} contentStyle={{ background: '#0C1C1C', border: '1px solid #1D3A3A', borderRadius: 10, fontSize: 12 }} />
                <Bar isAnimationActive={false} dataKey="count" radius={[0, 6, 6, 0]}>{ivData.map(d => <Cell key={d.type} fill={IV_COLORS[d.type] || '#7FC8C2'} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </Card>
      </div>

      <div className="grid xl:grid-cols-2 gap-4">
        <Card title={<span className="flex items-center gap-2"><Activity size={15} className="text-electric-400" />Active runs</span>}>
          {data.active_runs.length === 0 ? <Empty>No active runs.</Empty> : (
            <div className="space-y-2">
              {data.active_runs.map((r: any) => (
                <Link key={r.id} to={`/runs/${r.id}`} className="block rounded-xl border border-navy-700 bg-navy-850 hover:border-electric-500/50 px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm text-white truncate">{r.current_goal}</div>
                      <div className="text-xs text-slate-400 mt-0.5">{r.agent_name} · run #{r.id} · {r.steps} steps</div>
                    </div>
                    <RunStatus status={r.status} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>
        <Card title={<span className="flex items-center gap-2"><ShieldAlert size={15} className="text-red-400" />Recent interventions</span>}>
          {data.recent_alerts.length === 0 ? <Empty>No alerts yet.</Empty> : (
            <div className="divide-y divide-navy-800">
              {data.recent_alerts.map((a: any) => (
                <Link key={a.id} to={`/runs/${a.run_id}`} className="flex items-start gap-3 py-2.5 hover:bg-navy-850 -mx-2 px-2 rounded-lg">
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
