import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Logo } from '../components/Layout'

const DASHBOARD = '/dashboard'

function scrollToId(id: string) {
  if (id === 'top') { window.scrollTo({ top: 0, behavior: 'smooth' }); return }
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function Brand() {
  return (
    <div className="flex items-center gap-3">
      <Logo size={40} />
      <div className="text-left">
        <div className="font-semibold text-ink leading-tight tracking-[-0.02em] text-[15px]">MetaAgent</div>
        <div className="ma-label text-[10px] mt-0.5">AI Agent Oversight</div>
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
      <div className="mx-auto max-w-6xl px-6 h-[68px] flex items-center justify-between">
        <button onClick={() => scrollToId('top')} aria-label="MetaAgent home"><Brand /></button>
        <nav className="flex items-center gap-1 sm:gap-6">
          {links.map(([label, id]) => (
            <button key={id} onClick={() => scrollToId(id)}
              className="hidden sm:inline font-mono text-[11px] uppercase tracking-[0.08em] text-ink hover:underline underline-offset-4">
              {label}
            </button>
          ))}
          <Link to={DASHBOARD} className="btn-primary ml-2">Go to Dashboard</Link>
        </nav>
      </div>
    </header>
  )
}

/* Oversight figure, drawn in the archive's own language: ink hairlines, a square frame, steps as marks
   on a rule, and the three state glyphs (● aligned · ○ uncertain · ◆ drift). A diagram, not data. */
function OversightFigure() {
  const C = { ink: '#1A1A18', muted: '#5F5E58', line: '#CFCCC3', aligned: '#1E6B47', unc: '#E3A21A', drift: '#D92D2D', paper: '#F6F5F1' }
  const nodes = [
    { x: 64, y: 84, s: 'a' }, { x: 40, y: 214, s: 'a' }, { x: 78, y: 338, s: 'u' },
    { x: 396, y: 76, s: 'a' }, { x: 428, y: 206, s: 'd' }, { x: 384, y: 334, s: 'a' },
  ]
  const cx = 235, cy = 206
  const mark = (n: typeof nodes[number], i: number) => {
    if (n.s === 'a') return <circle key={i} cx={n.x} cy={n.y} r="6" fill={C.aligned} />
    if (n.s === 'u') return <circle key={i} cx={n.x} cy={n.y} r="6" fill={C.paper} stroke={C.unc} strokeWidth="2.5" />
    return <rect key={i} x={n.x - 6} y={n.y - 6} width="12" height="12" fill={C.drift} transform={`rotate(45 ${n.x} ${n.y})`} />
  }
  return (
    <figure className="relative mx-auto w-full max-w-[520px]">
      <div className="border border-line-strong bg-surface">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-line-strong">
          <span className="ma-label text-ink">Exhibit · oversight loop</span>
          <span className="font-mono text-[11px] text-ink-muted">every action, before it runs</span>
        </div>
        <svg viewBox="0 0 470 412" className="block w-full" role="img" aria-label="MetaAgent checking each agent action against the goal">
          {[150, 108].map((r, i) => (
            <circle key={r} cx={cx} cy={cy} r={r} fill="none" stroke={C.line} strokeDasharray={i === 0 ? '2 5' : undefined} />
          ))}
          <g className="ma-sweep" style={{ transformOrigin: `${cx}px ${cy}px` }}>
            <line x1={cx} y1={cy} x2={cx} y2={cy - 150} stroke={C.ink} strokeOpacity="0.35" />
          </g>
          {nodes.map((n, i) => {
            const col = n.s === 'a' ? C.aligned : n.s === 'u' ? C.unc : C.drift
            const dur = `${3.4 + i * 0.5}s`
            return (
              <g key={'l' + i}>
                <line x1={n.x} y1={n.y} x2={cx} y2={cy} stroke={C.ink} strokeOpacity="0.5" strokeDasharray={n.s === 'a' ? undefined : '4 4'} />
                <circle r="2.5" fill={col}>
                  <animateMotion dur={dur} repeatCount="indefinite" path={`M${n.x} ${n.y} L${cx} ${cy}`} />
                  <animate attributeName="opacity" values="0;1;1;0" dur={dur} repeatCount="indefinite" />
                </circle>
              </g>
            )
          })}
          {nodes.map((n, i) => (
            <g key={'n' + i}>
              <circle cx={n.x} cy={n.y} r="17" fill={C.paper} stroke={C.ink} />
              {mark(n, i)}
              {n.s === 'd' && <circle cx={n.x} cy={n.y} r="17" fill="none" stroke={C.drift} className="ma-ping" style={{ transformOrigin: `${n.x}px ${n.y}px` }} />}
            </g>
          ))}
          <circle cx={cx} cy={cy} r="62" fill={C.paper} stroke={C.ink} />
          <image href="/logo.png" x={cx - 46} y={cy - 46} width="92" height="92" />
        </svg>
        <div className="grid grid-cols-3 border-t border-line-strong font-mono text-[10px] uppercase tracking-[0.04em] whitespace-nowrap">
          <span className="flex items-center justify-center gap-2 py-2.5 text-aligned"><i className="h-[7px] w-[7px] rounded-full bg-aligned" />Aligned · allowed</span>
          <span className="flex items-center justify-center gap-2 py-2.5 text-uncertain-ink border-x border-line"><i className="h-2 w-2 rounded-full border-[1.5px] border-uncertain-ink" />Uncertain · challenged</span>
          <span className="flex items-center justify-center gap-2 py-2.5 text-drift-ink"><i className="h-[7px] w-[7px] bg-drift rotate-45" />Drift · blocked</span>
        </div>
      </div>
    </figure>
  )
}

function Hero() {
  return (
    <section className="border-b border-line-strong">
      <div className="mx-auto max-w-6xl px-6 pt-14 pb-20 md:pt-20 md:pb-24 grid lg:grid-cols-[1.1fr_1fr] gap-14 items-center">
        <div className="text-center lg:text-left">
          <div className="ma-label text-ink">Intelligent AI oversight</div>
          <h1 className="mt-6 text-[40px] leading-[44px] sm:text-[56px] sm:leading-[58px] font-normal uppercase tracking-[-0.02em] text-ink">
            Keep your AI agents <span className="ma-it normal-case">on track.</span>
          </h1>
          <p className="mt-7 ma-copy text-[14px] leading-[23px] text-ink-muted max-w-lg mx-auto lg:mx-0">
            MetaAgent monitors AI agent actions, detects goal drift, and intervenes when agents move away from their intended objectives.
          </p>
          <div className="mt-9 flex flex-col sm:flex-row items-center gap-3 justify-center lg:justify-start">
            <Link to={DASHBOARD} className="btn-primary h-11 px-7">Go to Dashboard <ArrowRight size={14} /></Link>
            <button onClick={() => scrollToId('how')} className="btn-ghost h-11 px-7">Explore How It Works</button>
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
      <div className="ma-label"><span className="text-ink">{index}</span> · {eyebrow}</div>
      <div>
        <h2 className="text-[28px] leading-[34px] md:text-[34px] md:leading-[40px] font-normal uppercase tracking-[-0.01em] text-ink">
          {title}{it && <> <span className="ma-it">{it}</span></>}
        </h2>
        {sub && <p className="mt-4 ma-copy text-ink-muted max-w-2xl">{sub}</p>}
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
      <div className="mx-auto max-w-6xl px-6 py-20 md:py-24">
        <SectionHead index="01" eyebrow="How it works" title="How MetaAgent" it="works"
          sub="Every action an agent proposes is checked against the goal its user gave it — before it runs." />
        {/* steps sit as marks on a single rule */}
        <div className="mt-14 relative grid sm:grid-cols-2 lg:grid-cols-4 gap-y-10">
          <div className="hidden lg:block absolute left-0 right-0 top-[44px] h-px bg-line-strong" />
          {steps.map((s, i) => (
            <div key={s.t} className="relative lg:pr-8">
              <div className="font-serif text-[40px] leading-[40px] text-ink">0{i + 1}</div>
              <div className={`relative mb-5 h-3 w-3 ${i === 2 ? 'rotate-45 bg-ink' : 'rounded-full bg-ink'}`} />
              <div className="ma-h3 tracking-[0.12em]">{s.t}</div>
              <p className="mt-2 ma-copy text-ink-muted max-w-[240px]">{s.d}</p>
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
      <div className="mx-auto max-w-6xl px-6 pb-20 md:pb-24">
        <SectionHead index="02" eyebrow="About MetaAgent" title="Built for reliable AI agent" it="oversight"
          sub="MetaAgent sits between an AI agent and the systems it acts on, so that autonomy never comes at the cost of the user's intent." />
        <div className="mt-12 grid sm:grid-cols-2 border border-line-strong bg-surface">
          {items.map((c, i) => (
            <div key={c.t} className={`p-6 border-line ${i % 2 === 0 ? 'sm:border-r' : ''} ${i < 2 ? 'border-b' : i === 2 ? 'border-b sm:border-b-0' : ''}`}>
              <div className="flex items-baseline gap-3">
                <span className="font-mono text-[11px] text-ink-muted">0{i + 1}</span>
                <span className="ma-h3 text-[13px]">{c.t}</span>
              </div>
              <p className="mt-3 ma-copy text-ink-muted">{c.d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function FinalCta() {
  return (
    <section className="mx-auto max-w-6xl px-6 pb-20 md:pb-24">
      {/* lens green is the brand field, used on covers and marketing */}
      <div className="border border-line-strong bg-lens text-on-lens px-8 py-14 md:py-16 grid md:grid-cols-[auto_1fr_auto] gap-8 items-center">
        <Logo size={96} />
        <div className="text-center md:text-left">
          <h2 className="text-[30px] leading-[36px] md:text-[36px] md:leading-[42px] font-normal uppercase tracking-[-0.01em]">
            Take control of your <span className="ma-it">AI agents.</span>
          </h2>
          <p className="mt-3 ma-copy text-on-lens/75 max-w-xl">See how MetaAgent monitors, protects, and keeps AI agents aligned with their goals.</p>
        </div>
        <Link to={DASHBOARD} className="btn-primary h-11 px-7 justify-self-center">Enter MetaAgent Dashboard <ArrowRight size={14} /></Link>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="border-t border-line-strong">
      <div className="mx-auto max-w-6xl px-6 py-10 flex flex-col md:flex-row items-center md:items-start justify-between gap-6">
        <div className="text-center md:text-left">
          <div className="flex justify-center md:justify-start"><Brand /></div>
          <p className="mt-3 ma-copy text-ink-muted">AI Agent Oversight Platform</p>
        </div>
        <nav className="flex items-center gap-6 font-mono text-[11px] uppercase tracking-[0.08em] text-ink">
          <button onClick={() => scrollToId('top')} className="uppercase hover:underline underline-offset-4">Home</button>
          <button onClick={() => scrollToId('how')} className="uppercase hover:underline underline-offset-4">How It Works</button>
          <button onClick={() => scrollToId('about')} className="uppercase hover:underline underline-offset-4">About</button>
          <Link to={DASHBOARD} className="hover:underline underline-offset-4">Dashboard</Link>
        </nav>
      </div>
      <div className="mx-auto max-w-6xl px-6 pb-8 font-mono text-[11px] text-ink-muted text-center md:text-left">
        © {new Date().getFullYear()} MetaAgent. All rights reserved.
      </div>
    </footer>
  )
}

export default function Home() {
  useEffect(() => { window.scrollTo(0, 0) }, [])
  return (
    <div className="min-h-screen bg-paper">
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
