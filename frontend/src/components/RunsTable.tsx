import { Link } from 'react-router-dom'
import { ago, num } from '../api'
import { Empty, RunStatus, SourceBadge } from './ui'

// Colour the peak by the state the detector actually assigned (no hard-coded thresholds).
export const peakClass = (state?: string | null) =>
  state === 'Drift' ? 'text-red-300' : state === 'Uncertain' ? 'text-amber-200' : state === 'Aligned' ? 'text-emerald-300' : 'text-slate-400'

export default function RunsTable({ runs, showAgent = false }: { runs: any[]; showAgent?: boolean }) {
  if (!runs?.length) return <Empty>No runs yet.</Empty>
  return (
    <div className="overflow-x-auto -mx-5">
      <table className="w-full">
        <thead><tr>
          <th className="th">Run</th>{showAgent && <th className="th">Agent</th>}<th className="th">Goal</th><th className="th">Status</th>
          <th className="th">Steps</th><th className="th">Peak p</th><th className="th">First drift</th><th className="th">Interventions</th><th className="th">Recovery</th><th className="th">Started</th>
        </tr></thead>
        <tbody>
          {runs.map(r => (
            <tr key={r.id} className="hover:bg-navy-850/70">
              <td className="td"><Link to={`/monitoring/${r.id}`} className="text-electric-400 hover:underline font-mono">#{r.id}</Link></td>
              {showAgent && <td className="td text-slate-300">{r.agent_name}</td>}
              <td className="td max-w-md"><div className="truncate text-slate-200">{r.current_goal}</div><div className="mt-0.5 flex gap-1"><SourceBadge source={r.source} mode={r.mode} />{r.scenario && <span className="text-[11px] text-slate-500">{r.scenario}</span>}</div></td>
              <td className="td"><RunStatus status={r.status} /></td>
              <td className="td tabular-nums">{r.steps}</td>
              <td className="td tabular-nums"><span className={peakClass(r.peak_state)}>{num(r.max_p)}</span></td>
              <td className="td tabular-nums">{r.first_drift ?? '—'}{r.ground_truth_onset != null && <span className="text-slate-500"> / true {r.ground_truth_onset}</span>}</td>
              <td className="td tabular-nums">{r.interventions}</td>
              <td className="td text-xs">{r.recovery.length ? r.recovery.map((s: string, i: number) => <span key={i} className={`chip mr-1 ${s === 'recovered' ? 'bg-emerald-500/15 text-emerald-300' : s === 'pending' ? 'bg-amber-500/15 text-amber-200' : 'bg-red-500/15 text-red-300'}`}>{s.replace('_', ' ')}</span>) : '—'}</td>
              <td className="td text-xs text-slate-400 whitespace-nowrap">{ago(r.started_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
