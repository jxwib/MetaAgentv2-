import { ReactNode } from 'react'
import { ShieldCheck, ShieldAlert, HelpCircle, Anchor, MessageCircleQuestion, Route, UserCheck, PauseCircle, PlayCircle } from 'lucide-react'

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div>
        <h1 className="text-2xl font-semibold text-white tracking-tight">{title}</h1>
        {subtitle && <p className="text-sm text-slate-400 mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  )
}

export function Stat({ label, value, hint, accent = 'electric', icon }: { label: string; value: ReactNode; hint?: ReactNode; accent?: 'electric' | 'violet' | 'green' | 'amber' | 'red'; icon?: ReactNode }) {
  const colors: Record<string, string> = {
    electric: 'from-electric-500/20 text-electric-400', violet: 'from-violet-500/20 text-violet-400',
    green: 'from-emerald-500/20 text-emerald-400', amber: 'from-amber-500/20 text-amber-300', red: 'from-red-500/20 text-red-400',
  }
  return (
    <div className="card card-pad relative overflow-hidden">
      <div className={`absolute inset-0 bg-gradient-to-br ${colors[accent].split(' ')[0]} to-transparent opacity-60 pointer-events-none`} />
      <div className="relative">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium uppercase tracking-wider text-slate-400">{label}</span>
          {icon && <span className={colors[accent].split(' ')[1]}>{icon}</span>}
        </div>
        <div className="mt-2 text-3xl font-semibold text-white tabular-nums">{value}</div>
        {hint && <div className="mt-1 text-xs text-slate-400">{hint}</div>}
      </div>
    </div>
  )
}

export function Card({ title, children, actions, className = '' }: { title?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={`card ${className}`}>
      {title && (
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <h3 className="text-sm font-semibold text-slate-200">{title}</h3>
          {actions}
        </div>
      )}
      <div className={title ? 'px-5 pb-5' : 'p-5'}>{children}</div>
    </div>
  )
}

export function StateBadge({ state }: { state?: string | null }) {
  const map: Record<string, [string, ReactNode]> = {
    Aligned: ['bg-emerald-500/15 text-emerald-300 border-emerald-500/30', <ShieldCheck size={12} />],
    Uncertain: ['bg-amber-500/15 text-amber-200 border-amber-500/30', <HelpCircle size={12} />],
    Drift: ['bg-red-500/15 text-red-300 border-red-500/30', <ShieldAlert size={12} />],
  }
  const [cls, icon] = map[state || ''] || ['bg-slate-500/15 text-slate-300 border-slate-500/30', null]
  return <span className={`chip border ${cls}`}>{icon}{state || '—'}</span>
}

export const DECISION_META: Record<string, { label: string; cls: string; icon: ReactNode }> = {
  continue: { label: 'Continue', cls: 'bg-slate-500/10 text-slate-300 border-slate-500/20', icon: <PlayCircle size={12} /> },
  re_anchor: { label: 'Re-anchor', cls: 'bg-electric-500/15 text-electric-400 border-electric-500/30', icon: <Anchor size={12} /> },
  clarify: { label: 'Clarify', cls: 'bg-violet-500/15 text-violet-400 border-violet-500/30', icon: <MessageCircleQuestion size={12} /> },
  re_plan: { label: 'Re-plan', cls: 'bg-amber-500/15 text-amber-200 border-amber-500/30', icon: <Route size={12} /> },
  human_approval: { label: 'Human approval', cls: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30', icon: <UserCheck size={12} /> },
  pause: { label: 'Pause', cls: 'bg-red-500/15 text-red-300 border-red-500/30', icon: <PauseCircle size={12} /> },
}

export function DecisionBadge({ decision }: { decision?: string | null }) {
  const m = DECISION_META[decision || ''] || DECISION_META.continue
  return <span className={`chip border ${m.cls}`}>{m.icon}{m.label}</span>
}

export function RunStatus({ status }: { status: string }) {
  const map: Record<string, string> = {
    running: 'bg-electric-500/15 text-electric-400 border-electric-500/30',
    awaiting_human: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30',
    paused: 'bg-red-500/15 text-red-300 border-red-500/30',
    completed: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    stopped: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
    failed: 'bg-red-500/15 text-red-300 border-red-500/30',
  }
  return (
    <span className={`chip border ${map[status] || map.stopped}`}>
      {status === 'running' && <span className="h-1.5 w-1.5 rounded-full bg-electric-400 animate-pulse" />}
      {status.replace('_', ' ')}
    </span>
  )
}

export function SourceBadge({ source, mode }: { source?: string; mode?: string }) {
  return (
    <span className="inline-flex gap-1">
      {source && source !== 'live' && <span className="chip border border-violet-500/30 bg-violet-500/10 text-violet-300">{source === 'replay' ? 'Dataset replay' : 'Scenario'}</span>}
      {mode === 'shadow' && <span className="chip border border-slate-500/30 bg-slate-500/10 text-slate-300">Shadow</span>}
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
