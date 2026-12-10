import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useResource, ago } from '../api'
import { Card, ErrorBox, Loading, PageHeader } from '../components/ui'

export function Audit() {
  const { data, error } = useResource<any[]>('/api/audit')
  if (error) return <ErrorBox error={error} />
  return (
    <div>
      <Link to="/settings" className="text-xs text-electric-400 hover:underline inline-flex items-center gap-1 mb-3"><ArrowLeft size={12} />Settings</Link>
      <PageHeader title="Audit log" subtitle="Interventions, approvals, settings and key changes." />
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
