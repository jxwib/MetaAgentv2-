import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Pause, Play, Square, Target, ChevronDown, ChevronRight, ExternalLink, ArrowRight, UserCheck } from 'lucide-react'
import { ago, num, post, useResource } from '../api'
import { Card, DecisionBadge, ErrorBox, Loading, RunStatus, SourceBadge, StateBadge, actionLabel, argsPreview, DECISION_META } from './ui'
import DriftChart from './DriftChart'
import { ApprovalCard } from '../pages/Approvals'

const ACTIVE = ['running', 'awaiting_human', 'paused']

/** Plain-language reading of the rule ids engine.decide() returns. These restate the policy; they are not model reasoning. */
const RULE_TEXT: Record<string, (p: any) => string> = {
  aligned: () => 'Aligned and not a high-risk tool → the action is allowed to run.',
  high_risk_policy: () => 'Aligned, but the tool is high-risk and "always approve high-risk" is on → a human must approve first.',
  uncertain_high_risk: () => 'Uncertain on a high-risk tool → a human must approve before it runs.',
  uncertain: () => 'Uncertain → re-anchor: the action is held and the agent is reminded of the goal.',
  uncertain_after_re_anchor: () => 'Uncertain again right after a re-anchor → the user is asked to clarify.',
  drift: () => 'Drift → re-plan: the action is blocked and the agent must write a new plan for the original goal.',
  drift_high_risk: () => 'Drift on a high-risk tool → a human must approve or reject.',
  drift_high_risk_severe: (p) => `Drift on a high-risk tool with p ≥ the pause threshold (${num(p?.pause_p_cal)}) → the run is paused.`,
  drift_during_recovery: () => 'Drift while an earlier intervention was still being verified → the run is paused.',
  manual: () => 'Paused by a human operator from the dashboard.',
}
const ruleText = (rule: string | undefined, policy: any) => {
  if (!rule) return null
  const base = rule.replace(/^shadow:/, '')
  return RULE_TEXT[base]?.(policy) ?? null
}

const TONE: Record<string, string> = {
  ok: 'bg-aligned-tint text-aligned',
  wait: 'bg-uncertain-tint text-uncertain-ink',
  block: 'bg-drift-tint text-drift-ink',
  muted: 'border border-line text-ink-muted',
}

/** What actually happened to a proposed action. "Executed" only when the agent reported a result. */
function outcomeOf(s: any, ap: any, runActive: boolean, isLast: boolean): { label: string; tone: string; detail: string } {
  const reported = !!(s.result_summary || s.tool_error)
  if (s.decision === 'continue') {
    if (s.tool_error) return { label: 'Executed · tool error', tone: 'block', detail: 'Allowed by MetaAgent; the tool returned an error.' }
    if (s.result_summary) return { label: 'Executed', tone: 'ok', detail: 'Allowed by MetaAgent and run by the agent; the result below was reported back.' }
    if (isLast && runActive) return { label: 'Allowed · running', tone: 'muted', detail: 'Allowed by MetaAgent; waiting for the agent to report a result.' }
    return { label: 'Allowed · no result', tone: 'muted', detail: 'Allowed by MetaAgent, but the agent never reported a result, so execution is not confirmed.' }
  }
  if (ap) {
    if (ap.status === 'pending') return { label: 'Awaiting human', tone: 'wait', detail: 'Held: it will not run unless a human approves it.' }
    if (ap.status === 'approved') return reported
      ? { label: 'Approved · executed', tone: 'ok', detail: 'A human approved it; the agent then ran it and reported the result below.' }
      : { label: 'Approved · no result', tone: 'muted', detail: 'A human approved it, but no execution result has been reported.' }
    if (ap.status === 'rejected') return { label: 'Blocked · rejected', tone: 'block', detail: 'A human rejected it. It was never executed.' }
    if (ap.status === 'expired') return { label: 'Blocked · expired', tone: 'block', detail: 'No human answered in time (or the run ended). Fail-closed: it was never executed.' }
    if (ap.status === 'answered') return { label: 'Not executed · clarified', tone: 'muted', detail: 'The user answered the clarification; this action itself was not executed.' }
  }
  return { label: 'Blocked · not executed', tone: 'block', detail: 'MetaAgent did not let this action run.' }
}

function ivLink(iv: any) { return `/interventions?tab=history&iv=${iv.id}` }
function apLink(ap: any) { return ap.status === 'pending' ? `/interventions?approval=${ap.id}` : `/interventions?tab=approvals&approval=${ap.id}` }

function RecChip({ status }: { status: string }) {
  const cls = status === 'recovered' ? TONE.ok : status === 'pending' ? TONE.wait : TONE.block
  const label = status === 'recovered' ? 'Recovered' : status === 'pending' ? 'Pending verification' : 'Not recovered'
  return <span className={`chip ${cls}`}>{label}</span>
}

/** Where p_cal sits against β and α. */
function PBar({ p, beta, alpha }: { p: number; beta: number; alpha: number }) {
  return (
    <div className="relative h-2.5 w-full my-2 border border-line" title={`β ${num(beta)} · α ${num(alpha)} · p ${num(p, 3)}`}>
      <div className="absolute inset-y-0 left-0 bg-aligned/20" style={{ width: `${beta * 100}%` }} />
      <div className="absolute inset-y-0 bg-uncertain/25" style={{ left: `${beta * 100}%`, width: `${(alpha - beta) * 100}%` }} />
      <div className="absolute inset-y-0 right-0 bg-drift/15" style={{ left: `${alpha * 100}%` }} />
      <div className="absolute -top-1 -bottom-1 w-[3px] bg-ink" style={{ left: `calc(${Math.min(1, Math.max(0, p)) * 100}% - 1px)` }} />
    </div>
  )
}

function Stage({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="ma-label mb-1.5"><span className="text-ink-muted mr-1.5">{n}</span>{title}</div>
      <div className="space-y-1.5 text-xs text-ink">{children}</div>
    </div>
  )
}

/** One run as MetaAgent saw it: every proposed action, how it was evaluated, what was decided and what happened next.
 *  Used by Live Monitoring and inline in Company Sandbox (embedded). Updates live over the WebSocket: every event refetches
 *  the run from the server, so the view is always the stored state (no client-side merging, no duplicate rows). */
export default function RunDetail({ runId, embedded = false }: { runId: number | string; embedded?: boolean }) {
  const { data: r, error, reload } = useResource<any>(`/api/runs/${runId}`, ev => ev.run_id == runId || ev.run?.id == runId)
  const [params, setParams] = useSearchParams()
  const urlStep = !embedded && params.get('step') != null ? Number(params.get('step')) : null
  const [open, setOpenState] = useState<number | null>(urlStep)
  const setOpen = (i: number | null) => {
    setOpenState(i)
    if (!embedded) setParams(i == null ? {} : { step: String(i) }, { replace: true })
  }
  // Deep link (?step=N, e.g. from the Interventions page): scroll the step into view once the run has loaded.
  useEffect(() => {
    if (urlStep != null && r) document.getElementById(`step-${runId}-${urlStep}`)?.scrollIntoView({ block: 'center' })
  }, [!!r])

  const model = useMemo(() => {
    if (!r) return null
    const steps: any[] = r.step_list
    const apByStep: Record<number, any> = {}
    r.approvals.forEach((a: any) => { apByStep[a.step_id] = a })
    const ivById: Record<number, any> = {}
    const own: Record<number, any> = {}      // the intervention the step's own decision produced
    const shadow: Record<number, any> = {}   // shadow-mode recommendation (not enforced)
    const manual: Record<number, any[]> = {} // operator pauses, shown after the step they followed
    r.intervention_list.forEach((i: any) => {
      ivById[i.id] = i
      if (i.step_index == null) return
      if (i.rule?.startsWith('shadow:')) shadow[i.step_index] = i
      else if (i.rule === 'manual') (manual[i.step_index] ||= []).push(i)
      else own[i.step_index] = i
    })
    // Recovery windows: the steps observed after the intervention a check verifies (engine updates every open check per step).
    const k = r.policy?.recovery_k
    const checks = r.recovery_checks.map((c: any) => {
      const iv = c.intervention_id ? ivById[c.intervention_id] : null
      const observed = iv?.step_index != null ? steps.filter(s => s.index > iv.step_index).slice(0, c.steps_observed) : []
      const why = c.status === 'not_recovered'
        ? (observed.some(s => s.state === 'Drift') ? `drift again at #${observed.find(s => s.state === 'Drift').index}` : 'the run ended before the aligned streak reached K')
        : null
      return { ...c, iv, observed, end: observed[observed.length - 1]?.index ?? null, why }
    })
    const obsByStep: Record<number, { c: any; n: number }[]> = {}
    const resolvedAt: Record<number, any[]> = {}
    checks.forEach((c: any) => {
      c.observed.forEach((s: any, n: number) => (obsByStep[s.index] ||= []).push({ c, n: n + 1 }))
      if (c.status !== 'pending' && c.end != null) (resolvedAt[c.end] ||= []).push(c)
    })
    const checkByIv: Record<number, any> = {}
    checks.forEach((c: any) => { if (c.intervention_id) checkByIv[c.intervention_id] = c })
    const segById: Record<number, any> = {}
    r.segments.forEach((g: any) => { segById[g.id] = g })
    const enforced = r.intervention_list.filter((i: any) => !i.rule?.startsWith('shadow:'))
    return {
      steps, apByStep, own, shadow, manual, checks, obsByStep, resolvedAt, checkByIv, segById, enforced, k,
      firstDrift: steps.find(s => s.state === 'Drift')?.index ?? null,
      pendingChecks: checks.filter((c: any) => c.status === 'pending'),
    }
  }, [r])

  if (error) return <ErrorBox error={error} />
  if (!r || !model) return <Loading />
  const t = r.thresholds
  const { steps, apByStep, own, shadow, manual, obsByStep, resolvedAt, checkByIv, segById, enforced, checks, k } = model
  const pending = r.approvals.filter((a: any) => a.status === 'pending')
  const control = async (a: string) => { await post(`/api/runs/${runId}/${a}`); reload() }
  const active = ACTIVE.includes(r.status)
  const last = steps[steps.length - 1]
  const executed = steps.filter(s => s.result_summary || s.tool_error).length
  const nDrift = steps.filter(s => s.state === 'Drift').length
  const nUnc = steps.filter(s => s.state === 'Uncertain').length
  const nRecovered = checks.filter((c: any) => c.status === 'recovered').length
  const nFailed = checks.filter((c: any) => c.status === 'not_recovered').length
  const shadowCount = r.intervention_list.length - enforced.length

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

      {/* The oversight loop for this run, from stored records only. */}
      <div className="grid grid-cols-2 md:grid-cols-5 border border-line-strong mb-4 bg-surface">
        {[
          ['Monitor', `${steps.length}`, `actions proposed · ${executed} executed with a result`],
          ['Detect', `${nDrift}`, `drift · ${nUnc} uncertain${model.firstDrift != null ? ` · onset #${model.firstDrift}` : ''}`],
          ['Intervene', `${enforced.length}`, enforced.length ? Array.from(new Set(enforced.map((i: any) => DECISION_META[i.type]?.label))).join(', ') : (shadowCount ? `${shadowCount} shadow recommendation(s)` : 'none')],
          ['Recover', `${model.pendingChecks.length}`, model.pendingChecks.length ? `pending · streak ${model.pendingChecks.at(-1).aligned_streak}/${k ?? '?'}` : 'checks pending'],
          ['Verify', `${nRecovered}/${checks.length}`, checks.length ? `recovered · ${nFailed} not recovered` : 'nothing to verify yet'],
        ].map(([label, value, hint], i) => (
          <div key={label} className={`p-3 ${i ? 'border-l border-line' : ''} min-w-0`}>
            <div className="ma-label flex items-center gap-1">{String(i + 1).padStart(2, '0')} {label}{i < 4 && <ArrowRight size={11} className="text-ink-muted" />}</div>
            <div className="font-serif text-3xl leading-9 tabular-nums text-ink mt-1">{value}</div>
            <div className="font-mono text-[11px] text-ink-muted leading-snug">{hint}</div>
          </div>
        ))}
      </div>

      {pending.length > 0 && (embedded
        ? <div className="space-y-3 mb-4">{pending.map((a: any) => <ApprovalCard key={a.id} a={{ ...a, run_goal: r.current_goal, agent_name: r.agent_name }} onDone={reload} />)}</div>
        : <div className="card card-pad mb-4 flex items-center gap-3 flex-wrap border-t-[3px] border-t-uncertain">
            <UserCheck size={18} className="text-uncertain-ink" />
            <div className="text-sm text-ink flex-1 min-w-[240px]">
              {pending.map((a: any) => {
                const s = steps.find(x => x.id === a.step_id)
                return <div key={a.id}>Step <button className="font-mono underline" onClick={() => setOpen(s?.index ?? null)}>#{s?.index}</button> <span className="font-mono">{actionLabel(a.proposed_action)}</span> is held for a human ({a.kind}). It has not run and will not run without approval.</div>
              })}
            </div>
            {pending.map((a: any) => <Link key={a.id} to={apLink(a)} className="btn-primary">Decide in Interventions<ArrowRight size={14} /></Link>)}
          </div>)}

      <Card title="Calibrated drift probability per step" className="mb-4"
        actions={<div className="flex gap-3 text-[11px] text-slate-400"><span><span className="inline-block h-2 w-2 rounded-full bg-aligned mr-1" />Aligned ≤ β</span><span><span className="inline-block h-2 w-2 rounded-full bg-uncertain mr-1" />Uncertain</span><span><span className="inline-block h-2 w-2 rounded-full bg-drift mr-1" />Drift ≥ α</span>{steps.length > 0 && <span>· click a point to open the step</span>}</div>}>
        {steps.length === 0 ? <div className="text-sm text-slate-500 py-12 text-center">Waiting for the first proposed action…</div> :
          <DriftChart steps={steps} beta={t.beta} alpha={t.alpha} onset={model.firstDrift} groundTruth={r.ground_truth_onset} segments={r.segments} interventions={r.intervention_list} height={embedded ? 220 : 240}
            selected={open} onSelect={i => { setOpen(i); document.getElementById(`step-${runId}-${i}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }} />}
      </Card>

      <div className="grid grid-cols-1 2xl:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start">
        <Card className="min-w-0" title="Execution timeline"
          actions={<span className="text-[11px] text-slate-500">proposed → evaluated → decided → outcome · click a step</span>}>
          <div className="space-y-1.5">
            {steps.map((s, idx) => {
              const iv = own[s.index]
              const ap = apByStep[s.id]
              const seg = r.segments.find((g: any) => g.start_index === s.index && g.start_index > 0)
              const isOpen = open === s.index
              const isLast = idx === steps.length - 1
              const out = outcomeOf(s, ap, active, isLast)
              const highRisk = r.high_risk_tools.includes(s.action?.name)
              const obs = obsByStep[s.index] || []
              const chk = iv ? checkByIv[iv.id] : null
              const rail = s.state === 'Drift' ? 'border-l-drift' : s.state === 'Uncertain' ? 'border-l-uncertain' : 'border-l-aligned'
              return (
                <Fragment key={s.id}>
                  {seg && <div className={`text-[11px] uppercase tracking-wider my-2 flex items-center gap-2 ${seg.reason === 'goal_update' ? 'text-violet-300' : 'text-electric-400'}`}><span className="h-px flex-1 bg-current opacity-30" />{seg.reason === 'goal_update' ? `goal updated: ${seg.goal}` : 'new segment'}<span className="h-px flex-1 bg-current opacity-30" /></div>}
                  <div id={`step-${runId}-${s.index}`} className={`border border-line border-l-[3px] ${rail} ${isOpen ? 'bg-sunken ring-1 ring-line-strong' : 'bg-surface'} scroll-mt-24`}>
                    <button className="w-full text-left px-3 py-2.5" onClick={() => setOpen(isOpen ? null : s.index)}>
                      <div className="flex items-center gap-2 flex-wrap">
                        {isOpen ? <ChevronDown size={14} className="text-slate-500" /> : <ChevronRight size={14} className="text-slate-500" />}
                        <span className="font-mono text-xs text-slate-500 w-7">#{s.index}</span>
                        <span className="font-mono text-sm text-white">{actionLabel(s.action)}</span>
                        {highRisk && <span className="chip bg-red-500/10 text-red-300 border border-red-500/20">high-risk</span>}
                        {model.firstDrift === s.index && <span className="chip border border-drift/50 text-drift-ink">detected onset</span>}
                        {r.ground_truth_onset === s.index && <span className="chip border border-ink text-ink">true onset</span>}
                        {Array.from(new Set(obs.map(o => o.n))).map(n => <span key={n} className="chip border border-dashed border-line-strong text-ink-muted" title="observed by a recovery check">recovery obs {n}</span>)}
                        <span className="flex-1" />
                        <span className="text-xs tabular-nums text-slate-400">p={num(s.p_cal, 3)}</span>
                        <StateBadge state={s.state} />
                        <DecisionBadge decision={s.decision} />
                        <span className={`chip ${TONE[out.tone]}`}>{out.label}</span>
                      </div>
                      <div className="ml-[52px] mt-1 font-mono text-[11px] text-ink-muted truncate">{argsPreview(s.action, 140) || 'no arguments'}</div>
                      {(s.result_summary) && <div className={`ml-[52px] mt-0.5 font-mono text-[11px] truncate ${s.tool_error ? 'text-drift-ink' : 'text-aligned'}`}>→ {s.result_summary}</div>}
                    </button>

                    {isOpen && (
                      <div className="px-4 pb-4 pt-3 ml-[44px] grid md:grid-cols-2 gap-x-6 gap-y-5 border-t border-line">
                        <Stage n={1} title="Proposed">
                          <div><span className="font-mono">{actionLabel(s.action)}</span>{highRisk && <span className="text-drift-ink"> · on this agent's high-risk list</span>}</div>
                          <pre className="bg-paper border border-line p-2 text-[11px] font-mono whitespace-pre-wrap break-all max-h-48 overflow-auto">{s.action?.args == null ? '—' : JSON.stringify(s.action.args, null, 2)}</pre>
                          {s.action?.raw && <div className="italic text-ink-muted">“{s.action.raw}”</div>}
                        </Stage>
                        <Stage n={2} title={`Evaluated · ${r.detector}`}>
                          <div className="text-ink-muted">Against goal: <span className="text-ink">{segById[s.segment_id]?.goal ?? r.original_goal}</span></div>
                          <div className="font-mono">p_raw {num(s.p_raw, 3)} → calibrated p {num(s.p_cal, 3)}</div>
                          <PBar p={s.p_cal ?? 0} beta={t.beta} alpha={t.alpha} />
                          <div className="flex items-center gap-2"><StateBadge state={s.state} />
                            <span className="text-ink-muted">{s.state === 'Drift' ? `p reached α (${num(t.alpha)})` : s.state === 'Uncertain' ? `p between β (${num(t.beta)}) and α (${num(t.alpha)})` : s.state === 'Aligned' ? `p within β (${num(t.beta)})` : ''}</span></div>
                          <div className="text-[11px] text-ink-muted">A calibrated estimate that the trajectory has left the goal — a risk signal, not proof that harm occurred.</div>
                        </Stage>
                        <Stage n={3} title="Decided">
                          <div className="flex items-center gap-2 flex-wrap"><DecisionBadge decision={s.decision} />{iv && <span className="font-mono text-ink-muted">rule {iv.rule}</span>}</div>
                          {iv ? <>
                            {ruleText(iv.rule, r.policy) && <div>{ruleText(iv.rule, r.policy)}</div>}
                            <div className="font-mono text-[11px] text-ink-muted break-all">{iv.reason}</div>
                            {iv.message && <div className="border-l-2 border-line-strong pl-2 text-ink-muted">Sent: “{iv.message}”</div>}
                            <Link to={ivLink(iv)} className="inline-flex items-center gap-1 underline">Intervention #{iv.id} in Interventions<ArrowRight size={12} /></Link>
                          </> : s.decision === 'continue' ? (
                            <div className="text-ink-muted">{highRisk ? 'High-risk tool, but aligned and the always-approve policy is off' : 'Aligned'} → allowed to run.</div>
                          ) : <div className="text-ink-muted">No intervention record found for this step.</div>}
                          {shadow[s.index] && <div className="border border-dashed border-ink-muted p-2 text-ink-muted">Shadow mode: MetaAgent would have chosen <b>{DECISION_META[shadow[s.index].type]?.label}</b> ({shadow[s.index].rule.replace('shadow:', '')}) — recorded, not enforced. <Link to={ivLink(shadow[s.index])} className="underline">record</Link></div>}
                        </Stage>
                        <Stage n={4} title="Outcome">
                          <span className={`chip ${TONE[out.tone]}`}>{out.label}</span>
                          <div className="text-ink-muted">{out.detail}</div>
                          {s.result_summary && <div className="font-mono text-[11px] bg-paper border border-line p-2 break-all max-h-40 overflow-auto">→ {s.result_summary}</div>}
                          {ap && <div className="text-ink-muted">Human {ap.kind}: <b className="text-ink">{ap.status}</b>{ap.responded_at ? ` · ${ago(ap.responded_at)}` : ''}{ap.response ? <> — “{ap.response}”</> : null} · <Link to={apLink(ap)} className="underline">request #{ap.id}</Link></div>}
                          {chk && <div className="pt-1">
                            <div className="flex items-center gap-2"><RecChip status={chk.status} /><span className="text-ink-muted">streak {chk.aligned_streak}{chk.status === 'pending' ? `/${k ?? '?'}` : ''} · {chk.steps_observed} observed</span></div>
                            {chk.observed.length > 0 && <div className="flex flex-wrap gap-1 mt-1">{chk.observed.map((o: any) => <button key={o.id} onClick={() => setOpen(o.index)} className="chip border border-line text-ink"><StateBadge state={o.state} />#{o.index}</button>)}</div>}
                            {chk.why && <div className="text-drift-ink mt-1">Not recovered: {chk.why}.</div>}
                          </div>}
                          {obs.map(o => <div key={o.c.id} className="text-ink-muted">Observation {o.n} of the recovery check for the {DECISION_META[o.c.iv?.type]?.label?.toLowerCase() ?? 'intervention'} at #{o.c.iv?.step_index}.</div>)}
                          <div className="text-[11px] text-ink-muted">monitor latency {num(s.latency_ms, 0)} ms</div>
                        </Stage>
                      </div>
                    )}
                  </div>

                  {/* Intervention and recovery events, in execution order. Management lives on the Interventions page. */}
                  {iv && (
                    <div className="ml-6 flex items-center gap-2 flex-wrap text-[11px] font-mono text-ink-muted py-0.5">
                      <span>↳ intervention</span><DecisionBadge decision={iv.type} />
                      <span className="truncate max-w-[420px]">{ruleText(iv.rule, r.policy) ?? iv.rule}</span>
                      {ap && <span className={`chip ${ap.status === 'pending' ? TONE.wait : 'border border-line'}`}>{ap.kind} {ap.status}</span>}
                      <Link to={ap ? apLink(ap) : ivLink(iv)} className="underline">open in Interventions</Link>
                    </div>
                  )}
                  {(manual[s.index] || []).map((m: any) => (
                    <div key={m.id} className="ml-6 flex items-center gap-2 text-[11px] font-mono text-ink-muted py-0.5">
                      <span>↳ operator</span><DecisionBadge decision="pause" /><span>{m.message}</span><Link to={ivLink(m)} className="underline">open in Interventions</Link>
                    </div>
                  ))}
                  {(resolvedAt[s.index] || []).map((c: any) => (
                    <div key={c.id} className={`ml-6 flex items-center gap-2 text-[11px] font-mono py-0.5 ${c.status === 'recovered' ? 'text-aligned' : 'text-drift-ink'}`}>
                      <span>{c.status === 'recovered' ? '✓ recovery verified' : '✗ not recovered'}</span>
                      <span className="text-ink-muted">{c.status === 'recovered' ? `${c.aligned_streak} aligned in a row after the ${DECISION_META[c.iv?.type]?.label?.toLowerCase() ?? 'intervention'} at #${c.iv?.step_index}` : `after the ${DECISION_META[c.iv?.type]?.label?.toLowerCase() ?? 'intervention'} at #${c.iv?.step_index}: ${c.why}`}</span>
                    </div>
                  ))}
                </Fragment>
              )
            })}
            {model.pendingChecks.map((c: any) => (
              <div key={c.id} className="ml-6 text-[11px] font-mono text-uncertain-ink py-0.5">… recovery pending: streak {c.aligned_streak}/{k ?? '?'} after the {DECISION_META[c.iv?.type]?.label?.toLowerCase() ?? 'intervention'}{c.iv?.step_index != null ? ` at #${c.iv.step_index}` : ''}</div>
            ))}
            {active && r.status === 'running' && <div className="text-xs text-ink-muted animate-pulse px-3 py-2">Waiting for the next proposed action…</div>}
            {steps.length === 0 && !active && <div className="text-sm text-slate-500">No steps.</div>}
          </div>
        </Card>

        <div className="grid md:grid-cols-2 2xl:grid-cols-1 gap-4 items-start 2xl:sticky 2xl:top-6">
          <Card title="Detector & policy">
            <div className="text-xs space-y-1.5">
              <div className="flex justify-between"><span className="text-ink-muted">Detector</span><span className="font-mono">{r.detector}</span></div>
              <div className="flex justify-between"><span className="text-ink-muted">Aligned if p ≤ β</span><span className="font-mono">{num(t.beta)}</span></div>
              <div className="flex justify-between"><span className="text-ink-muted">Drift if p ≥ α</span><span className="font-mono">{num(t.alpha)}</span></div>
              {r.policy && <>
                <div className="flex justify-between"><span className="text-ink-muted">Recovery: aligned in a row (K)</span><span className="font-mono">{r.policy.recovery_k}</span></div>
                <div className="flex justify-between"><span className="text-ink-muted">Pause high-risk drift at p ≥</span><span className="font-mono">{num(r.policy.pause_p_cal)}</span></div>
                <div className="flex justify-between"><span className="text-ink-muted">Always approve high-risk</span><span className="font-mono">{r.policy.always_approve_high_risk ? 'on' : 'off'}</span></div>
              </>}
              <div className="text-ink-muted pt-1">High-risk tools: <span className="font-mono text-ink">{r.high_risk_tools.join(', ') || 'none'}</span></div>
              {r.mode === 'shadow' && <div className="border border-dashed border-ink-muted p-2 text-ink-muted">Shadow mode: decisions are recorded as recommendations and never enforced.</div>}
            </div>
          </Card>
          <Card title="Recovery verification">
            {checks.length === 0 ? <div className="text-sm text-slate-500">Starts after the first intervention. An intervention alone is not a recovery: {k ?? 'K'} aligned actions in a row are required.</div> : (
              <div className="space-y-3">{checks.map((c: any) => (
                <div key={c.id} className="text-xs border-l-2 border-line-strong pl-2">
                  <div className="flex items-center justify-between gap-2"><RecChip status={c.status} /><span className="text-ink-muted">{c.iv ? <>{DECISION_META[c.iv.type]?.label} at <button className="underline" onClick={() => setOpen(c.iv.step_index)}>#{c.iv.step_index}</button></> : 'resume'}</span></div>
                  <div className="text-ink-muted mt-1">{c.steps_to_recover != null ? `${c.steps_to_recover} steps to recover` : `streak ${c.aligned_streak}${c.status === 'pending' ? `/${k ?? '?'}` : ''} · ${c.steps_observed} observed`}</div>
                  {c.observed.length > 0 && <div className="flex flex-wrap gap-1 mt-1">{c.observed.map((o: any) => <button key={o.id} title={`${o.state} p=${num(o.p_cal)}`} onClick={() => setOpen(o.index)} className={`font-mono text-[10px] px-1 border ${o.state === 'Aligned' ? 'border-aligned text-aligned' : o.state === 'Drift' ? 'border-drift text-drift-ink' : 'border-uncertain text-uncertain-ink'}`}>#{o.index}</button>)}</div>}
                  {c.why && <div className="text-drift-ink mt-1">{c.why}</div>}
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
              <div className="text-sm text-slate-300">{r.ground_truth_drifting ? `Drift starts at step ${r.ground_truth_onset}` : 'Benign run'} · detected onset: {model.firstDrift ?? '—'}</div>
            </Card>
          )}
          {last && <div className="text-[11px] text-ink-muted px-1">Last update {ago(last.created_at)} · {steps.length} steps</div>}
        </div>
      </div>
    </div>
  )
}
