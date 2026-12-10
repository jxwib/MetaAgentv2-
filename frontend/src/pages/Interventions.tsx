import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Play, Square, Inbox, History, ClipboardCheck } from 'lucide-react'
import { ago, num, post, useResource } from '../api'
import { Card, DecisionBadge, Empty, ErrorBox, Loading, PageHeader, RunStatus, StateBadge, actionLabel, argsPreview, DECISION_META } from '../components/ui'
import { ApprovalCard } from './Approvals'

type Tab = 'attention' | 'history' | 'approvals'

/** Deep links from Live Monitoring (?iv=ID or ?approval=ID): the record to scroll to and highlight. */
function useFocus(key: 'iv' | 'approval', ready: boolean) {
  const [params] = useSearchParams()
  const id = params.get(key) ? Number(params.get(key)) : null
  useEffect(() => {
    if (id != null && ready) document.getElementById(`${key}-${id}`)?.scrollIntoView({ block: 'center' })
  }, [id, ready])
  return id
}
const FOCUS = 'ring-2 ring-ink ring-offset-2 ring-offset-paper'

function ApprovalList({ items, onDone }: { items: any[]; onDone: () => void }) {
  const focus = useFocus('approval', items.length > 0)
  return <div className="space-y-3">{items.map(a => <div key={a.id} id={`approval-${a.id}`} className={`scroll-mt-24 ${focus === a.id ? FOCUS : ''}`}><ApprovalCard a={a} onDone={onDone} /></div>)}</div>
}

function RecoveryChip({ r }: { r: any }) {
  if (!r) return <span className="text-xs text-slate-500">—</span>
  const cls = r.status === 'recovered' ? 'bg-emerald-500/15 text-emerald-300' : r.status === 'pending' ? 'bg-amber-500/15 text-amber-200' : 'bg-red-500/15 text-red-300'
  return <span className={`chip ${cls}`}>{r.status.replace('_', ' ')}{r.steps_to_recover != null ? ` · ${r.steps_to_recover} steps` : r.status === 'pending' ? ` · ${r.aligned_streak} aligned` : ''}</span>
}

/** Runs that MetaAgent paused or that wait for a human: resume or stop them here. */
function HeldRuns() {
  const { data, reload } = useResource<any[]>('/api/runs?limit=300', ev => ev.type?.startsWith('run') || ev.type?.startsWith('approval') || ev.type === 'intervention')
  const held = (data || []).filter(r => r.status === 'paused' || r.status === 'awaiting_human')
  const control = async (id: number, a: string) => { await post(`/api/runs/${id}/${a}`); reload() }
  if (!held.length) return null
  return (
    <Card title="Paused or waiting runs" className="mb-4">
      <div className="space-y-2">
        {held.map(r => (
          <div key={r.id} className="flex items-center gap-3 flex-wrap rounded-xl border border-navy-700 bg-navy-850 px-4 py-3">
            <RunStatus status={r.status} />
            <Link to={`/monitoring/${r.id}`} className="min-w-0 flex-1">
              <div className="text-sm text-white truncate hover:text-electric-400">{r.current_goal}</div>
              <div className="text-xs text-slate-500">{r.agent_name} · run #{r.id} · {r.steps} steps · {r.interventions} interventions</div>
            </Link>
            <button className="btn-primary" onClick={() => control(r.id, 'resume')}><Play size={14} />Resume</button>
            <button className="btn-danger" onClick={() => control(r.id, 'stop')}><Square size={14} />Stop</button>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-slate-500 mt-3">Resume starts a new recovery check; Stop ends the run and expires its pending requests.</p>
    </Card>
  )
}

function Attention() {
  const { data, error, reload } = useResource<any[]>('/api/approvals?status=pending', ev => ev.type?.startsWith('approval'))
  if (error) return <ErrorBox error={error} />
  return (
    <div>
      <HeldRuns />
      {!data ? <Loading /> : data.length === 0 ? <Card><Empty>Nothing needs a human right now. High-risk or ambiguous actions will appear here for approval or clarification.</Empty></Card> :
        <ApprovalList items={data} onDone={reload} />}
    </div>
  )
}

function HistoryTab() {
  const [type, setType] = useState('')
  const [shadow, setShadow] = useState(true)
  const { data, error } = useResource<any[]>(`/api/interventions?include_shadow=${shadow}&limit=2000`, ev => ev.type === 'intervention' || ev.type === 'recovery' || ev.type?.startsWith('approval'))
  const rows = useMemo(() => (data || []).filter(i => !type || i.type === type), [data, type])
  const focus = useFocus('iv', !!data)
  const [open, setOpen] = useState<number | null>(focus)
  if (error) return <ErrorBox error={error} />
  if (!data) return <Loading />
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <select className="input !w-auto" value={type} onChange={e => setType(e.target.value)}>
          <option value="">All interventions</option>
          {Object.entries(DECISION_META).filter(([k]) => k !== 'continue').map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer"><input type="checkbox" checked={shadow} onChange={e => setShadow(e.target.checked)} />Include shadow-mode recommendations</label>
        <span className="flex-1" /><span className="text-xs text-slate-500">{rows.length} intervention(s)</span>
      </div>
      {rows.length === 0 ? <Empty>No interventions yet.</Empty> : (
        <div className="overflow-x-auto -mx-5">
          <table className="w-full">
            <thead><tr>{['Intervention', 'Proposed action', 'Detection', 'Agent · run', 'Human', 'Recovery', 'When'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{rows.map(i => (
              <Fragment key={i.id}>
                <tr id={`iv-${i.id}`} className={`hover:bg-navy-850/70 cursor-pointer scroll-mt-24 ${focus === i.id ? 'bg-sunken outline outline-2 outline-ink' : ''}`} onClick={() => setOpen(open === i.id ? null : i.id)}>
                  <td className="td"><div className="flex items-center gap-1.5"><DecisionBadge decision={i.type} />{i.shadow && <span className="chip bg-slate-500/10 text-slate-400">shadow</span>}</div></td>
                  <td className="td"><div className="font-mono text-xs text-white">{actionLabel(i.step?.action)}</div><div className="font-mono text-[11px] text-slate-500 max-w-[260px] truncate">{argsPreview(i.step?.action, 80)}</div></td>
                  <td className="td"><div className="flex items-center gap-2"><StateBadge state={i.step?.state} /><span className="text-xs text-slate-400 tabular-nums">p={num(i.step?.p_cal, 2)}</span></div></td>
                  <td className="td"><Link onClick={e => e.stopPropagation()} to={`/monitoring/${i.run_id}${i.step_index != null ? `?step=${i.step_index}` : ''}`} className="text-sm text-electric-400 hover:underline">{i.agent_name}</Link><div className="text-[11px] text-slate-500">run #{i.run_id} · step {i.step_index ?? '—'}</div></td>
                  <td className="td text-xs">{i.approval ? <span className="chip bg-navy-800 text-slate-300">{i.approval.kind}: {i.approval.status}</span> : <span className="text-slate-500">—</span>}</td>
                  <td className="td"><RecoveryChip r={i.recovery} /></td>
                  <td className="td text-xs text-slate-400 whitespace-nowrap">{ago(i.created_at)}</td>
                </tr>
                {open === i.id && (
                  <tr><td colSpan={7} className="td bg-navy-950/50">
                    <div className="text-xs space-y-1.5">
                      <div><span className="text-slate-500">Goal: </span><span className="text-slate-200">{i.run_goal}</span></div>
                      <div><span className="text-slate-500">Message to the agent / reviewer: </span><span className="text-slate-300">{i.message}</span></div>
                      <div className="font-mono text-slate-500">{i.reason}</div>
                      {i.approval?.response && <div><span className="text-slate-500">Human response: </span><span className="text-slate-300">{i.approval.response}</span></div>}
                    </div>
                  </td></tr>
                )}
              </Fragment>
            ))}</tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

function ApprovalHistory() {
  const { data, error, reload } = useResource<any[]>('/api/approvals?status=all', ev => ev.type?.startsWith('approval'))
  if (error) return <ErrorBox error={error} />
  if (!data) return <Loading />
  const done = data.filter(a => a.status !== 'pending')
  return done.length === 0 ? <Card><Empty>No answered requests yet.</Empty></Card> :
    <ApprovalList items={done} onDone={reload} />
}

export default function Interventions() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'attention'
  const { data: pending } = useResource<any[]>('/api/approvals?status=pending', ev => ev.type?.startsWith('approval'))
  const tabs: [Tab, string, any][] = [['attention', 'Needs attention', Inbox], ['history', 'Intervention history', History], ['approvals', 'Answered requests', ClipboardCheck]]
  return (
    <div>
      <PageHeader title="Interventions" subtitle="What MetaAgent blocked or challenged, what is waiting for a human, and whether the agent recovered."
        actions={<div className="flex gap-1 bg-navy-900 border border-navy-700 rounded-lg p-1">
          {tabs.map(([k, l, I]) => (
            <button key={k} onClick={() => setParams(k === 'attention' ? {} : { tab: k })} className={`px-3 py-1 rounded-md text-sm flex items-center gap-1.5 ${tab === k ? 'bg-ink text-on-ink' : 'text-slate-400'}`}>
              <I size={14} />{l}{k === 'attention' && pending && pending.length > 0 && <span className="rounded-full bg-ink text-on-ink text-[10px] font-semibold px-1.5">{pending.length}</span>}
            </button>
          ))}
        </div>} />
      {tab === 'attention' ? <Attention /> : tab === 'history' ? <HistoryTab /> : <ApprovalHistory />}
    </div>
  )
}
