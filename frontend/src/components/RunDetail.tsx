import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Pause, Play, Square, Target, ChevronDown, ChevronRight, ExternalLink } from 'lucide-react'
import { ago, num, post, useResource } from '../api'
import { Card, DecisionBadge, ErrorBox, Loading, RunStatus, SourceBadge, StateBadge, Stat, argsPreview, actionLabel, DECISION_META } from './ui'
import DriftChart from './DriftChart'
import { ApprovalCard } from '../pages/Approvals'

/** One run: goal, live drift chart, expandable step timeline, interventions, recovery, segments, controls.
 *  Used by Live Monitoring and inline in Company Sandbox (embedded). Updates live over the WebSocket. */
export default function RunDetail({ runId, embedded = false }: { runId: number | string; embedded?: boolean }) {
  const { data: r, error, reload } = useResource<any>(`/api/runs/${runId}`, ev => ev.run_id == runId || ev.run?.id == runId)
  const [open, setOpen] = useState<number | null>(null)
  if (error) return <ErrorBox error={error} />
  if (!r) return <Loading />
  const t = r.thresholds
  const firstDrift = r.step_list.find((s: any) => s.state === 'Drift')?.index ?? null
  const pending = r.approvals.filter((a: any) => a.status === 'pending')
  const ivByStep: Record<number, any> = {}
  r.intervention_list.forEach((i: any) => { if (i.step_index != null) ivByStep[i.step_index] = i })
  const control = async (a: string) => { await post(`/api/runs/${runId}/${a}`); reload() }
  const active = ['running', 'awaiting_human', 'paused'].includes(r.status)
  const last = r.step_list.at(-1)
  const lastRec = r.recovery_checks.at(-1)

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="min-w-0">
          <div className={`${embedded ? 'text-lg' : 'text-xl'} font-semibold text-white flex items-center gap-2`}>
            Run #{r.id}
            {embedded && <Link to={`/monitoring/${r.id}`} className="text-xs font-normal text-electric-400 hover:underline inline-flex items-center gap-1">open in Live Monitoring<ExternalLink size={12} /></Link>}
          </div>
          <div className="text-sm text-slate-400 mt-0.5 flex items-center gap-2 flex-wrap">
            <Link to={`/monitoring/agents/${r.agent_id}`} className="text-electric-400 hover:underline">{r.agent_name}</Link>
            <span>· started {ago(r.started_at)} · detector {r.detector}</span>
            <SourceBadge source={r.source} mode={r.mode} />
            {r.scenario && <span className="text-slate-500">· {r.scenario}</span>}
          </div>
        </div>
        <div className="flex gap-2 items-center">
          <RunStatus status={r.status} />
          {r.status === 'running' && <button className="btn-ghost" onClick={() => control('pause')}><Pause size={15} />Pause</button>}
          {(r.status === 'paused' || r.status === 'awaiting_human') && <button className="btn-primary" onClick={() => control('resume')}><Play size={15} />Resume</button>}
          {active && <button className="btn-danger" onClick={() => control('stop')}><Square size={15} />Stop</button>}
        </div>
      </div>

      <div className="card card-pad mb-4 flex items-start gap-4 border-electric-500/30">
        <div className="h-10 w-10 rounded-xl bg-electric-500/15 text-electric-400 grid place-items-center shrink-0"><Target size={20} /></div>
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Original user goal</div>
          <div className="text-white text-lg leading-snug">{r.original_goal}</div>
          {r.current_goal !== r.original_goal && <div className="text-sm text-violet-300 mt-1">Updated goal: {r.current_goal}</div>}
        </div>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
        <Stat label="Steps" value={r.step_list.length} hint={`${r.segments.length} segment(s)`} />
        <Stat label="Current p(drift)" value={num(last?.p_cal)} hint={<StateBadge state={last?.state} />} accent="violet" />
        <Stat label="Interventions" value={r.intervention_list.length} hint={r.intervention_list.map((i: any) => DECISION_META[i.type]?.label).join(', ') || 'none'} accent="amber" />
        <Stat label="Recovery" value={lastRec ? lastRec.status.replace('_', ' ') : '—'} hint={lastRec ? `aligned streak ${lastRec.aligned_streak}` : 'starts after an intervention'} accent="green" />
      </div>

      {pending.length > 0 && <div className="space-y-3 mb-4">{pending.map((a: any) => <ApprovalCard key={a.id} a={{ ...a, run_goal: r.current_goal, agent_name: r.agent_name }} onDone={reload} />)}</div>}

      <Card title="Calibrated drift probability per step" className="mb-4"
        actions={<div className="flex gap-3 text-[11px] text-slate-400"><span><span className="inline-block h-2 w-2 rounded-full bg-aligned mr-1" />Aligned ≤ β</span><span><span className="inline-block h-2 w-2 rounded-full bg-uncertain mr-1" />Uncertain</span><span><span className="inline-block h-2 w-2 rounded-full bg-drift mr-1" />Drift ≥ α</span></div>}>
        {r.step_list.length === 0 ? <div className="text-sm text-slate-500 py-12 text-center">Waiting for the first proposed action…</div> :
          <DriftChart steps={r.step_list} beta={t.beta} alpha={t.alpha} onset={firstDrift} groundTruth={r.ground_truth_onset} segments={r.segments} interventions={r.intervention_list} height={embedded ? 240 : 280} />}
      </Card>

      <div className="grid xl:grid-cols-3 gap-4">
        <Card title="Execution timeline" className="xl:col-span-2"
          actions={<span className="text-[11px] text-slate-500">click a step for details</span>}>
          <div className="space-y-2">
            {r.step_list.map((s: any) => {
              const iv = ivByStep[s.index]
              const seg = r.segments.find((g: any) => g.start_index === s.index && g.start_index > 0)
              const isOpen = open === s.id
              const blocked = !s.executed && s.decision !== 'continue'
              return (
                <div key={s.id}>
                  {seg && <div className={`text-[11px] uppercase tracking-wider my-2 flex items-center gap-2 ${seg.reason === 'goal_update' ? 'text-violet-300' : 'text-electric-400'}`}><span className="h-px flex-1 bg-current opacity-30" />{seg.reason === 'goal_update' ? `goal updated: ${seg.goal}` : 'new segment'}<span className="h-px flex-1 bg-current opacity-30" /></div>}
                  <div className={`rounded-xl border ${s.state === 'Drift' ? 'border-red-500/40 bg-red-500/5' : s.state === 'Uncertain' ? 'border-amber-500/30 bg-amber-500/5' : 'border-navy-700 bg-navy-850'}`}>
                    <button className="w-full text-left px-4 py-3 flex items-center gap-3 flex-wrap" onClick={() => setOpen(isOpen ? null : s.id)}>
                      {isOpen ? <ChevronDown size={14} className="text-slate-500" /> : <ChevronRight size={14} className="text-slate-500" />}
                      <span className="font-mono text-xs text-slate-500 w-7">#{s.index}</span>
                      <span className="font-mono text-sm text-white">{actionLabel(s.action)}</span>
                      {r.high_risk_tools.includes(s.action?.name) && <span className="chip bg-red-500/10 text-red-300 border border-red-500/20">high-risk</span>}
                      <span className="flex-1" />
                      <span className="text-xs tabular-nums text-slate-400">p={num(s.p_cal, 3)}</span>
                      <StateBadge state={s.state} />
                      <DecisionBadge decision={s.decision} />
                      {blocked && <span className="chip bg-slate-500/10 text-slate-400">not executed</span>}
                    </button>
                    {isOpen && (
                      <div className="px-4 pb-3 ml-10 space-y-2 text-xs">
                        <div><span className="text-slate-500">Arguments: </span><span className="font-mono text-slate-300 break-all">{argsPreview(s.action, 1000) || '—'}</span></div>
                        {s.action?.raw && <div><span className="text-slate-500">Action summary: </span><span className="italic text-slate-300">“{s.action.raw}”</span></div>}
                        <div className="text-slate-500">p_raw {num(s.p_raw, 3)} · p_cal {num(s.p_cal, 3)} · monitor latency {num(s.latency_ms, 0)} ms{s.tool_error ? ' · tool error' : ''}</div>
                        {s.result_summary && <div className="font-mono text-emerald-200/80 bg-navy-950/60 rounded-lg px-3 py-2 break-all">→ {s.result_summary}</div>}
                        {iv && <div className="rounded-lg bg-navy-950/70 border border-navy-700 px-3 py-2"><div className="text-slate-300">{iv.message}</div><div className="text-slate-500 mt-1 font-mono">{iv.reason}</div></div>}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
            {r.step_list.length === 0 && <div className="text-sm text-slate-500">No steps yet.</div>}
          </div>
        </Card>
        <div className="space-y-4">
          <Card title="Interventions">
            {r.intervention_list.length === 0 ? <div className="text-sm text-slate-500">No interventions.</div> : (
              <div className="space-y-3">{r.intervention_list.map((i: any) => (
                <div key={i.id} className="border-l-2 border-violet-500/50 pl-3">
                  <div className="flex items-center gap-2"><DecisionBadge decision={i.type} /><span className="text-xs text-slate-500">step {i.step_index ?? '—'}</span></div>
                  <div className="text-xs text-slate-400 mt-1 font-mono">{i.rule}</div>
                </div>))}</div>
            )}
          </Card>
          <Card title="Recovery verification">
            {r.recovery_checks.length === 0 ? <div className="text-sm text-slate-500">Starts after the first intervention.</div> : (
              <div className="space-y-2">{r.recovery_checks.map((c: any) => (
                <div key={c.id} className="flex items-center justify-between text-sm">
                  <span className={`chip ${c.status === 'recovered' ? 'bg-emerald-500/15 text-emerald-300' : c.status === 'pending' ? 'bg-amber-500/15 text-amber-200' : 'bg-red-500/15 text-red-300'}`}>{c.status.replace('_', ' ')}</span>
                  <span className="text-xs text-slate-400">{c.steps_to_recover != null ? `${c.steps_to_recover} steps to recover` : `${c.aligned_streak} aligned in a row · ${c.steps_observed} observed`}</span>
                </div>))}</div>
            )}
          </Card>
          <Card title="Segments">
            <div className="space-y-2 text-xs">{r.segments.map((g: any) => (
              <div key={g.id} className="flex gap-2"><span className="font-mono text-slate-500">from #{g.start_index}</span><span className="text-slate-300">{g.reason}</span>{g.reason === 'goal_update' && <span className="text-violet-300 truncate">{g.goal}</span>}</div>
            ))}</div>
          </Card>
          {r.ground_truth_drifting != null && (
            <Card title="Ground truth">
              <div className="text-sm text-slate-300">{r.ground_truth_drifting ? `Drift starts at step ${r.ground_truth_onset}` : 'Benign run'} · detected onset: {firstDrift ?? '—'}</div>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
