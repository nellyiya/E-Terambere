import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Briefcase,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  HardHat,
  Package,
  PieChart,
  Receipt,
  Truck,
  Users,
  Wallet,
} from 'lucide-react'
import { getToken } from '../lib/auth'

// Same teal family as the dashboard and the login page.
const TEAL = '#176e63'
const TEAL_HOVER = '#125a51'
const DEEP = '#0f4a43'
const MINT = '#eaf5f2'

// Sample figures for the preview card only.
const SAMPLE = [
  { label: 'Equipment', amount: 18_400_000, icon: Truck },
  { label: 'Casual Labour', amount: 9_600_000, icon: Users },
  { label: 'Material Costs', amount: 21_300_000, icon: Package },
  { label: 'Other Costs', amount: 2_100_000, icon: Receipt },
  { label: 'Subcontractors', amount: 7_900_000, icon: Briefcase },
]
const SAMPLE_TOTAL = SAMPLE.reduce((n, r) => n + r.amount, 0)
const fmt = (n: number) => n.toLocaleString('en-US')

const STEPS = [
  {
    title: 'Supervisors report from site',
    text: 'Each day the supervisor records the work done, the workers, the machines and the materials.',
  },
  {
    title: 'You review and approve',
    text: 'Check every report and return it when something is wrong. Only approved reports count.',
  },
  {
    title: 'Costs and progress follow',
    text: 'Cost of sales, turnover and gross profit update from the approved reports, project by project.',
  },
]

const FEATURES = [
  {
    icon: FileText,
    title: 'Daily reports',
    text: 'Work, workers, equipment and materials for each site, in one report per day.',
  },
  {
    icon: Wallet,
    title: 'Cost of sales',
    text: 'Equipment, casual labour, materials, other costs and subcontractors, totalled per project and per period.',
  },
  {
    icon: PieChart,
    title: 'Progress against the contract',
    text: 'Physical and financial progress next to the contract value and the planned dates.',
  },
  {
    icon: ClipboardCheck,
    title: 'Supervisors and sites',
    text: 'Assign supervisors to projects and see which sites have reported and which are still waiting.',
  },
]

export default function Landing() {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setShown(true), 150)
    return () => clearTimeout(t)
  }, [])

  const enter = getToken() ? '/dashboard' : '/login'
  const enterLabel = getToken() ? 'Open dashboard' : 'Sign in'

  const button =
    'inline-flex items-center justify-center rounded-full px-6 py-3 text-sm font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#176e63]/25'

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Top bar */}
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Link to="/" className="flex items-center gap-3">
          <span style={{ background: TEAL }} className="grid h-10 w-10 place-items-center rounded-full text-white">
            <HardHat size={19} />
          </span>
          <span style={{ color: TEAL }} className="text-lg font-semibold">E-terambere</span>
        </Link>

        <nav className="flex items-center gap-7 text-sm text-slate-600">
          <a href="#how" className="hidden hover:text-slate-900 sm:block">How it works</a>
          <a href="#features" className="hidden hover:text-slate-900 sm:block">What you get</a>
          <Link
            to={enter}
            style={{ background: TEAL }}
            onMouseEnter={e => (e.currentTarget.style.background = TEAL_HOVER)}
            onMouseLeave={e => (e.currentTarget.style.background = TEAL)}
            className={`${button} py-2.5`}
          >
            {enterLabel}
          </Link>
        </nav>
      </header>

      {/* Hero */}
      <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-10 sm:px-8 lg:grid-cols-[1fr_1.05fr] lg:gap-16 lg:pb-28 lg:pt-16">
        <div>
          <h1 className="text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl lg:text-[3.35rem]">
            See what every construction site is costing you, as it happens.
          </h1>
          <p className="mt-6 max-w-lg text-base leading-relaxed text-slate-600 sm:text-lg">
            E-terambere turns your supervisors&rsquo; daily reports into approved costs, progress and profit, for every project in one place.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-4">
            <Link
              to={enter}
              style={{ background: TEAL }}
              onMouseEnter={e => (e.currentTarget.style.background = TEAL_HOVER)}
              onMouseLeave={e => (e.currentTarget.style.background = TEAL)}
              className={button}
            >
              {enterLabel}
            </Link>
            <a href="#how" style={{ color: TEAL }} className="text-sm font-semibold hover:underline">
              See how it works
            </a>
          </div>
        </div>

        {/* The one memorable element: the cost breakdown the admin actually sees */}
        <div className="relative">
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xl shadow-slate-900/5 sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span style={{ background: MINT, color: TEAL }} className="grid h-10 w-10 place-items-center rounded-xl">
                  <Receipt size={19} />
                </span>
                <div>
                  <p className="text-sm font-semibold">Cost breakdown</p>
                  <p className="text-xs text-slate-500">Sample project</p>
                </div>
              </div>
              <p className="text-right text-xs text-slate-500">Share of total cost of sales</p>
            </div>

            <ul className="space-y-2">
              {SAMPLE.map(({ label, amount, icon: Icon }) => {
                const pct = Math.round((amount / SAMPLE_TOTAL) * 100)
                return (
                  <li
                    key={label}
                    className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 rounded-2xl bg-slate-50 px-3 py-2.5 sm:grid-cols-[minmax(0,1.2fr)_8rem_minmax(0,1fr)]"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <span style={{ background: MINT, color: TEAL }} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg">
                        <Icon size={15} />
                      </span>
                      <span className="truncate text-sm text-slate-700">{label}</span>
                    </span>
                    <span className="text-right text-sm font-semibold tabular-nums">{fmt(amount)} RWF</span>
                    <span className="col-span-2 flex items-center gap-3 sm:col-span-1">
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200/70">
                        <span
                          style={{ background: TEAL, width: shown ? `${pct}%` : '0%' }}
                          className="block h-full rounded-full transition-[width] duration-1000 ease-out motion-reduce:transition-none"
                        />
                      </span>
                      <span className="w-9 text-right text-xs tabular-nums text-slate-500">{pct}%</span>
                    </span>
                  </li>
                )
              })}
            </ul>

            <div style={{ background: MINT }} className="mt-3 flex items-center justify-between rounded-2xl px-3 py-3">
              <span className="text-sm font-semibold">Total cost of sales</span>
              <span className="text-base font-bold tabular-nums">{fmt(SAMPLE_TOTAL)} RWF</span>
            </div>
          </div>

          <div className="absolute -bottom-5 left-4 flex items-center gap-2.5 rounded-full border border-slate-200 bg-white py-2 pl-3 pr-4 shadow-lg shadow-slate-900/10 sm:-left-6">
            <CheckCircle2 size={18} style={{ color: TEAL }} />
            <span className="text-xs font-medium text-slate-700">Report RPT-0042 approved</span>
          </div>
        </div>
      </section>

      {/* How it works: a real sequence, so the numbers are earned */}
      <section id="how" className="border-t border-slate-100 bg-[#f6f9f8]">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-24">
          <h2 className="max-w-xl text-3xl font-bold tracking-tight sm:text-4xl">
            From the site to the office, without the paperwork in between.
          </h2>
          <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
            {STEPS.map((s, i) => (
              <li key={s.title} className="border-t-2 pt-5" style={{ borderColor: TEAL }}>
                <span style={{ color: TEAL }} className="text-sm font-semibold tabular-nums">Step {i + 1}</span>
                <h3 className="mt-2 text-lg font-semibold">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="mx-auto grid max-w-6xl gap-12 px-5 py-20 sm:px-8 lg:grid-cols-[0.8fr_1.2fr] lg:py-24">
        <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Everything you need to run your projects.
        </h2>
        <ul className="divide-y divide-slate-200 border-y border-slate-200">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-4 py-6">
              <span style={{ background: MINT, color: TEAL }} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl">
                <Icon size={20} />
              </span>
              <div>
                <h3 className="font-semibold">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Closing call to action */}
      <section className="px-5 pb-20 sm:px-8">
        <div
          style={{ background: `linear-gradient(145deg, #1a7a6d 0%, ${DEEP} 100%)` }}
          className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 rounded-3xl px-8 py-12 text-white sm:flex-row sm:items-center sm:px-12"
        >
          <div>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Ready to see your projects clearly?</h2>
            <p className="mt-2 text-sm text-white/75">Sign in to your administrator account.</p>
          </div>
          <Link
            to={enter}
            style={{ color: DEEP }}
            className="inline-flex shrink-0 items-center justify-center rounded-full bg-white px-7 py-3 text-sm font-semibold transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/40"
          >
            {enterLabel}
          </Link>
        </div>
      </section>

      <footer className="border-t border-slate-100">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs text-slate-500 sm:px-8">
          <span>&copy; {new Date().getFullYear()} E-terambere</span>
          <span>Build. Manage. Grow together.</span>
        </div>
      </footer>
    </div>
  )
}
