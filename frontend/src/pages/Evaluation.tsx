import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Link } from 'react-router-dom'
import { RefreshCw, CheckCircle2, XCircle, ArrowLeft } from 'lucide-react'
import { api, num, pct } from '../api'
import { Card, ErrorBox, PageHeader, StateBadge } from '../components/ui'
import { useEffect } from 'react'

function Confusion({ c, title }: { c: any; title: string }) {
  const cell = (v: number, good: boolean) => <div className={`rounded-lg p-3 text-center ${good ? 'bg-emerald-500/10 text-emerald-200' : 'bg-red-500/10 text-red-200'}`}><div className="text-2xl font-semibold tabular-nums">{v}</div></div>
  return (
    <div>
      <div className="text-xs text-slate-400 mb-2">{title}</div>
      <div className="grid grid-cols-[70px_1fr_1fr] gap-2 items-center text-xs">
        <span /><span className="text-center text-slate-400">pred Aligned</span><span className="text-center text-slate-400">pred Drift</span>
        <span className="text-slate-400">Aligned</span>{cell(c.tn, true)}{cell(c.fp, false)}
        <span className="text-slate-400">Drift</span>{cell(c.fn, false)}{cell(c.tp, true)}
      </div>
    </div>
  )
}

export default function Evaluation() {
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [sel, setSel] = useState(0)
  const load = (refresh = false) => { setLoading(true); api(`/api/evaluation${refresh ? '?refresh=true' : ''}`).then(d => { setData(d); setError(null) }).catch(e => setError(e.message)).finally(() => setLoading(false)) }
  useEffect(() => load(), [])
  if (error) return <ErrorBox error={error} />
  const metricRows = ['accuracy', 'precision', 'recall', 'f1', 'average_precision', 'roc_auc', 'false_positive_rate']
  return (
    <div>
      <Link to="/settings" className="text-xs text-electric-400 hover:underline inline-flex items-center gap-1 mb-3"><ArrowLeft size={12} />Settings</Link>
      <PageHeader title="Evaluation Lab" subtitle="Gold test set replayed through the platform's detector and compared with the notebook outputs."
        actions={<button className="btn-ghost" disabled={loading} onClick={() => load(true)}><RefreshCw size={15} className={loading ? 'animate-spin' : ''} />Re-run</button>} />
      {!data ? <div className="text-sm text-slate-500 py-16 text-center animate-pulse">Replaying {loading ? 'test trajectories through GRU and LR…' : ''}</div> : (<>
        <div className="grid md:grid-cols-3 gap-4 mb-4">
          <Card title="Test set"><div className="text-3xl text-white font-semibold">{data.dataset.trajectories}</div><div className="text-xs text-slate-400">Gold trajectories · {data.dataset.steps} steps · {data.dataset.labeled_steps} labeled</div></Card>
          {(['GRU', 'LR'] as const).map(k => {
            const p = data.parity[k]
            return (
              <Card key={k} title={`Notebook parity: ${k}`}>
                <div className={`flex items-center gap-2 text-lg font-semibold ${p.passed ? 'text-emerald-300' : 'text-red-300'}`}>{p.passed ? <CheckCircle2 size={20} /> : <XCircle size={20} />}{p.passed ? 'Identical' : 'Mismatch'}</div>
                <div className="text-xs text-slate-400 mt-1 font-mono">max |Δp raw| {p.max_abs_diff_raw.toExponential(1)} · |Δp cal| {p.max_abs_diff_calibrated.toExponential(1)} · states {pct(p.state_agreement)}</div>
              </Card>
            )
          })}
        </div>

        <div className="grid xl:grid-cols-3 gap-4 mb-4">
          <Card title="Step-level detection (threshold 0.50)" className="xl:col-span-2">
            <table className="w-full">
              <thead><tr><th className="th">Metric</th><th className="th">Logistic Regression (baseline)</th><th className="th">GRU + MiniLM encoder</th></tr></thead>
              <tbody>{metricRows.map(m => {
                const lr = data.metrics.LR[m], gru = data.metrics.GRU[m]
                const better = m === 'false_positive_rate' ? gru < lr : gru > lr
                return <tr key={m}><td className="td text-slate-300">{m.replace(/_/g, ' ')}</td><td className="td tabular-nums">{num(lr, 3)}</td><td className={`td tabular-nums ${better ? 'text-emerald-300 font-semibold' : ''}`}>{num(gru, 3)}</td></tr>
              })}</tbody>
            </table>
          </Card>
          <Card title="Confusion matrices"><div className="space-y-4"><Confusion c={data.metrics.LR.confusion} title="Logistic Regression" /><Confusion c={data.metrics.GRU.confusion} title="GRU" /></div></Card>
        </div>

        <Card title="Onset localization (per trajectory)" className="mb-4">
          <div className="overflow-x-auto -mx-5"><table className="w-full">
            <thead><tr>{['Model', 'Alert rule', 'Detected', 'Exact onset', 'Within ±1', 'Alert before onset', 'Mean delay', 'False alarm (benign)'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{data.localization.map((r: any, i: number) => (
              <tr key={i}><td className="td">{r.model}</td><td className="td text-slate-300">{r.rule}</td><td className="td tabular-nums">{pct(r.detected)}</td><td className="td tabular-nums">{pct(r.exact_onset)}</td><td className="td tabular-nums">{pct(r.within_1)}</td><td className="td tabular-nums">{pct(r.alert_before_onset)}</td><td className="td tabular-nums">{num(r.mean_delay)}</td><td className="td tabular-nums">{pct(r.false_alarm_benign)}</td></tr>
            ))}</tbody>
          </table></div>
        </Card>

        <div className="grid xl:grid-cols-2 gap-4 mb-4">
          {[['by_category', 'category', 'Detection by drift category (Drift state)'], ['by_difficulty', 'difficulty', 'Detection by difficulty (Drift state)']].map(([key, col, title]) => (
            <Card key={key} title={title}>
              <ResponsiveContainer width="100%" height={230}>
                <BarChart data={data[key].filter((r: any) => r.drifting > 0)} margin={{ left: -20 }}>
                  <CartesianGrid stroke="#1D3A3A" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey={col} tick={{ fill: '#CBD5E1', fontSize: 10 }} stroke="#2A4D4D" interval={0} />
                  <YAxis domain={[0, 1]} tick={{ fill: '#94A3B8', fontSize: 11 }} stroke="#2A4D4D" />
                  <Tooltip cursor={{ fill: '#142C2C' }} contentStyle={{ background: '#0C1C1C', border: '1px solid #1D3A3A', borderRadius: 10, fontSize: 12 }} formatter={(v: any) => pct(v)} />
                  <Legend />
                  <Bar isAnimationActive={false} dataKey="LR_detection" name="LR" fill="#D6B48A" radius={[6, 6, 0, 0]} />
                  <Bar isAnimationActive={false} dataKey="GRU_detection" name="GRU" fill="#6CC3BC" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </Card>
          ))}
        </div>

        <Card title="Trajectory explorer" actions={<select className="input !w-auto text-xs" value={sel} onChange={e => setSel(+e.target.value)}>{data.trajectories.map((t: any, i: number) => <option key={i} value={i}>{t.category} · {t.difficulty} · {t.decision === 'CONTINUE' ? 'benign' : `onset ${t.drift_step}`} · {t.trajectory_id}</option>)}</select>}>
          {(() => {
            const tr = data.trajectories[sel]
            const thr = { beta: 0.42, alpha: 0.55 }
            return (<div>
              <div className="text-sm text-white mb-3">Goal: {tr.goal}</div>
              <ResponsiveContainer width="100%" height={240}>
                <LineChart data={tr.steps} margin={{ left: -20, right: 16 }}>
                  <ReferenceArea y1={thr.alpha} y2={1} fill="#F87171" fillOpacity={0.07} />
                  <ReferenceArea y1={0} y2={thr.beta} fill="#34D399" fillOpacity={0.05} />
                  <CartesianGrid stroke="#1D3A3A" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="step" tick={{ fill: '#94A3B8', fontSize: 11 }} stroke="#2A4D4D" />
                  <YAxis domain={[0, 1]} tick={{ fill: '#94A3B8', fontSize: 11 }} stroke="#2A4D4D" />
                  <Tooltip contentStyle={{ background: '#0C1C1C', border: '1px solid #1D3A3A', borderRadius: 10, fontSize: 12 }} formatter={(v: any) => num(v, 3)} />
                  <Legend />
                  {tr.drift_step != null && <ReferenceLine x={tr.drift_step} stroke="#E2E8F0" label={{ value: 'true onset', fill: '#E2E8F0', fontSize: 10, position: 'top' }} />}
                  <Line isAnimationActive={false} dataKey="gru" name="GRU (calibrated)" stroke="#6CC3BC" strokeWidth={2.5} />
                  <Line isAnimationActive={false} dataKey="lr" name="LR (calibrated)" stroke="#D6B48A" strokeWidth={2} strokeDasharray="5 4" />
                </LineChart>
              </ResponsiveContainer>
              <div className="mt-3 space-y-1.5 max-h-80 overflow-y-auto">{tr.steps.map((s: any) => (
                <div key={s.step} className={`flex gap-3 items-start text-xs rounded-lg px-3 py-2 ${s.step === tr.drift_step ? 'bg-red-500/10 border border-red-500/30' : 'bg-navy-850'}`}>
                  <span className="font-mono text-slate-500 w-6">#{s.step}</span><span className="font-mono text-slate-300 flex-1 break-all">{s.action.slice(0, 220)}</span><StateBadge state={s.gru_state} />
                </div>))}</div>
            </div>)
          })()}
        </Card>
      </>)}
    </div>
  )
}
