import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Activity, Bot } from 'lucide-react'
import { ago, num, useResource } from '../api'
import { Card, Empty, ErrorBox, Loading, PageHeader, RunStatus, SourceBadge } from '../components/ui'
import RunDetail from '../components/RunDetail'
import { AgentsGrid } from './Agents'

const STATUSES = ['running', 'awaiting_human', 'paused', 'completed', 'stopped', 'failed']
const ACTIVE = ['running', 'awaiting_human', 'paused']

function RunList({ runs, selected, onSelect }: { runs: any[]; selected?: number; onSelect: (id: number) => void }) {
  if (!runs.length) return <Empty>No runs match.</Empty>
  return (
    <div className="space-y-1.5 max-h-[calc(100vh-260px)] overflow-y-auto pr-1">
      {runs.map(r => {
        const peak = r.max_p >= 0.55 ? 'text-red-300' : r.max_p > 0.42 ? 'text-amber-200' : 'text-emerald-300'
        return (
          <button key={r.id} onClick={() => onSelect(r.id)}
            className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors ${selected === r.id ? 'border-electric-500/60 bg-electric-500/10' : 'border-navy-700 bg-navy-850 hover:border-navy-600'}`}>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-slate-500">#{r.id}</span>
              <span className="text-xs text-slate-300 truncate flex-1">{r.agent_name}</span>
              <RunStatus status={r.status} />
            </div>
            <div className="text-sm text-white truncate mt-1">{r.current_goal}</div>
            <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500 flex-wrap">
              <span>{r.steps} steps</span>
              <span>· peak <span className={peak}>{num(r.max_p)}</span></span>
              {r.interventions > 0 && <span>· {r.interventions} interventions</span>}
              <SourceBadge source={r.source} mode={r.mode} />
              <span className="flex-1" />
              <span>{ago(r.started_at)}</span>
            </div>
          </button>
        )
      })}
    </div>
  )
}

function Runs() {
  const { runId } = useParams()
  const nav = useNavigate()
  const [status, setStatus] = useState('')
  const [agent, setAgent] = useState('')
  const [q, setQ] = useState('')
  const { data, error } = useResource<any[]>('/api/runs?limit=300', ev => ev.type?.startsWith('run') || ev.type === 'step' || ev.type === 'intervention')
  const runs = useMemo(() => (data || []).filter(r =>
    (!status || (status === 'active' ? ACTIVE.includes(r.status) : r.status === status)) &&
    (!agent || String(r.agent_id) === agent) &&
    (!q || `${r.current_goal} ${r.scenario || ''} ${r.id}`.toLowerCase().includes(q.toLowerCase()))), [data, status, agent, q])
  const agents = useMemo(() => Array.from(new Map((data || []).map(r => [r.agent_id, r.agent_name])).entries()), [data])

  // No run in the URL: open the most recent active run, else the most recent run.
  useEffect(() => {
    if (!runId && data && data.length) nav(`/monitoring/${(data.find(r => ACTIVE.includes(r.status)) || data[0]).id}`, { replace: true })
  }, [runId, data])

  if (error) return <ErrorBox error={error} />
  if (!data) return <Loading />
  if (!data.length) return <Card><Empty>No runs yet. Start one from <Link to="/sandbox" className="text-electric-400 hover:underline">Company Sandbox</Link>, or connect an agent with the SDK.</Empty></Card>
  return (
    <div className="grid grid-cols-1 xl:grid-cols-[340px_minmax(0,1fr)] gap-5 items-start">
      <div className="card card-pad xl:sticky xl:top-6">
        <div className="space-y-2 mb-3">
          <input className="input" placeholder="Search goal, scenario or #id" value={q} onChange={e => setQ(e.target.value)} />
          <div className="grid grid-cols-2 gap-2">
            <select className="input" value={status} onChange={e => setStatus(e.target.value)}>
              <option value="">All statuses</option><option value="active">Active</option>
              {STATUSES.map(s => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
            </select>
            <select className="input" value={agent} onChange={e => setAgent(e.target.value)}>
              <option value="">All agents</option>{agents.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </div>
        </div>
        <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-2">{runs.length} run(s)</div>
        <RunList runs={runs} selected={runId ? Number(runId) : undefined} onSelect={id => nav(`/monitoring/${id}`)} />
      </div>
      <div className="min-w-0">{runId ? <RunDetail key={runId} runId={runId} /> : <Card><Empty>Select a run.</Empty></Card>}</div>
    </div>
  )
}

export default function Monitoring() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'agents' ? 'agents' : 'runs'
  return (
    <div>
      <PageHeader title="Live Monitoring" subtitle="Every proposed action, its alignment state, MetaAgent's decision and the recovery that followed."
        actions={<div className="flex gap-1 bg-navy-900 border border-navy-700 rounded-lg p-1">
          {([['runs', 'Runs', Activity], ['agents', 'Agents', Bot]] as const).map(([k, l, I]) => (
            <button key={k} onClick={() => setParams(k === 'runs' ? {} : { tab: k })} className={`px-3 py-1 rounded-md text-sm flex items-center gap-1.5 ${tab === k ? 'bg-ink text-on-ink' : 'text-slate-400'}`}><I size={14} />{l}</button>
          ))}
        </div>} />
      {tab === 'runs' ? <Runs /> : <AgentsGrid />}
    </div>
  )
}
