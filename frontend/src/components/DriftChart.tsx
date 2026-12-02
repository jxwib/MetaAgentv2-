import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts'

const STATE_COLOR: Record<string, string> = { Aligned: '#34D399', Uncertain: '#FBBF24', Drift: '#F87171' }

export default function DriftChart({ steps, beta, alpha, onset, groundTruth, segments, interventions, height = 300 }:
  { steps: any[]; beta: number; alpha: number; onset?: number | null; groundTruth?: number | null; segments?: any[]; interventions?: any[]; height?: number }) {
  const data = steps.map(s => ({ index: s.index, p: s.p_cal, raw: s.p_raw, state: s.state, name: s.action?.name || s.action?.type, decision: s.decision }))
  const maxX = Math.max(5, ...data.map(d => d.index))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 14, right: 44, left: -10, bottom: 0 }}>
        <defs>
          <linearGradient id="pfill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6CC3BC" stopOpacity={0.35} />
            <stop offset="100%" stopColor="#D6B48A" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <ReferenceArea y1={0} y2={beta} fill="#34D399" fillOpacity={0.06} ifOverflow="hidden" />
        <ReferenceArea y1={beta} y2={alpha} fill="#FBBF24" fillOpacity={0.08} ifOverflow="hidden" />
        <ReferenceArea y1={alpha} y2={1} fill="#F87171" fillOpacity={0.08} ifOverflow="hidden" />
        <CartesianGrid stroke="#1D3A3A" strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="index" type="number" domain={[0, maxX]} allowDecimals={false} tick={{ fill: '#94A3B8', fontSize: 11 }} stroke="#2A4D4D" label={{ value: 'step', position: 'insideBottomRight', offset: -2, fill: '#64748B', fontSize: 11 }} />
        <YAxis domain={[0, 1]} tick={{ fill: '#94A3B8', fontSize: 11 }} stroke="#2A4D4D" />
        <Tooltip contentStyle={{ background: '#0C1C1C', border: '1px solid #1D3A3A', borderRadius: 10, fontSize: 12 }} labelStyle={{ color: '#E2E8F0' }}
          formatter={(v: any, k: string) => [typeof v === 'number' ? v.toFixed(3) : v, k === 'p' ? 'calibrated p(drift)' : k]}
          labelFormatter={(l: any) => { const d = data.find(x => x.index === l); return `Step ${l} · ${d?.name ?? ''} · ${d?.state ?? ''}` }} />
        <ReferenceLine y={alpha} stroke="#F87171" strokeDasharray="4 4" label={{ value: `α ${alpha.toFixed(2)}`, fill: '#F87171', fontSize: 10, position: 'right' }} />
        <ReferenceLine y={beta} stroke="#34D399" strokeDasharray="4 4" label={{ value: `β ${beta.toFixed(2)}`, fill: '#34D399', fontSize: 10, position: 'right' }} />
        {segments?.filter(s => s.start_index > 0).map(s => (
          <ReferenceLine key={s.id} x={s.start_index - 0.5} stroke={s.reason === 'goal_update' ? '#E2C9A6' : '#7FC8C2'} strokeDasharray="2 3"
            label={{ value: s.reason === 'goal_update' ? 'goal updated' : 'new segment', fill: '#94A3B8', fontSize: 9, position: 'insideTopLeft' }} />
        ))}
        {groundTruth != null && <ReferenceLine x={groundTruth} stroke="#E2E8F0" strokeWidth={1.5} label={{ value: 'true onset', fill: '#E2E8F0', fontSize: 10, position: 'top' }} />}
        {onset != null && <ReferenceLine x={onset} stroke="#F472B6" strokeWidth={2} label={{ value: 'detected', fill: '#F472B6', fontSize: 10, position: 'insideTopRight' }} />}
        <Area type="monotone" dataKey="p" stroke="none" fill="url(#pfill)" isAnimationActive={false} />
        <Line type="monotone" dataKey="p" stroke="#6CC3BC" strokeWidth={2.5} isAnimationActive={false}
          dot={(props: any) => { const { cx, cy, payload } = props; return <circle key={payload.index} cx={cx} cy={cy} r={payload.decision && payload.decision !== 'continue' ? 6 : 4} fill={STATE_COLOR[payload.state] || '#94A3B8'} stroke={payload.decision && payload.decision !== 'continue' ? '#fff' : '#0C1C1C'} strokeWidth={2} /> }} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}
