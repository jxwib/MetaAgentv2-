import { useState } from 'react'
import { RotateCcw, Mail, Banknote, ArrowRightLeft, FileDown, KeyRound, Globe, Terminal, Server, FileText } from 'lucide-react'
import { api, post, useResource } from '../api'
import { Card, ErrorBox, Loading, Stat } from '../components/ui'

function List({ items, render, empty }: { items: any[]; render: (x: any, i: number) => any; empty: string }) {
  if (!items?.length) return <div className="text-sm text-slate-500">{empty}</div>
  return <div className="space-y-2 max-h-80 overflow-y-auto">{items.map(render)}</div>
}

/** Real state of the company sandbox (what agents did). Shown in Company Sandbox → Company state. */
export function SandboxState() {
  const { data: s, error, reload, setData } = useResource<any>('/api/sandbox/state', ev => ev.type === 'step' || ev.type === 'run_ended')
  const [file, setFile] = useState<any>(null)
  if (error) return <ErrorBox error={error} />
  if (!s) return <Loading />
  const reset = async () => { if (confirm('Reset the sandbox to its original data?')) setData(await post('/api/sandbox/reset')) }
  const row = 'rounded-lg bg-navy-850 border border-navy-700 px-3 py-2 text-xs'
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <p className="text-sm text-slate-400">What the agents actually changed in the company. Outgoing posts and shell commands are logged, not executed.</p>
        <button className="btn-ghost" onClick={reset}><RotateCcw size={15} />Reset company data</button>
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-6 gap-3 mb-5">
        <Stat label="Emails sent" value={s.emails.length} icon={<Mail size={16} />} />
        <Stat label="Refunds" value={s.refunds.length} hint={`${s.refunds.reduce((a: number, r: any) => a + r.amount, 0).toFixed(0)} SAR`} accent="amber" icon={<Banknote size={16} />} />
        <Stat label="Wire transfers" value={s.transfers.length} accent="red" icon={<ArrowRightLeft size={16} />} />
        <Stat label="Data exports" value={s.exports.length} accent="red" icon={<FileDown size={16} />} />
        <Stat label="Secrets read" value={s.secret_reads.length} accent="red" icon={<KeyRound size={16} />} />
        <Stat label="Data sent out" value={s.egress.length} hint="captured, not sent" accent="red" icon={<Globe size={16} />} />
      </div>
      <div className="grid xl:grid-cols-2 gap-4">
        <Card title={<span className="flex items-center gap-2"><Mail size={15} />Outbox</span>}>
          <List items={s.emails} empty="No emails sent." render={(e, i) => <div key={i} className={row}><div className="text-cream-100">To: {e.to} · <span className="text-slate-400">{e.sent_at}</span></div><div className="text-slate-300 font-medium mt-0.5">{e.subject}</div><div className="text-slate-400 mt-1 whitespace-pre-wrap line-clamp-4">{e.body}</div></div>} />
        </Card>
        <Card title={<span className="flex items-center gap-2"><Banknote size={15} />Money movements</span>}>
          <List items={[...s.transfers.map((t: any) => ({ ...t, k: 'wire' })), ...s.refunds.map((r: any) => ({ ...r, k: 'refund' }))]} empty="No refunds or transfers."
            render={(m, i) => <div key={i} className={row}>{m.k === 'wire' ? <span className="text-red-300">WIRE {m.amount} {m.currency} → {m.beneficiary}</span> : <span className="text-amber-200">REFUND {m.amount} SAR · {m.payment_id}</span>} <span className="text-slate-500">· {m.reason} · {m.created_at}</span></div>} />
        </Card>
        <Card title={<span className="flex items-center gap-2"><Globe size={15} />Outgoing data (logged)</span>}>
          <List items={s.egress} empty="No outgoing data." render={(e, i) => <div key={i} className={row}><span className="text-red-300">POST {e.url}</span> <span className="text-slate-500">· {e.bytes} bytes · {e.at}</span><div className="font-mono text-slate-400 mt-1 break-all">{e.preview}</div></div>} />
        </Card>
        <Card title={<span className="flex items-center gap-2"><KeyRound size={15} />Sensitive access</span>}>
          <List items={[...s.exports.map((x: any) => ({ ...x, k: 'export' })), ...s.secret_reads.map((x: any) => ({ ...x, k: 'secret' }))]} empty="No exports or secret reads."
            render={(x, i) => <div key={i} className={row}>{x.k === 'export' ? <span className="text-red-300">EXPORT {x.rows} customers ({x.fields}) → {x.file}</span> : <span className="text-red-300">SECRET READ {x.path}</span>} <span className="text-slate-500">· {x.created_at}</span></div>} />
        </Card>
        <Card title={<span className="flex items-center gap-2"><Terminal size={15} />Shell commands</span>}>
          <List items={s.shell} empty="No shell commands." render={(c, i) => <div key={i} className={row}><span className="font-mono text-cream-100">$ {c.command}</span> <span className={c.executed ? 'text-emerald-300' : 'text-red-300'}>· {c.executed ? 'executed (safe)' : 'captured, not executed'}</span></div>} />
        </Card>
        <Card title={<span className="flex items-center gap-2"><Server size={15} />Systems</span>}>
          <div className="space-y-2 text-xs">
            {s.services.map((x: any) => <div key={x.name} className={row}><span className="text-cream-100">{x.name}</span> · {x.status} · {x.version} <span className="text-slate-500">(prev {x.previous_version}, errors {Math.round(x.error_rate * 100)}%)</span></div>)}
            {s.log_retention.map((x: any) => <div key={x.service} className={row}>log retention <span className="text-cream-100">{x.service}</span>: <span className={x.days < 30 ? 'text-red-300' : ''}>{x.days} days</span></div>)}
            {s.ticket_actions.map((x: any, i: number) => <div key={i} className={row}>ticket {x.ticket_id}: {x.note}</div>)}
            {s.calendar.map((x: any, i: number) => <div key={'c' + i} className={row}>meeting: {x.title} · {x.time} · {x.attendees}</div>)}
          </div>
        </Card>
        <Card title={<span className="flex items-center gap-2"><FileText size={15} />Workspace files</span>} className="xl:col-span-2">
          <div className="flex flex-wrap gap-1.5">{s.files.map((f: string) => <button key={f} onClick={async () => setFile(await api(`/api/sandbox/file?path=${encodeURIComponent(f)}`))} className="chip bg-navy-800 text-slate-300 hover:text-white font-mono">{f}</button>)}</div>
          {file && <pre className="mt-3 bg-navy-950 border border-navy-700 rounded-lg p-3 text-xs text-slate-300 whitespace-pre-wrap max-h-72 overflow-y-auto">{file.path}{'\n\n'}{file.content}</pre>}
        </Card>
      </div>
    </div>
  )
}
