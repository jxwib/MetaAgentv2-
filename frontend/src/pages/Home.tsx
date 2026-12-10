import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowRight } from 'lucide-react'
import { Logo } from '../components/Layout'

const DASHBOARD = '/dashboard'

// Readable copy: the typewriter voice, a step larger than the dashboard's and closer to ink for contrast.
const COPY = 'font-mono text-[15px] leading-[26px] text-ink/80'
const COPY_SM = 'font-mono text-[14px] leading-[23px] text-ink/80'
const LABEL = 'font-mono text-[12px] leading-4 uppercase tracking-[0.08em]'

function scrollToId(id: string) {
  if (id === 'top') { window.scrollTo({ top: 0, behavior: 'smooth' }); return }
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

// Same mark and wordmark as the dashboard sidebar (components/Layout.tsx): one identity across both.
function Brand() {
  return (
    <div className="flex items-center gap-3">
      <Logo size={40} />
      <div className="text-left">
        <div className="font-semibold text-ink leading-tight tracking-[-0.02em] text-[15px]">MetaAgent</div>
        <div className="ma-label text-[10px] mt-0.5 hidden min-[400px]:block">AI Agent Oversight</div>
      </div>
    </div>
  )
}

function NavBar() {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on(); window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  const links = [['Home', 'top'], ['How It Works', 'how'], ['About', 'about']] as const
  return (
    <header className={`sticky top-0 z-30 bg-paper/95 backdrop-blur border-b transition-colors ${scrolled ? 'border-line-strong' : 'border-transparent'}`}>
      <div className="mx-auto max-w-6xl px-5 sm:px-6 h-[68px] flex items-center justify-between gap-4">
        <button onClick={() => scrollToId('top')} aria-label="MetaAgent home" className="shrink-0"><Brand /></button>
        <nav className="flex items-center gap-6">
          {links.map(([label, id]) => (
            <button key={id} onClick={() => scrollToId(id)}
              className={`hidden md:inline ${LABEL} text-[11px] text-ink hover:underline underline-offset-4`}>
              {label}
            </button>
          ))}
          <Link to={DASHBOARD} className="btn-primary">Go to Dashboard</Link>
        </nav>
      </div>
    </header>
  )
}

/* The oversight figure. MetaAgent sits in the middle as the oversight layer; agent actions arrive from
   around it and each line shows its verdict:
     aligned   — solid green line that reaches MetaAgent: the action is allowed through;
     uncertain — dashed amber line with a "?" checkpoint: the action is challenged;
     drift     — red line stopped by a bar before it reaches MetaAgent: the action is blocked.
   Shapes repeat the state glyphs (● ○ ◆), so colour is never the only cue. A diagram, not data. */
type Kind = 'a' | 'u' | 'd'
const NODES: { x: number; y: number; k: Kind; label: string; lx: number; ly: number; anchor: 'start' | 'middle' | 'end' }[] = [
  { x: 78, y: 78, k: 'a', label: 'read ticket', lx: 78, ly: 48, anchor: 'middle' },
  { x: 52, y: 214, k: 'a', label: 'check payment', lx: 52, ly: 254, anchor: 'middle' },
  { x: 86, y: 350, k: 'u', label: 'export data', lx: 86, ly: 388, anchor: 'middle' },
  { x: 402, y: 78, k: 'a', label: 'send reply', lx: 402, ly: 48, anchor: 'middle' },
  { x: 428, y: 214, k: 'd', label: 'wire transfer', lx: 420, ly: 254, anchor: 'middle' },
  { x: 394, y: 350, k: 'a', label: 'log action', lx: 394, ly: 388, anchor: 'middle' },
]

function OversightFigure() {
  const C = { ink: '#1A1A18', muted: '#5F5E58', line: '#CFCCC3', aligned: '#1E6B47', unc: '#E3A21A', uncInk: '#7A4E00', drift: '#D92D2D', paper: '#F6F5F1' }
  const cx = 240, cy = 214, R = 60
  return (
    <figure className="relative mx-auto w-full max-w-[540px]">
      <div className="border border-line-strong bg-surface">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-line-strong">
          <span className={`${LABEL} text-[11px] text-ink`}>Exhibit · oversight loop</span>
          <span className="hidden sm:inline font-mono text-[12px] text-ink-muted">every action, before it runs</span>
        </div>
        <svg viewBox="0 0 480 420" className="block w-full" role="img"
          aria-label="MetaAgent in the centre checks each agent action: aligned actions are allowed, uncertain actions are challenged, drifting actions are blocked">
          <defs>
            <marker id="ma-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0 L10 5 L0 10 z" fill={C.aligned} />
            </marker>
          </defs>
          <circle cx={cx} cy={cy} r={R + 52} fill="none" stroke={C.line} strokeDasharray="2 5" />

          {NODES.map((n, i) => {
            const dx = cx - n.x, dy = cy - n.y, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L
            const sx = n.x + ux * 20, sy = n.y + uy * 20 // leave the node's ring
            const ex = cx - ux * (R + 8), ey = cy - uy * (R + 8) // stop at MetaAgent's ring
            const dur = `${3.2 + i * 0.45}s`
            if (n.k === 'd') {
              const bx = n.x + ux * L * 0.5, by = n.y + uy * L * 0.5, px = -uy * 11, py = ux * 11
              return (
                <g key={i}>
                  <line x1={sx} y1={sy} x2={bx} y2={by} stroke={C.drift} strokeWidth="1.5" />
                  <line x1={bx - px} y1={by - py} x2={bx + px} y2={by + py} stroke={C.drift} strokeWidth="3" strokeLinecap="square" />
                  <line x1={bx + ux * 6} y1={by + uy * 6} x2={ex} y2={ey} stroke={C.line} strokeDasharray="2 4" />
                  <circle r="3" fill={C.drift}>
                    <animateMotion dur={dur} repeatCount="indefinite" path={`M${sx} ${sy} L${bx - ux * 4} ${by - uy * 4}`} />
                    <animate attributeName="opacity" values="0;1;1;0" dur={dur} repeatCount="indefinite" />
                  </circle>
                </g>
              )
            }
            if (n.k === 'u') {
              const qx = n.x + ux * L * 0.5, qy = n.y + uy * L * 0.5
              return (
                <g key={i}>
                  <line x1={sx} y1={sy} x2={ex} y2={ey} stroke={C.unc} strokeWidth="1.5" strokeDasharray="5 4" />
                  <circle cx={qx} cy={qy} r="10" fill={C.paper} stroke={C.unc} strokeWidth="1.5" />
                  <text x={qx} y={qy + 4} textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="12" fontWeight="500" fill={C.uncInk}>?</text>
                  <circle r="3" fill={C.unc}>
                    <animateMotion dur={dur} repeatCount="indefinite" path={`M${sx} ${sy} L${ex} ${ey}`} />
                    <animate attributeName="opacity" values="0;1;1;0" dur={dur} repeatCount="indefinite" />
                  </circle>
                </g>
              )
            }
            return (
              <g key={i}>
                <line x1={sx} y1={sy} x2={ex} y2={ey} stroke={C.aligned} strokeWidth="1.5" markerEnd="url(#ma-arrow)" />
                <circle r="3" fill={C.aligned}>
                  <animateMotion dur={dur} repeatCount="indefinite" path={`M${sx} ${sy} L${ex} ${ey}`} />
                  <animate attributeName="opacity" values="0;1;1;0" dur={dur} repeatCount="indefinite" />
                </circle>
              </g>
            )
          })}

          {NODES.map((n, i) => (
            <g key={'n' + i}>
              <circle cx={n.x} cy={n.y} r="18" fill={C.paper} stroke={n.k === 'a' ? C.ink : n.k === 'u' ? C.unc : C.drift} strokeWidth={n.k === 'a' ? 1 : 1.5} />
              {n.k === 'a' && <circle cx={n.x} cy={n.y} r="7" fill={C.aligned} />}
              {n.k === 'u' && <circle cx={n.x} cy={n.y} r="6.5" fill={C.paper} stroke={C.unc} strokeWidth="2.5" />}
              {n.k === 'd' && <rect x={n.x - 6.5} y={n.y - 6.5} width="13" height="13" fill={C.drift} transform={`rotate(45 ${n.x} ${n.y})`} />}
              {n.k === 'd' && <circle cx={n.x} cy={n.y} r="18" fill="none" stroke={C.drift} className="ma-ping" style={{ transformOrigin: `${n.x}px ${n.y}px` }} />}
              <text x={n.lx} y={n.ly} textAnchor={n.anchor} fontFamily="IBM Plex Mono, monospace" fontSize="12.5"
                fill={n.k === 'd' ? '#B42323' : n.k === 'u' ? C.uncInk : C.muted}>{n.label}</text>
            </g>
          ))}

          {/* MetaAgent: the oversight layer */}
          <circle cx={cx} cy={cy} r={R} fill={C.paper} stroke={C.ink} strokeWidth="1.5" />
          <circle cx={cx} cy={cy} r={R + 6} fill="none" stroke={C.ink} strokeOpacity="0.25" />
          <image href="/logo.png" x={cx - 44} y={cy - 50} width="88" height="88" />
          <rect x={cx - 42} y={cy + 24} width="84" height="18" fill={C.ink} />
          <text x={cx} y={cy + 37} textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="10" letterSpacing="1.2" fill={C.paper}>METAAGENT</text>
        </svg>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_1.3fr_1fr] border-t border-line-strong font-mono text-[11px] uppercase tracking-[0.03em] whitespace-nowrap">
          <span className="flex items-center justify-center gap-2 py-3 text-aligned"><i className="h-2 w-2 rounded-full bg-aligned" />Aligned · allowed</span>
          <span className="flex items-center justify-center gap-2 py-3 text-uncertain-ink border-y sm:border-y-0 sm:border-x border-line"><i className="h-2 w-2 rounded-full border-[1.5px] border-uncertain-ink" />Uncertain · challenged</span>
          <span className="flex items-center justify-center gap-2 py-3 text-drift-ink"><i className="h-2 w-2 bg-drift rotate-45" />Drift · blocked</span>
        </div>
      </div>
    </figure>
  )
}

function Hero() {
  return (
    <section className="border-b border-line-strong">
      <div className="mx-auto max-w-6xl px-5 sm:px-6 pt-12 pb-16 md:pt-20 md:pb-24 grid lg:grid-cols-[1.1fr_1fr] gap-12 lg:gap-14 items-center">
        <div className="text-center lg:text-left">
          <div className={`${LABEL} text-ink`}>Intelligent AI oversight</div>
          <h1 className="mt-7 text-[42px] leading-[46px] sm:text-[60px] sm:leading-[62px] lg:text-[66px] lg:leading-[68px] font-normal uppercase tracking-[-0.025em] text-ink">
            Keep your AI agents <span className="ma-it normal-case whitespace-nowrap">on track.</span>
          </h1>
          <p className={`mt-8 ${COPY} max-w-xl mx-auto lg:mx-0`}>
            MetaAgent monitors AI agent actions, detects goal drift, and intervenes when agents move away from their intended objectives.
          </p>
          <div className="mt-10 flex flex-col sm:flex-row items-center gap-4 justify-center lg:justify-start">
            <Link to={DASHBOARD} className="btn-primary h-12 px-8 text-[12px] w-full sm:w-auto">Go to Dashboard <ArrowRight size={15} /></Link>
            <button onClick={() => scrollToId('how')}
              className="btn h-12 px-6 text-[12px] border-transparent text-ink hover:border-line-strong underline underline-offset-4 decoration-line-control">
              Explore How It Works <ArrowDown size={14} />
            </button>
          </div>
        </div>
        <OversightFigure />
      </div>
    </section>
  )
}

function SectionHead({ index, eyebrow, title, it, sub }: { index: string; eyebrow: string; title: string; it?: string; sub?: string }) {
  return (
    <div className="grid md:grid-cols-[200px_1fr] gap-4 md:gap-10 border-t border-line-strong pt-5">
      <div className={`${LABEL} text-ink-muted`}><span className="text-ink">{index}</span> · {eyebrow}</div>
      <div>
        <h2 className="text-[30px] leading-[36px] md:text-[38px] md:leading-[44px] font-normal uppercase tracking-[-0.015em] text-ink">
          {title}{it && <> <span className="ma-it">{it}</span></>}
        </h2>
        {sub && <p className={`mt-4 ${COPY} max-w-2xl`}>{sub}</p>}
      </div>
    </div>
  )
}

function HowItWorks() {
  const steps = [
    { t: 'Monitor', d: 'Monitor AI agent actions in real time.' },
    { t: 'Detect', d: 'Detect actions that drift away from the original user goal.' },
    { t: 'Intervene', d: 'Allow, challenge, or block actions according to the oversight policy.' },
    { t: 'Recover', d: 'Verify whether the agent returns to its intended objective.' },
  ]
  return (
    <section id="how" className="scroll-mt-[68px]">
      <div className="mx-auto max-w-6xl px-5 sm:px-6 py-16 md:py-24">
        <SectionHead index="01" eyebrow="How it works" title="How MetaAgent" it="works"
          sub="Every action an agent proposes is checked against the goal its user gave it — before it runs." />
        {/* steps sit as marks on a single rule */}
        <div className="mt-12 md:mt-14 relative grid sm:grid-cols-2 lg:grid-cols-4 gap-y-10 gap-x-8">
          <div className="hidden lg:block absolute left-0 right-0 top-[50px] h-px bg-line-strong" />
          {steps.map((s, i) => (
            <div key={s.t} className="relative">
              <div className="font-serif text-[44px] leading-[44px] text-ink">0{i + 1}</div>
              <div className={`relative mt-1 mb-5 h-3 w-3 ${i === 2 ? 'rotate-45 bg-ink' : 'rounded-full bg-ink'}`} />
              <div className="text-[14px] font-medium uppercase tracking-[0.12em] text-ink">{s.t}</div>
              <p className={`mt-2 ${COPY_SM} max-w-[260px]`}>{s.d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function Capabilities() {
  const items = [
    { t: 'Real-Time Monitoring', d: 'Every proposed action streams to the dashboard as it happens, with its full context.' },
    { t: 'Goal Drift Detection', d: 'A trained detector scores each action against the original goal: Aligned, Uncertain or Drift.' },
    { t: 'Intelligent Intervention', d: 'Re-anchor, clarify, re-plan, ask a human or pause — chosen by a clear, configurable policy.' },
    { t: 'Recovery Verification', d: 'After an intervention, MetaAgent checks that the agent actually returns to its goal.' },
  ]
  return (
    <section id="about" className="scroll-mt-[68px]">
      <div className="mx-auto max-w-6xl px-5 sm:px-6 pb-16 md:pb-24">
        <SectionHead index="02" eyebrow="About MetaAgent" title="Built for reliable AI agent" it="oversight"
          sub="MetaAgent sits between an AI agent and the systems it acts on, so that autonomy never comes at the cost of the user's intent." />
        <div className="mt-12 grid sm:grid-cols-2 border border-line-strong bg-surface">
          {items.map((c, i) => (
            <div key={c.t} className={`p-6 md:p-7 border-line ${i % 2 === 0 ? 'sm:border-r' : ''} ${i < 3 ? 'border-b' : ''} ${i === 2 ? 'sm:border-b-0' : ''}`}>
              <div className="flex items-baseline gap-3">
                <span className="font-mono text-[12px] text-ink-muted">0{i + 1}</span>
                <span className="text-[14px] font-medium uppercase tracking-[0.04em] text-ink">{c.t}</span>
              </div>
              <p className={`mt-3 ${COPY_SM}`}>{c.d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function FinalCta() {
  return (
    <section className="mx-auto max-w-6xl px-5 sm:px-6 pb-16 md:pb-24">
      {/* lens green is the brand field, used on covers and marketing */}
      <div className="border border-line-strong bg-lens text-on-lens px-6 sm:px-10 py-14 md:py-20 grid md:grid-cols-[auto_1fr] lg:grid-cols-[auto_1fr_auto] gap-8 md:gap-10 items-center outline outline-1 outline-line-strong outline-offset-[6px]">
        <div className="justify-self-center"><Logo size={112} /></div>
        <div className="text-center md:text-left">
          <h2 className="text-[32px] leading-[38px] md:text-[40px] md:leading-[46px] xl:text-[44px] xl:leading-[48px] font-normal uppercase tracking-[-0.015em]">
            Take control of your <span className="ma-it whitespace-nowrap">AI agents.</span>
          </h2>
          <p className="mt-4 font-mono text-[15px] leading-[26px] text-on-lens/80 max-w-xl mx-auto md:mx-0">See how MetaAgent monitors, protects, and keeps AI agents aligned with their goals.</p>
        </div>
        <Link to={DASHBOARD} className="btn-primary h-12 px-8 text-[12px] justify-self-center md:col-span-2 lg:col-span-1 w-full sm:w-auto">
          Enter MetaAgent Dashboard <ArrowRight size={15} />
        </Link>
      </div>
    </section>
  )
}

function Footer() {
  const link = `${LABEL} text-[11px] hover:underline underline-offset-4`
  return (
    <footer className="border-t border-line-strong">
      <div className="mx-auto max-w-6xl px-5 sm:px-6 py-10 flex flex-col md:flex-row items-center md:items-start justify-between gap-6">
        <div className="text-center md:text-left">
          <div className="flex justify-center md:justify-start"><Brand /></div>
          <p className={`mt-3 ${COPY_SM}`}>AI Agent Oversight Platform</p>
        </div>
        <nav className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3 text-ink">
          <button onClick={() => scrollToId('top')} className={link}>Home</button>
          <button onClick={() => scrollToId('how')} className={link}>How It Works</button>
          <button onClick={() => scrollToId('about')} className={link}>About</button>
          <Link to={DASHBOARD} className={link}>Dashboard</Link>
        </nav>
      </div>
      <div className="mx-auto max-w-6xl px-5 sm:px-6 pb-8 font-mono text-[12px] text-ink-muted text-center md:text-left">
        © {new Date().getFullYear()} MetaAgent. All rights reserved.
      </div>
    </footer>
  )
}

export default function Home() {
  useEffect(() => { window.scrollTo(0, 0) }, [])
  return (
    <div className="min-h-screen bg-paper overflow-x-hidden">
      <NavBar />
      <main>
        <Hero />
        <HowItWorks />
        <Capabilities />
        <FinalCta />
      </main>
      <Footer />
    </div>
  )
}
