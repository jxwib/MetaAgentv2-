import { ReactNode } from 'react'
import { Anchor, MessageCircleQuestion, Route, UserCheck, PauseCircle, PlayCircle } from 'lucide-react'

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-8 pb-5 border-b border-line-strong">
      <div>
        <h1 className="ma-h1">{title}</h1>
        {subtitle && <p className="ma-copy text-ink-muted mt-2 max-w-3xl">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

// KPI frame: mono label, editorial serif numeral. Red is a verdict, so only the drift KPI gets the red rule.
export function Stat({ label, value, hint, accent = 'electric', icon }: { label: string; value: ReactNode; hint?: ReactNode; accent?: 'electric' | 'violet' | 'green' | 'amber' | 'red'; icon?: ReactNode }) {
  const drift = accent === 'red'
  const words = typeof value === 'string' && /[a-z]{3}/i.test(value) // e.g. "not recovered": numerals only get the big serif
  return (
    <div className={`card p-4 flex flex-col gap-1.5 ${drift ? 'border-t-[3px] border-t-drift' : ''}`}>
      <div className="flex items-center justify-between">
        <span className={`ma-label ${drift ? 'text-drift-ink' : ''}`}>{label}</span>
        {icon && <span className={drift ? 'text-drift-ink' : 'text-ink-muted'}>{icon}</span>}
      </div>
      <div className={`font-serif tabular-nums ${words ? 'text-[28px] leading-[32px] italic' : 'text-5xl leading-[48px]'} ${drift ? 'text-drift-ink' : 'text-ink'}`}>{value}</div>
      {hint && <div className="font-mono text-xs text-ink-muted">{hint}</div>}
    </div>
  )
}

export function Card({ title, children, actions, className = '' }: { title?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={`card ${className}`}>
      {title && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-line-strong">
          <h3 className="ma-h3 flex items-center gap-2">{title}</h3>
          {actions}
        </div>
      )}
      <div className="p-4">{children}</div>
    </div>
  )
}

// State is never colour alone: ● aligned · ○ uncertain · ◆ drift.
function Glyph({ state }: { state: string }) {
  if (state === 'Aligned') return <i className="h-[7px] w-[7px] rounded-full bg-aligned inline-block" />
  if (state === 'Uncertain') return <i className="h-2 w-2 rounded-full border-[1.5px] border-uncertain-ink inline-block" />
  if (state === 'Drift') return <i className="h-[7px] w-[7px] bg-drift rotate-45 inline-block" />
  return null
}

export function StateBadge({ state }: { state?: string | null }) {
  const map: Record<string, string> = {
    Aligned: 'bg-aligned-tint text-aligned',
    Uncertain: 'bg-uncertain-tint text-uncertain-ink',
    Drift: 'bg-drift-tint text-drift-ink',
  }
  const cls = map[state || ''] || 'text-ink-muted border border-dashed border-ink-muted'
  return <span className={`chip ${cls}`}><Glyph state={state || ''} />{state || '—'}</span>
}

export const DECISION_META: Record<string, { label: string; cls: string; icon: ReactNode }> = {
  continue: { label: 'Continue', cls: 'text-ink-muted border-line', icon: <PlayCircle size={12} /> },
  re_anchor: { label: 'Re-anchor', cls: 'text-ink border-line-strong', icon: <Anchor size={12} /> },
  clarify: { label: 'Clarify', cls: 'text-lens-ink border-lens-ink/50', icon: <MessageCircleQuestion size={12} /> },
  re_plan: { label: 'Re-plan', cls: 'bg-uncertain-tint text-uncertain-ink border-uncertain/50', icon: <Route size={12} /> },
  human_approval: { label: 'Human approval', cls: 'bg-ink text-on-ink border-ink', icon: <UserCheck size={12} /> },
  pause: { label: 'Pause', cls: 'bg-drift-tint text-drift-ink border-drift/40', icon: <PauseCircle size={12} /> },
}

export function DecisionBadge({ decision }: { decision?: string | null }) {
  const m = DECISION_META[decision || ''] || DECISION_META.continue
  return <span className={`chip border ${m.cls}`}>{m.icon}{m.label}</span>
}

export function RunStatus({ status }: { status: string }) {
  const map: Record<string, string> = {
    running: 'bg-ink text-on-ink border-ink',
    awaiting_human: 'bg-ink text-on-ink border-ink',
    paused: 'bg-drift-tint text-drift-ink border-drift/40',
    completed: 'bg-aligned-tint text-aligned border-transparent',
    stopped: 'text-ink-muted border-line-control',
    failed: 'bg-drift-tint text-drift-ink border-drift/40',
  }
  return (
    <span className={`chip border ${map[status] || map.stopped}`}>
      {status === 'running' && <span className="h-1.5 w-1.5 rounded-full bg-on-ink animate-pulse" />}
      {status.replace('_', ' ')}
    </span>
  )
}

export function SourceBadge({ source, mode }: { source?: string; mode?: string }) {
  return (
    <span className="inline-flex gap-1">
      {source && source !== 'live' && <span className="chip border border-line-strong text-ink">{source === 'replay' ? 'Dataset replay' : 'Scenario'}</span>}
      {mode === 'shadow' && <span className="chip border border-dashed border-ink-muted text-ink-muted">Shadow</span>}
    </span>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="text-sm text-slate-500 py-10 text-center">{children}</div>
}

export function ErrorBox({ error }: { error: string }) {
  return <div className="card card-pad border-red-500/40 text-red-300 text-sm">{error}</div>
}

export function Loading() {
  return <div className="text-sm text-slate-500 py-10 text-center animate-pulse">Loading…</div>
}

export function actionLabel(a: any) {
  if (!a) return '—'
  return a.name || a.type || 'action'
}

export function argsPreview(a: any, max = 90) {
  if (!a || a.args == null) return ''
  const s = typeof a.args === 'string' ? a.args : JSON.stringify(a.args)
  return s.length > max ? s.slice(0, max) + '…' : s
}
