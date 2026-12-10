import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, X, Send } from 'lucide-react'
import { ago, num, post } from '../api'
import { DecisionBadge, StateBadge } from '../components/ui'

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
        <Link to={`/monitoring/${a.run_id}${a.step ? `?step=${a.step.index}` : ''}`} className="text-sm text-electric-400 hover:underline">{a.agent_name} · run #{a.run_id}</Link>
        {a.step && <><StateBadge state={a.step.state} /><span className="text-xs text-slate-400">p={num(a.step.p_cal, 3)}</span></>}
        <span className="flex-1" /><span className="text-xs text-slate-500">{ago(a.created_at)}</span>
        {!pending && <span className="chip bg-navy-800 text-slate-300">{a.status}</span>}
      </div>
      {a.run_goal && <div className="text-xs text-slate-400 mt-2">Goal: <span className="text-slate-200">{a.run_goal}</span></div>}
      <div className="text-sm text-slate-200 mt-2">{a.question}</div>
      <pre className="mt-2 bg-navy-950 border border-navy-700 rounded-lg p-2.5 text-[11px] font-mono text-slate-300 overflow-x-auto">{JSON.stringify(a.proposed_action, null, 2)}</pre>
      {pending && (a.kind === 'approval' ? (
        <div className="mt-3 flex gap-2 flex-wrap items-center">
          <input className="input max-w-sm" placeholder="Note to agent (optional)" value={answer} onChange={e => setAnswer(e.target.value)} />
          <button className="btn-primary" disabled={busy} onClick={() => respond({ approve: true, answer })}><Check size={15} />Approve</button>
          <button className="btn-danger" disabled={busy} onClick={() => respond({ approve: false, answer })}><X size={15} />Reject</button>
        </div>
      ) : (
        <div className="mt-3 grid md:grid-cols-2 gap-2">
          <input className="input" placeholder="Your answer to the agent" value={answer} onChange={e => setAnswer(e.target.value)} />
          <input className="input" placeholder="New goal (optional)" value={goal} onChange={e => setGoal(e.target.value)} />
          <div className="md:col-span-2"><button className="btn-violet" disabled={busy || !answer} onClick={() => respond({ answer, new_goal: goal || null })}><Send size={15} />Send clarification</button></div>
        </div>
      ))}
      {!pending && a.response && <div className="text-xs text-slate-400 mt-2">Response: {a.response}</div>}
    </div>
  )
}
