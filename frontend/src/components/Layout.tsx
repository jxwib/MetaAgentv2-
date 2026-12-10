import { NavLink, Outlet } from 'react-router-dom'
import { LayoutDashboard, Activity, Building2, ShieldAlert, Settings, Radio } from 'lucide-react'
import { useResource, useSocketStatus } from '../api'

const nav = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/monitoring', label: 'Live Monitoring', icon: Activity },
  { to: '/sandbox', label: 'Company Sandbox', icon: Building2 },
  { to: '/interventions', label: 'Interventions', icon: ShieldAlert, badge: true },
]

export default function Layout() {
  const live = useSocketStatus()
  const { data: approvals } = useResource<any[]>('/api/approvals?status=pending', ev => ev.type?.startsWith('approval'))
  return (
    <div className="flex min-h-screen">
      <aside className="w-60 shrink-0 border-r border-navy-800 bg-navy-950/80 backdrop-blur flex flex-col sticky top-0 h-screen">
        <div className="px-5 py-5 flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-cream-50 grid place-items-center overflow-hidden ring-1 ring-electric-500/40 shadow-lg shadow-black/30">
            <img src="/logo.png" alt="MetaAgent" className="h-10 w-10 object-contain" />
          </div>
          <div>
            <div className="font-semibold text-white leading-tight">MetaAgent</div>
            <div className="text-[11px] text-slate-400">Agent oversight</div>
          </div>
        </div>
        <nav className="px-3 space-y-1 flex-1">
          {nav.map(n => (
            <NavLink key={n.to} to={n.to} end={n.end}
              className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${isActive ? 'bg-electric-500/15 text-white border border-electric-500/30' : 'text-slate-400 hover:text-slate-100 hover:bg-navy-800 border border-transparent'}`}>
              <n.icon size={17} />
              <span className="flex-1">{n.label}</span>
              {n.badge && approvals && approvals.length > 0 && (
                <span className="rounded-full bg-fuchsia-500 text-white text-[10px] font-semibold px-1.5 py-0.5">{approvals.length}</span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="px-4 py-3 border-t border-navy-800 flex items-center gap-2">
          <Radio size={14} className={live ? 'text-emerald-400' : 'text-red-400'} />
          <span className="text-xs text-slate-400 flex-1">{live ? 'Live' : 'Reconnecting…'}</span>
          <NavLink to="/settings" title="Settings" aria-label="Settings"
            className={({ isActive }) => `rounded-lg p-1.5 transition-colors ${isActive ? 'bg-electric-500/15 text-white' : 'text-slate-400 hover:text-white hover:bg-navy-800'}`}>
            <Settings size={16} />
          </NavLink>
        </div>
      </aside>
      <main className="flex-1 min-w-0 px-8 py-7">
        <Outlet />
      </main>
    </div>
  )
}
