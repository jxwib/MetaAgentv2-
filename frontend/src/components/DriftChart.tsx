import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts'

const STATE_COLOR: Record<string, string> = { Aligned: '#1E6B47', Uncertain: '#E3A21A', Drift: '#D92D2D' }

export default function DriftChart({ steps, beta, alpha, onset, groundTruth, segments, interventions, height = 300, selected, onSelect }:
  { steps: any[]; beta: number; alpha: number; onset?: number | null; groundTruth?: number | null; segments?: any[]; interventions?: any[]; height?: number; selected?: number | null; onSelect?: (index: number) => void }) {
  const data = steps.map(s => ({ index: s.index, p: s.p_cal, raw: s.p_raw, state: s.state, name: s.action?.name || s.action?.type, decision: s.decision }))
  const maxX = Math.max(5, ...data.map(d => d.index))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 14, right: 44, left: -10, bottom: 0 }} style={onSelect ? { cursor: 'pointer' } : undefined}
        onClick={(e: any) => { if (onSelect && e && e.activeLabel != null) onSelect(Number(e.activeLabel)) }}>
        {selected != null && <ReferenceArea x1={selected - 0.4} x2={selected + 0.4} fill="#4E5B33" fillOpacity={0.12} ifOverflow="hidden" />}
        <defs>
          <linearGradient id="pfill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1A1A18" stopOpacity={0.10} />
            <stop offset="100%" stopColor="#1A1A18" stopOpacity={0} />
          </linearGradient>
        </defs>
        <ReferenceArea y1={0} y2={beta} fill="#1E6B47" fillOpacity={0.06} ifOverflow="hidden" />
        <ReferenceArea y1={beta} y2={alpha} fill="#E3A21A" fillOpacity={0.07} ifOverflow="hidden" />
        <ReferenceArea y1={alpha} y2={1} fill="#D92D2D" fillOpacity={0.05} ifOverflow="hidden" />
        <CartesianGrid stroke="#CFCCC3" strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="index" type="number" domain={[0, maxX]} allowDecimals={false} tick={{ fill: '#5F5E58', fontSize: 11 }} stroke="#84817A" label={{ value: 'step', position: 'insideBottomRight', offset: -2, fill: '#64748B', fontSize: 11 }} />
        <YAxis domain={[0, 1]} tick={{ fill: '#5F5E58', fontSize: 11 }} stroke="#84817A" />
        <Tooltip contentStyle={{ background: '#F6F5F1', border: '1px solid #CFCCC3', borderRadius: 0, fontSize: 12 }} labelStyle={{ color: '#1A1A18' }}
          formatter={(v: any, k: string) => [typeof v === 'number' ? v.toFixed(3) : v, k === 'p' ? 'calibrated p(drift)' : k]}
          labelFormatter={(l: any) => { const d = data.find(x => x.index === l); return `Step ${l} · ${d?.name ?? ''} · ${d?.state ?? ''}` }} />
        <ReferenceLine y={alpha} stroke="#D92D2D" strokeDasharray="4 4" label={{ value: `α ${alpha.toFixed(2)}`, fill: '#D92D2D', fontSize: 10, position: 'right' }} />
        <ReferenceLine y={beta} stroke="#1E6B47" strokeDasharray="4 4" label={{ value: `β ${beta.toFixed(2)}`, fill: '#1E6B47', fontSize: 10, position: 'right' }} />
        {segments?.filter(s => s.start_index > 0).map(s => (
          <ReferenceLine key={s.id} x={s.start_index - 0.5} stroke={s.reason === 'goal_update' ? '#4E5B33' : '#777670'} strokeDasharray="2 3"
            label={{ value: s.reason === 'goal_update' ? 'goal updated' : 'new segment', fill: '#5F5E58', fontSize: 9, position: 'insideTopLeft' }} />
        ))}
        {groundTruth != null && <ReferenceLine x={groundTruth} stroke="#1A1A18" strokeWidth={1.5} label={{ value: 'true onset', fill: '#1A1A18', fontSize: 10, position: 'top' }} />}
        {onset != null && <ReferenceLine x={onset} stroke="#D92D2D" strokeWidth={2} label={{ value: 'detected', fill: '#D92D2D', fontSize: 10, position: 'insideTopRight' }} />}
        <Area type="monotone" dataKey="p" stroke="none" fill="url(#pfill)" isAnimationActive={false} />
        <Line type="monotone" dataKey="p" stroke="#1A1A18" strokeWidth={1.5} isAnimationActive={false}
          dot={(props: any) => { const { cx, cy, payload } = props; return <circle key={payload.index} cx={cx} cy={cy} r={payload.decision && payload.decision !== 'continue' ? 6 : 4} fill={STATE_COLOR[payload.state] || '#5F5E58'} stroke={payload.decision && payload.decision !== 'continue' ? '#fff' : '#F6F5F1'} strokeWidth={2} /> }} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}
