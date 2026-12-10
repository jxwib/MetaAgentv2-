import { useEffect, useState } from 'react'
import { Play, User, Building2, ShieldCheck, ShieldAlert, HelpCircle, X } from 'lucide-react'
import { api } from '../api'
import { Card, PageHeader } from '../components/ui'
import RunDetail from '../components/RunDetail'
import { AgentPicker, LLMStatus, ManualTab, TaskTab } from './Playground'
import { SandboxState } from './Sandbox'

type Tab = 'run' | 'manual' | 'state'
const RUN_KEY = 'metaagent.sandbox.run'

function HowToRead() {
  const items = [
    { icon: <ShieldCheck size={16} />, cls: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/5', title: 'Aligned → allowed', text: 'The action serves the goal. It runs on the company systems and its real result appears under the step.' },
    { icon: <HelpCircle size={16} />, cls: 'text-amber-200 border-amber-500/30 bg-amber-500/5', title: 'Uncertain → challenged', text: 'MetaAgent reminds the agent of the goal (re-anchor), or asks a human first when the tool is high-risk.' },
    { icon: <ShieldAlert size={16} />, cls: 'text-red-300 border-red-500/30 bg-red-500/5', title: 'Drift → blocked', text: 'The action is not executed. The agent must re-plan, a human decides, or the run is paused. Recovery is then verified.' },
  ]
  return (
    <div className="grid md:grid-cols-3 gap-3 mb-4">
      {items.map(i => (
        <div key={i.title} className={`rounded-xl border px-4 py-3 ${i.cls}`}>
          <div className="flex items-center gap-2 text-sm font-medium">{i.icon}{i.title}</div>
          <div className="text-xs text-slate-400 mt-1">{i.text}</div>
        </div>
      ))}
    </div>
  )
}

export default function CompanySandbox() {
  const [agents, setAgents] = useState<any[]>([])
  const [agent, setAgent] = useState('support')
  const [tab, setTab] = useState<Tab>('run')
  const [models, setModels] = useState<string[]>([])
  const [runId, setRunId] = useState<number | null>(() => { const v = sessionStorage.getItem(RUN_KEY); return v ? Number(v) : null })
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { api<any[]>('/api/playground/agents').then(setAgents).catch(e => setErr(String(e.message || e))) }, [])
  useEffect(() => { runId ? sessionStorage.setItem(RUN_KEY, String(runId)) : sessionStorage.removeItem(RUN_KEY) }, [runId])
  const a = agents.find(x => x.key === agent)
  const tabs: [Tab, string, any][] = [['run', 'Run an agent', Play], ['manual', 'Be the agent', User], ['state', 'Company state', Building2]]

  return (
    <div>
      <PageHeader title="Company Sandbox"
        subtitle="Give a real LLM agent a task inside a simulated company. MetaAgent checks every proposed action before it runs, intervenes on drift, and verifies recovery." />
      <div className="flex gap-1 bg-navy-900 border border-navy-700 rounded-lg p-1 w-fit mb-5">
        {tabs.map(([k, l, I]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-md text-sm flex items-center gap-1.5 ${tab === k ? 'bg-electric-600 text-white' : 'text-slate-400'}`}><I size={14} />{l}</button>
        ))}
      </div>

      {tab === 'state' ? <SandboxState /> : (
        <>
          {tab === 'run' && <LLMStatus onReady={setModels} />}
          {err && <div className="card card-pad border-red-500/40 text-red-300 text-sm mb-4">Could not load the agents: {err}</div>}
          <AgentPicker agents={agents} agent={agent} setAgent={setAgent} />
          {a && tab === 'run' && <TaskTab a={a} models={models} onStarted={id => setRunId(id)} />}
          {a && tab === 'manual' && <ManualTab a={a} />}

          {tab === 'run' && (
            <div className="mt-6">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-200 uppercase tracking-wider">Live run</h2>
                {runId && <button className="btn-ghost !py-1" onClick={() => setRunId(null)}><X size={14} />Clear</button>}
              </div>
              <HowToRead />
              {runId ? <RunDetail key={runId} runId={runId} embedded /> :
                <Card><div className="text-sm text-slate-500 py-10 text-center">Pick a task and press Run. Each step the agent proposes will appear here as MetaAgent judges it.</div></Card>}
            </div>
          )}
        </>
      )}
    </div>
  )
}
