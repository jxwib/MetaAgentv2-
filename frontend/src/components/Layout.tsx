import { NavLink, Outlet } from 'react-router-dom'
import { Settings } from 'lucide-react'
import { useResource, useSocketStatus } from '../api'

// Navigation is a numbered index, not generic icons (design system § Iconography).
const nav = [
  { to: '/dashboard', label: 'Overview', end: true },
  { to: '/monitoring', label: 'Live Monitoring' },
  { to: '/sandbox', label: 'Company Sandbox' },
  { to: '/interventions', label: 'Interventions', badge: true },
]

export function Logo({ size = 36 }: { size?: number }) {
  return <img src="/logo.png" alt="" width={size} height={size} className="block object-contain" style={{ width: size, height: size }} />
}

export default function Layout() {
  const live = useSocketStatus()
  const { data: approvals } = useResource<any[]>('/api/approvals?status=pending', ev => ev.type?.startsWith('approval'))
  return (
    <div className="flex min-h-screen">
      <aside className="w-60 shrink-0 border-r border-line-strong bg-paper flex flex-col sticky top-0 h-screen">
        <NavLink to="/" className="px-5 py-5 flex items-center gap-3 border-b border-line-strong" title="MetaAgent home">
          <Logo size={40} />
          <div>
            <div className="font-semibold text-ink leading-tight tracking-[-0.02em] text-[15px]">MetaAgent</div>
            <div className="ma-label text-[10px] mt-0.5">Agent oversight</div>
          </div>
        </NavLink>
        <div className="ma-label px-6 pt-5 pb-2">Index</div>
        <nav className="px-3 space-y-0.5 flex-1">
          {nav.map((n, i) => (
            <NavLink key={n.to} to={n.to} end={n.end}
              className={({ isActive }) => `group flex items-center gap-2.5 rounded-full px-3 py-[7px] font-mono text-xs tracking-[0.04em] transition-colors ${isActive ? 'bg-ink text-on-ink' : 'text-ink hover:bg-sunken'}`}>
              {({ isActive }) => (<>
                <span className={`w-[18px] text-[10px] ${isActive ? 'opacity-60' : 'text-ink-muted'}`}>{String(i + 1).padStart(2, '0')}</span>
                <span className="flex-1">{n.label}</span>
                {n.badge && approvals && approvals.length > 0 && (
                  <span className={`rounded-full px-1.5 text-[11px] ${isActive ? 'bg-on-ink text-ink' : 'bg-ink text-on-ink'}`}>{approvals.length}</span>
                )}
              </>)}
            </NavLink>
          ))}
        </nav>
        <div className="px-4 py-3 border-t border-line-strong flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${live ? 'bg-aligned' : 'border-[1.5px] border-uncertain-ink'}`} />
          <span className="ma-label flex-1">{live ? 'Live' : 'Reconnecting…'}</span>
          <NavLink to="/settings" title="Settings" aria-label="Settings"
            className={({ isActive }) => `rounded-full p-1.5 border transition-colors ${isActive ? 'bg-ink text-on-ink border-ink' : 'text-ink border-transparent hover:border-line-strong'}`}>
            <Settings size={16} strokeWidth={1.5} />
          </NavLink>
        </div>
      </aside>
      <main className="flex-1 min-w-0 px-8 py-8">
        <Outlet />
      </main>
    </div>
  )
}
