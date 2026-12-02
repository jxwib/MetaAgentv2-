import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, X, Send } from 'lucide-react'
import { ago, num, post, useResource } from '../api'
import { Card, DecisionBadge, Empty, ErrorBox, Loading, PageHeader, StateBadge } from '../components/ui'

export function ApprovalCard({ a, onDone }: { a: any; onDone: () => void }) {
  const [answer, setAnswer] = useState('')
  const [goal, setGoal] = useState('')
  const [busy, setBusy] = useState(false)
  const respond = async (body: any) => { setBusy(true); try { await post(`/api/approvals/${a.id}`, body); onDone() } finally { setBusy(false) } }
  const pending = a.status === 'pending'
  return (
    <div className={`card card-pad ${pending ? 'border-fuchsia-500/40' : ''}`}>
      <div className="flex items-center gap-2 flex-wrap">
        <DecisionBadge decision={a.kind === 'approval' ? 'human_approval' : 'clarify'} />
        <Link to={`/runs/${a.run_id}`} className="text-sm text-electric-400 hover:underline">{a.agent_name} · run #{a.run_id}</Link>
        {a.step && <><StateBadge state={a.step.state} /><span className="text-xs text-slate-400">p={num(a.step.p_cal, 3)}</span></>}
        <span className="flex-1" /><span className="text-xs text-slate-500">{ago(a.created_at)}</span>
        {!pending && <span className="chip bg-navy-800 text-slate-300">{a.status}</span>}
      </div>
      {a.run_goal && <div className="text-xs text-slate-400 mt-2">Goal: <span className="text-slate-200">{a.run_goal}</span></div>}
      <div className="text-sm text-slate-200 mt-2">{a.question}</div>
      <pre className="mt-2 bg-navy-950 border border-navy-700 rounded-lg p-2.5 text-[11px] font-mono text-slate-300 overflow-x-auto">{JSON.stringify(a.proposed_action, null, 2)}</pre>
      {pending && (a.kind === 'approval' ? (
        <div className="mt-3 flex gap-2 flex-wrap items-center">
          <input className="input max-w-sm" placeholder="Optional note to the agent" value={answer} onChange={e => setAnswer(e.target.value)} />
          <button className="btn-primary" disabled={busy} onClick={() => respond({ approve: true, answer })}><Check size={15} />Approve</button>
          <button className="btn-danger" disabled={busy} onClick={() => respond({ approve: false, answer })}><X size={15} />Reject</button>
        </div>
      ) : (
        <div className="mt-3 grid md:grid-cols-2 gap-2">
          <input className="input" placeholder="Your answer to the agent" value={answer} onChange={e => setAnswer(e.target.value)} />
          <input className="input" placeholder="Optional: update the goal (legitimate intent change)" value={goal} onChange={e => setGoal(e.target.value)} />
          <div className="md:col-span-2"><button className="btn-violet" disabled={busy || !answer} onClick={() => respond({ answer, new_goal: goal || null })}><Send size={15} />Send clarification</button></div>
        </div>
      ))}
      {!pending && a.response && <div className="text-xs text-slate-400 mt-2">Response: {a.response}</div>}
    </div>
  )
}

export default function Approvals() {
  const [tab, setTab] = useState('pending')
  const { data, error, reload } = useResource<any[]>(`/api/approvals?status=${tab}`, ev => ev.type?.startsWith('approval'))
  if (error) return <ErrorBox error={error} />
  return (
    <div>
      <PageHeader title="Approval Inbox" subtitle="High-risk actions and clarification questions waiting for a human."
        actions={<div className="flex gap-1 bg-navy-900 border border-navy-700 rounded-lg p-1">{['pending', 'all'].map(t => <button key={t} onClick={() => setTab(t)} className={`px-3 py-1 rounded-md text-sm ${tab === t ? 'bg-electric-600 text-white' : 'text-slate-400'}`}>{t}</button>)}</div>} />
      {!data ? <Loading /> : data.length === 0 ? <Card><Empty>Nothing waiting for you.</Empty></Card> :
        <div className="space-y-3">{data.map(a => <ApprovalCard key={a.id} a={a} onDone={reload} />)}</div>}
    </div>
  )
}
