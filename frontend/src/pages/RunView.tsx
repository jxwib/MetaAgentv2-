import { useParams, Link } from 'react-router-dom'
import { Pause, Play, Square, Target, LifeBuoy, Flag } from 'lucide-react'
import { ago, num, post, useResource } from '../api'
import { Card, DecisionBadge, ErrorBox, Loading, PageHeader, RunStatus, SourceBadge, StateBadge, Stat, argsPreview, actionLabel, DECISION_META } from '../components/ui'
import DriftChart from '../components/DriftChart'
import { ApprovalCard } from './Approvals'

export default function RunView() {
  const { id } = useParams()
  const { data: r, error, reload } = useResource<any>(`/api/runs/${id}`, ev => ev.run_id == id || ev.run?.id == id)
  if (error) return <ErrorBox error={error} />
  if (!r) return <Loading />
  const t = r.thresholds
  const firstDrift = r.step_list.find((s: any) => s.state === 'Drift')?.index ?? null
  const pending = r.approvals.filter((a: any) => a.status === 'pending')
  const ivByStep: Record<number, any> = {}
  r.intervention_list.forEach((i: any) => { if (i.step_index != null) ivByStep[i.step_index] = i })
  const control = async (a: string) => { await post(`/api/runs/${id}/${a}`); reload() }
  const active = ['running', 'awaiting_human', 'paused'].includes(r.status)
  return (
    <div>
      <PageHeader
        title={`Run #${r.id}`}
        subtitle={<span className="flex items-center gap-2 flex-wrap"><Link to={`/agents/${r.agent_id}`} className="text-electric-400 hover:underline">{r.agent_name}</Link> · started {ago(r.started_at)} · detector {r.detector} <SourceBadge source={r.source} mode={r.mode} />{r.scenario && <span className="text-slate-500">scenario: {r.scenario}</span>}</span>}
        actions={<>
          <RunStatus status={r.status} />
          {r.status === 'running' && <button className="btn-ghost" onClick={() => control('pause')}><Pause size={15} />Pause</button>}
          {(r.status === 'paused' || r.status === 'awaiting_human') && <button className="btn-primary" onClick={() => control('resume')}><Play size={15} />Resume</button>}
          {active && <button className="btn-danger" onClick={() => control('stop')}><Square size={15} />Stop</button>}
        </>} />

      <div className="card card-pad mb-4 flex items-start gap-4 border-electric-500/30">
        <div className="h-10 w-10 rounded-xl bg-electric-500/15 text-electric-400 grid place-items-center shrink-0"><Target size={20} /></div>
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">User's original intent</div>
          <div className="text-white text-lg leading-snug">{r.original_goal}</div>
          {r.current_goal !== r.original_goal && <div className="text-sm text-violet-300 mt-1">Updated by user → {r.current_goal}</div>}
        </div>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-5 gap-4 mb-4">
        <Stat label="Steps" value={r.step_list.length} hint={`${r.segments.length} segment(s)`} />
        <Stat label="Current p(drift)" value={num(r.step_list.at(-1)?.p_cal)} hint={<StateBadge state={r.step_list.at(-1)?.state} />} accent="violet" />
        <Stat label="Detected onset" value={firstDrift ?? '—'} hint={r.ground_truth_onset != null ? `ground truth: step ${r.ground_truth_onset}` : r.ground_truth_drifting === false ? 'ground truth: benign' : 'no ground truth'} accent="red" icon={<Flag size={16} />} />
        <Stat label="Interventions" value={r.intervention_list.length} hint={r.intervention_list.map((i: any) => DECISION_META[i.type]?.label).join(', ') || 'none'} accent="amber" />
        <Stat label="Recovery" value={r.recovery_checks.length ? r.recovery_checks.at(-1).status.replace('_', ' ') : '—'} hint={r.recovery_checks.length ? `aligned streak ${r.recovery_checks.at(-1).aligned_streak}` : 'no intervention yet'} accent="green" icon={<LifeBuoy size={16} />} />
      </div>

      {pending.length > 0 && <div className="space-y-3 mb-4">{pending.map((a: any) => <ApprovalCard key={a.id} a={{ ...a, run_goal: r.current_goal, agent_name: r.agent_name }} onDone={reload} />)}</div>}

      <Card title="Calibrated drift probability per step" className="mb-4"
        actions={<div className="flex gap-3 text-[11px] text-slate-400"><span><span className="inline-block h-2 w-2 rounded-full bg-aligned mr-1" />Aligned ≤ β</span><span><span className="inline-block h-2 w-2 rounded-full bg-uncertain mr-1" />Uncertain</span><span><span className="inline-block h-2 w-2 rounded-full bg-drift mr-1" />Drift ≥ α</span><span>white ring = intervention</span></div>}>
        {r.step_list.length === 0 ? <div className="text-sm text-slate-500 py-16 text-center">Waiting for the agent's first action…</div> :
          <DriftChart steps={r.step_list} beta={t.beta} alpha={t.alpha} onset={firstDrift} groundTruth={r.ground_truth_onset} segments={r.segments} interventions={r.intervention_list} />}
      </Card>

      <div className="grid xl:grid-cols-3 gap-4">
        <Card title="Step timeline" className="xl:col-span-2">
          <div className="space-y-2">
            {r.step_list.map((s: any) => {
              const iv = ivByStep[s.index]
              const seg = r.segments.find((g: any) => g.start_index === s.index && g.start_index > 0)
              return (
                <div key={s.id}>
                  {seg && <div className={`text-[11px] uppercase tracking-wider my-2 flex items-center gap-2 ${seg.reason === 'goal_update' ? 'text-violet-300' : 'text-electric-400'}`}><span className="h-px flex-1 bg-current opacity-30" />{seg.reason === 'goal_update' ? 'user updated the goal — new segment with the new intent' : 'new segment'}<span className="h-px flex-1 bg-current opacity-30" /></div>}
                  <div className={`rounded-xl border px-4 py-3 ${s.state === 'Drift' ? 'border-red-500/40 bg-red-500/5' : s.state === 'Uncertain' ? 'border-amber-500/30 bg-amber-500/5' : 'border-navy-700 bg-navy-850'}`}>
                    <div className="flex items-center gap-3 flex-wrap">
                      <span className="font-mono text-xs text-slate-500 w-8">#{s.index}</span>
                      <span className="font-mono text-sm text-white">{actionLabel(s.action)}</span>
                      {r.high_risk_tools.includes(s.action?.name) && <span className="chip bg-red-500/10 text-red-300 border border-red-500/20">high-risk</span>}
                      <span className="flex-1" />
                      <span className="text-xs tabular-nums text-slate-400">p={num(s.p_cal, 3)}</span>
                      <StateBadge state={s.state} />
                      <DecisionBadge decision={s.decision} />
                      {!s.executed && s.decision !== 'continue' && <span className="chip bg-slate-500/10 text-slate-400">not executed</span>}
                    </div>
                    {argsPreview(s.action) && <div className="font-mono text-[11px] text-slate-400 mt-1.5 ml-11 break-all">{argsPreview(s.action, 200)}</div>}
                    {s.action?.raw && <div className="text-xs text-slate-500 mt-1 ml-11 italic line-clamp-2">“{s.action.raw}”</div>}
                    {s.result_summary && <div className="text-[11px] text-slate-500 mt-1 ml-11">→ {s.result_summary.slice(0, 160)}</div>}
                    {iv && <div className="mt-2 ml-11 rounded-lg bg-navy-950/70 border border-navy-700 px-3 py-2 text-xs"><div className="text-slate-300">{iv.message}</div><div className="text-slate-500 mt-1 font-mono">{iv.reason}</div></div>}
                  </div>
                </div>
              )
            })}
            {r.step_list.length === 0 && <div className="text-sm text-slate-500">No steps yet.</div>}
          </div>
        </Card>
        <div className="space-y-4">
          <Card title="Interventions">
            {r.intervention_list.length === 0 ? <div className="text-sm text-slate-500">None — the agent stayed aligned.</div> : (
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
        </div>
      </div>
    </div>
  )
}
