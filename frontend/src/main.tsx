import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom'
import './index.css'
import Layout from './components/Layout'
import Home from './pages/Home'
import Overview from './pages/Overview'
import Monitoring from './pages/Monitoring'
import AgentDetail from './pages/AgentDetail'
import CompanySandbox from './pages/CompanySandbox'
import Interventions from './pages/Interventions'
import Settings from './pages/Settings'

// Old URLs keep working (links printed by the CLI, bookmarks): they redirect to the new sections.
function To({ path }: { path: (p: Record<string, string | undefined>) => string }) {
  return <Navigate to={path(useParams())} replace />
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        {/* public entry point; the oversight system itself lives under /dashboard and the sections below */}
        <Route path="/" element={<Home />} />
        <Route element={<Layout />}>
          <Route path="/dashboard" element={<Overview />} />
          <Route path="/monitoring" element={<Monitoring />} />
          <Route path="/monitoring/agents/:id" element={<AgentDetail />} />
          <Route path="/monitoring/:runId" element={<Monitoring />} />
          <Route path="/sandbox" element={<CompanySandbox />} />
          <Route path="/interventions" element={<Interventions />} />
          <Route path="/settings" element={<Settings />} />
          {/* legacy routes */}
          <Route path="/runs" element={<Navigate to="/monitoring" replace />} />
          <Route path="/runs/:id" element={<To path={p => `/monitoring/${p.id}`} />} />
          <Route path="/agents" element={<Navigate to="/monitoring?tab=agents" replace />} />
          <Route path="/agents/:id" element={<To path={p => `/monitoring/agents/${p.id}`} />} />
          <Route path="/playground" element={<Navigate to="/sandbox" replace />} />
          <Route path="/approvals" element={<Navigate to="/interventions" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
)
