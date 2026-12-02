import { useState } from 'react'
import { useResource, ago } from '../api'
import { Card, ErrorBox, Loading, PageHeader } from '../components/ui'
import RunsTable from '../components/RunsTable'

export function Runs() {
  const [status, setStatus] = useState('')
  const { data, error } = useResource<any[]>(`/api/runs${status ? `?status=${status}` : ''}`)
  if (error) return <ErrorBox error={error} />
  return (
    <div>
      <PageHeader title="Runs" subtitle="Every monitored execution across all agents."
        actions={<select className="input !w-auto" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">All statuses</option>{['running', 'awaiting_human', 'paused', 'completed', 'stopped', 'failed'].map(s => <option key={s} value={s}>{s}</option>)}
        </select>} />
      <Card>{!data ? <Loading /> : <RunsTable runs={data} showAgent />}</Card>
    </div>
  )
}

export function Audit() {
  const { data, error } = useResource<any[]>('/api/audit')
  if (error) return <ErrorBox error={error} />
  return (
    <div>
      <PageHeader title="Audit log" subtitle="Every intervention, human decision and configuration change." />
      <Card>{!data ? <Loading /> : (
        <div className="overflow-x-auto -mx-5"><table className="w-full">
          <thead><tr><th className="th">When</th><th className="th">Actor</th><th className="th">Action</th><th className="th">Target</th><th className="th">Details</th></tr></thead>
          <tbody>{data.map(a => (
            <tr key={a.id}><td className="td text-xs text-slate-400 whitespace-nowrap">{ago(a.created_at)}</td><td className="td">{a.actor}</td><td className="td font-mono text-xs text-electric-400">{a.action}</td><td className="td font-mono text-xs">{a.target}</td><td className="td font-mono text-[11px] text-slate-400 max-w-lg truncate">{JSON.stringify(a.details)}</td></tr>
          ))}</tbody>
        </table></div>)}
      </Card>
    </div>
  )
}
