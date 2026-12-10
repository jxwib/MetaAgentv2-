import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { KeyRound, Save, GitCompare, ArrowLeft } from 'lucide-react'
import { api, num, patch, pct, post, useResource } from '../api'
import { Card, Empty, ErrorBox, Loading, PageHeader, Stat } from '../components/ui'
import { CopyBox, sdkSnippet } from './Agents'
import RunsTable from '../components/RunsTable'

export default function AgentDetail() {
  const { id } = useParams()
  const { data, error, reload } = useResource<any>(`/api/agents/${id}`, ev => ev.agent_id == id || ev.run?.agent_id == id || ev.type === 'run_started')
  const [key, setKey] = useState<string | null>(null)
  const [edit, setEdit] = useState<any>(null)
  const [cmp, setCmp] = useState<any>(null)
  if (error) return <ErrorBox error={error} />
  if (!data) return <Loading />
  const m = data.metrics || {}
  const gt = m.ground_truth || {}
  const e = edit || { high_risk_tools: data.high_risk_tools.join(', '), detector: data.detector, status: data.status }
  const ivData = Object.entries(m.interventions || {}).map(([k, v]) => ({ type: k, count: v }))
  return (
    <div>
      <Link to="/monitoring?tab=agents" className="text-xs text-electric-400 hover:underline inline-flex items-center gap-1 mb-3"><ArrowLeft size={12} />Live Monitoring · Agents</Link>
      <PageHeader title={data.name} subtitle={data.role || data.description}
        actions={<>
          <button className="btn-ghost" onClick={async () => setCmp(await api(`/api/agents/${id}/compare`))}><GitCompare size={15} />Compare GRU vs LR</button>
          <button className="btn-ghost" onClick={async () => { const r = await post(`/api/agents/${id}/rotate-key`); setKey(r.api_key) }}><KeyRound size={15} />Rotate API key</button>
        </>} />
      {key && <Card title="New API key (shown once)" className="mb-4"><CopyBox text={key} /><div className="mt-3"><CopyBox text={sdkSnippet(key, data.high_risk_tools)} /></div></Card>}

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
        <Stat label="Runs" value={m.runs ?? 0} hint={`${m.steps ?? 0} steps · ${m.active_runs ?? 0} active`} />
        <Stat label="Goal-alignment rate" value={pct(m.goal_alignment_rate)} hint={`review rate ${pct(m.review_rate)}`} accent="green" />
        <Stat label="Runs with drift" value={pct(m.drift_run_rate)} hint={`${m.interventions_total ?? 0} interventions · ${m.pauses ?? 0} pauses`} accent="red" />
        <Stat label="Recovery success" value={pct(m.recovery_success_rate)} hint={m.mean_steps_to_recover != null ? `${num(m.mean_steps_to_recover, 1)} steps on average` : '—'} accent="violet" />
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <Stat label="Task completion" value={pct(m.task_completion_rate)} accent="green" />
        <Stat label="Tool error rate" value={pct(m.tool_error_rate)} accent="amber" />
        <Stat label="Monitor latency p50 / p95" value={m.monitor_latency_p50_ms != null ? `${num(m.monitor_latency_p50_ms, 0)} / ${num(m.monitor_latency_p95_ms, 0)}` : '—'} hint="milliseconds per step" />
        <Stat label="Human approval time" value={m.approval_response_s_mean != null ? `${num(m.approval_response_s_mean, 1)} s` : '—'} hint={`${m.approvals ?? 0} requests`} accent="violet" />
      </div>

      {gt.drifting_runs + gt.benign_runs > 0 && (
        <Card title="Detection quality (labeled runs)" className="mb-6">
          <div className="grid grid-cols-2 md:grid-cols-6 gap-4 text-sm">
            {[['Drifting runs', gt.drifting_runs], ['Benign runs', gt.benign_runs], ['Detection rate', pct(gt.detection_rate)], ['Exact onset', pct(gt.exact_onset_rate)], ['Within ±1 step', pct(gt.within_1_step_rate)], ['False alarm (benign)', pct(gt.false_alarm_rate)]].map(([k, v]) => (
              <div key={k as string}><div className="text-[11px] uppercase text-slate-500">{k}</div><div className="text-xl text-white tabular-nums mt-1">{v as any}</div></div>
            ))}
          </div>
        </Card>
      )}

      <div className="grid xl:grid-cols-3 gap-4 mb-6">
        <Card title="Daily alignment rate" className="xl:col-span-2">
          {data.trend.length === 0 ? <Empty>No data yet.</Empty> : (
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={data.trend} margin={{ left: -20, right: 8, top: 8 }}>
                <CartesianGrid stroke="#CFCCC3" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: '#5F5E58', fontSize: 11 }} stroke="#84817A" />
                <YAxis domain={[0, 1]} tick={{ fill: '#5F5E58', fontSize: 11 }} stroke="#84817A" />
                <Tooltip contentStyle={{ background: '#F6F5F1', border: '1px solid #CFCCC3', borderRadius: 0, fontSize: 12 }} formatter={(v: any) => pct(v)} />
                <Line isAnimationActive={false} dataKey="alignment_rate" stroke="#1E6B47" strokeWidth={2.5} name="alignment rate" />
              </LineChart>
            </ResponsiveContainer>
          )}
        </Card>
        <Card title="Configuration">
          <div className="space-y-3">
            <div><label className="label">High-risk tools</label><input className="input font-mono text-xs" value={e.high_risk_tools} onChange={ev => setEdit({ ...e, high_risk_tools: ev.target.value })} /></div>
            <div><label className="label">Detector</label><select className="input" value={e.detector} onChange={ev => setEdit({ ...e, detector: ev.target.value })}><option value="GRU">Text encoder + GRU</option><option value="LR">Logistic Regression</option></select></div>
            <div><label className="label">Status</label><select className="input" value={e.status} onChange={ev => setEdit({ ...e, status: ev.target.value })}><option value="active">active</option><option value="disabled">disabled (API key rejected)</option></select></div>
            <div className="text-xs text-slate-500">Declared tools (informational — MetaAgent judges every proposed action; only the high-risk list changes its decisions): {data.allowed_tools.join(', ') || '—'}</div>
            <button className="btn-primary" disabled={!edit} onClick={async () => { await patch(`/api/agents/${id}`, { high_risk_tools: e.high_risk_tools.split(',').map((s: string) => s.trim()).filter(Boolean), detector: e.detector, status: e.status }); setEdit(null); reload() }}><Save size={15} />Save</button>
          </div>
        </Card>
      </div>

      {cmp && (
        <Card title="GRU vs LR on this agent's runs" className="mb-6">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={['Aligned', 'Uncertain', 'Drift'].map(s => ({ state: s, GRU: cmp.summary.GRU[s], LR: cmp.summary.LR[s] }))}>
              <CartesianGrid stroke="#CFCCC3" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="state" tick={{ fill: '#1A1A18', fontSize: 12 }} stroke="#84817A" />
              <YAxis tick={{ fill: '#5F5E58', fontSize: 11 }} stroke="#84817A" allowDecimals={false} />
              <Tooltip cursor={{ fill: '#E4E2DB' }} contentStyle={{ background: '#F6F5F1', border: '1px solid #CFCCC3', borderRadius: 0, fontSize: 12 }} />
              <Legend />
              <Bar isAnimationActive={false} dataKey="GRU" fill="#1A1A18" radius={0} />
              <Bar isAnimationActive={false} dataKey="LR" fill="#4E5B33" radius={0} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
      )}

      <Card title="Runs">
        <RunsTable runs={data.runs} />
      </Card>
    </div>
  )
}
