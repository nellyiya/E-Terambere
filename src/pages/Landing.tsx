import { Link } from 'react-router-dom'
import { Building2, HardHat, TrendingUp, Wallet } from 'lucide-react'
import { getToken } from '../lib/auth'

// Same teal family as the dashboard and the login page.
const TEAL = '#176e63'
const TEAL_HOVER = '#125a51'
const DEEP = '#0f4a43'
const MINT = '#eaf5f2'

const POINTS = [
  { icon: Building2, title: 'Projects', text: 'Keep every project, site and team organised.' },
  { icon: Wallet, title: 'Costs', text: 'Know what each project spends.' },
  { icon: TrendingUp, title: 'Progress', text: 'See how far each project has come.' },
]

export default function Landing() {
  const signedIn = !!getToken()
  const enter = signedIn ? '/dashboard' : '/login'
  const enterLabel = signedIn ? 'Open dashboard' : 'Sign in'

  const button =
    'inline-flex items-center justify-center rounded-full px-7 py-3 text-sm font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#176e63]/25'

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Top bar */}
      <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5 sm:px-8">
        <Link to="/" className="flex items-center gap-3">
          <span style={{ background: TEAL }} className="grid h-10 w-10 place-items-center rounded-full text-white">
            <HardHat size={19} />
          </span>
          <span style={{ color: TEAL }} className="text-lg font-semibold">E-terambere</span>
        </Link>
        <Link
          to={enter}
          style={{ background: TEAL }}
          onMouseEnter={e => (e.currentTarget.style.background = TEAL_HOVER)}
          onMouseLeave={e => (e.currentTarget.style.background = TEAL)}
          className={`${button} py-2.5`}
        >
          {enterLabel}
        </Link>
      </header>

      {/* Hero */}
      <section className="mx-auto max-w-3xl px-5 pb-24 pt-16 text-center sm:px-8 lg:pb-32 lg:pt-24">
        <h1 className="text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl lg:text-6xl">
          Construction project management, made simple.
        </h1>
        <p className="mx-auto mt-6 max-w-md text-base leading-relaxed text-slate-600 sm:text-lg">
          Follow your sites, teams and costs in one place.
        </p>
        <div className="mt-10 flex flex-wrap items-center justify-center gap-5">
          <Link
            to={enter}
            style={{ background: TEAL }}
            onMouseEnter={e => (e.currentTarget.style.background = TEAL_HOVER)}
            onMouseLeave={e => (e.currentTarget.style.background = TEAL)}
            className={button}
          >
            {enterLabel}
          </Link>
          <a href="#about" style={{ color: TEAL }} className="text-sm font-semibold hover:underline">
            Learn more
          </a>
        </div>
      </section>

      {/* What it does */}
      <section id="about" className="border-t border-slate-100 bg-[#f6f9f8]">
        <div className="mx-auto max-w-5xl px-5 py-20 sm:px-8 lg:py-24">
          <ul className="grid gap-12 text-center sm:grid-cols-3 sm:gap-8">
            {POINTS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex flex-col items-center">
                <span style={{ background: MINT, color: TEAL }} className="grid h-12 w-12 place-items-center rounded-2xl">
                  <Icon size={22} />
                </span>
                <h2 className="mt-5 text-lg font-semibold">{title}</h2>
                <p className="mt-2 max-w-[15rem] text-sm leading-relaxed text-slate-600">{text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Closing call to action */}
      <section className="px-5 py-20 sm:px-8">
        <div
          style={{ background: `linear-gradient(145deg, #1a7a6d 0%, ${DEEP} 100%)` }}
          className="mx-auto flex max-w-5xl flex-col items-center gap-6 rounded-3xl px-8 py-12 text-center text-white"
        >
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Ready to get started?</h2>
          <Link
            to={enter}
            style={{ color: DEEP }}
            className="inline-flex items-center justify-center rounded-full bg-white px-7 py-3 text-sm font-semibold transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/40"
          >
            {enterLabel}
          </Link>
        </div>
      </section>

      <footer className="border-t border-slate-100">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-6 text-xs text-slate-500 sm:px-8">
          <span>&copy; {new Date().getFullYear()} E-terambere</span>
          <span>Build. Manage. Grow together.</span>
        </div>
      </footer>
    </div>
  )
}
