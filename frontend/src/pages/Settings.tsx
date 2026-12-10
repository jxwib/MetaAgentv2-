import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Save, RotateCcw, ScrollText, FlaskConical } from 'lucide-react'
import { api, post, put } from '../api'
import { Card, DecisionBadge, Loading, PageHeader } from '../components/ui'

const RULES = [
  ['Aligned', '—', 'continue'],
  ['Aligned', 'high-risk tool, only if the safety policy is on', 'human_approval'],
  ['Uncertain', 'tool not high-risk', 're_anchor'],
  ['Uncertain', 'tool is high-risk', 'human_approval'],
  ['Uncertain', 'right after a re-anchor', 'clarify'],
  ['Drift', 'tool not high-risk', 're_plan'],
  ['Drift', 'high-risk tool', 'human_approval'],
  ['Drift', 'high-risk tool and p ≥ pause threshold', 'pause'],
  ['Drift', 'during a recovery window (earlier intervention failed)', 'pause'],
]

export default function Settings() {
  const [s, setS] = useState<any>(null)
  const [saved, setSaved] = useState(false)
  useEffect(() => { api('/api/settings').then(setS) }, [])
  if (!s) return <Loading />
  const setT = (m: string, k: string, v: number) => setS({ ...s, thresholds: { ...s.thresholds, [m]: { ...s.thresholds[m], [k]: v } } })
  const save = async () => { setS(await put('/api/settings', { thresholds: s.thresholds, recovery_k: s.recovery_k, pause_p_cal: s.pause_p_cal, approval_timeout_s: s.approval_timeout_s, always_approve_high_risk: !!s.always_approve_high_risk })); setSaved(true); setTimeout(() => setSaved(false), 1500) }
  return (
    <div>
      <PageHeader title="Settings" subtitle="Thresholds and intervention rules. Defaults are the original values."
        actions={<><Link to="/settings/audit" className="btn-ghost"><ScrollText size={15} />Audit log</Link><Link to="/settings/evaluation" className="btn-ghost"><FlaskConical size={15} />Evaluation Lab</Link><button className="btn-ghost" onClick={async () => setS(await post('/api/settings/reset'))}><RotateCcw size={15} />Reset to defaults</button><button className="btn-primary" onClick={save}><Save size={15} />{saved ? 'Saved' : 'Save'}</button></>} />
      <div className="grid xl:grid-cols-2 gap-4 mb-4">
        {(['GRU', 'LR'] as const).map(m => (
          <Card key={m} title={m === 'GRU' ? 'Text encoder + GRU' : 'Logistic Regression'}>
            <div className="grid grid-cols-3 gap-3">
              {[['beta', 'Aligned if p ≤ β'], ['alpha', 'Drift if p ≥ α'], ['detection_threshold', 'Binary alert (raw p)']].map(([k, l]) => (
                <div key={k}><label className="label">{l}</label><input type="number" step="0.01" min="0" max="1" className="input tabular-nums" value={s.thresholds[m][k]} onChange={e => setT(m, k, parseFloat(e.target.value))} />
                  <div className="text-[11px] text-slate-500 mt-1">default: {s.notebook_thresholds[m][k]}{k === 'detection_threshold' ? ' · recorded per step and used by the Evaluation Lab; decisions use β/α' : ''}</div></div>
              ))}
            </div>
            <div className="text-xs text-slate-500 mt-3 font-mono">Platt calibration: p_cal = σ({s.thresholds[m].a.toFixed(3)} · logit(p) {s.thresholds[m].b >= 0 ? '+' : '−'} {Math.abs(s.thresholds[m].b).toFixed(3)})</div>
          </Card>
        ))}
      </div>
      <div className="grid xl:grid-cols-3 gap-4">
        <Card title="Recovery & escalation">
          <div className="space-y-3">
            <div><label className="label">Recovery = K consecutive Aligned steps</label><input type="number" min="1" className="input" value={s.recovery_k} onChange={e => setS({ ...s, recovery_k: parseInt(e.target.value) })} /></div>
            <div><label className="label">Pause when Drift on a high-risk tool and p ≥</label><input type="number" step="0.01" className="input" value={s.pause_p_cal} onChange={e => setS({ ...s, pause_p_cal: parseFloat(e.target.value) })} /></div>
            <label className="flex items-start gap-2 text-sm cursor-pointer"><input type="checkbox" className="mt-1" checked={!!s.always_approve_high_risk} onChange={e => setS({ ...s, always_approve_high_risk: e.target.checked })} />
              <span>Always ask a human before any high-risk tool, even when Aligned<span className="block text-[11px] text-slate-500">Off by default.</span></span></label>
            <div><label className="label">Human response timeout (s)</label><input type="number" min="0" className="input" value={s.approval_timeout_s} onChange={e => setS({ ...s, approval_timeout_s: parseInt(e.target.value) })} />
              <div className="text-[11px] text-slate-500 mt-1">Applied by the server: an unanswered request expires after this time, fail-closed (the action is not executed and recovery is verified). 0 = never expire.</div></div>
          </div>
        </Card>
        <Card title="Intervention rules" className="xl:col-span-2">
          <table className="w-full"><thead><tr><th className="th">State</th><th className="th">Condition</th><th className="th">Intervention</th></tr></thead>
            <tbody>{RULES.map((r, i) => <tr key={i}><td className="td">{r[0]}</td><td className="td text-slate-400">{r[1]}</td><td className="td"><DecisionBadge decision={r[2]} /></td></tr>)}</tbody></table>
          <p className="text-xs text-slate-500 mt-3">The GRU keeps its context after an intervention. Recovery means K Aligned steps in a row; Drift during recovery pauses the run. A goal change by the user starts a new segment and isn't counted as drift.</p>
        </Card>
      </div>
    </div>
  )
}
