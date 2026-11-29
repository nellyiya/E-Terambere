import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, Lock, Mail, ArrowRight, HardHat } from 'lucide-react'
import { errMsg } from '../lib/api'
import { getToken } from '../lib/auth'
import { emailOk } from '../lib/password'
import { login } from '../services/authApi'

// Matte dark green: flat colors, no gradients or glow
const GREEN = '#1e4a37'
const GREEN_HOVER = '#173b2c'

export default function Login() {
  const nav = useNavigate(), qc = useQueryClient(), [sp] = useSearchParams()
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/dashboard'
  const [email, setEmail] = useState(''), [pw, setPw] = useState(''), [show, setShow] = useState(false), [touched, setTouched] = useState(false)

  const m = useMutation({
    mutationFn: () => login(email.trim(), pw),
    onSuccess: () => {
      qc.clear()
      nav(from, { replace: true })
    }
  })

  if (getToken()) return <Navigate to="/dashboard" replace />

  const emailErr = touched && !emailOk(email) ? 'Enter a complete email address, like name@company.com.' : ''
  const pwErr = touched && !pw ? 'Enter your password.' : ''

  const field =
    'mt-1.5 flex items-center gap-2.5 rounded-xl border bg-white px-3.5 py-3 transition focus-within:border-[#1e4a37] focus-within:ring-2 focus-within:ring-[#1e4a37]/10'

  return (
    <div className="grid min-h-screen place-items-center bg-[#f3f5f3] p-4 sm:p-8">
      <div className="rise grid w-full max-w-4xl overflow-hidden rounded-3xl bg-white shadow-xl shadow-black/5 ring-1 ring-black/5 md:grid-cols-[1.05fr_1fr]">
        {/* ── Form side ── */}
        <form
          noValidate
          onSubmit={e => {
            e.preventDefault()
            setTouched(true)
            if (emailOk(email) && pw) m.mutate()
          }}
          className="flex flex-col justify-center px-7 py-10 sm:px-12 sm:py-14"
        >
          <div className="mb-9 flex items-center gap-3">
            <span style={{ background: GREEN }} className="grid h-11 w-11 place-items-center rounded-full text-white">
              <HardHat size={20} />
            </span>
            <span className="text-lg font-semibold text-[#1e4a37]">E-terambere</span>
          </div>

          <h1 className="text-3xl font-bold tracking-tight text-slate-900">Welcome back</h1>
          <p className="mt-1.5 text-sm text-slate-500">Sign in to your administrator account.</p>

          {sp.get('expired') && (
            <p role="status" className="mt-6 rounded-xl bg-amber-100 p-3 text-sm text-amber-700">
              Your session ended. Please sign in again.
            </p>
          )}

          <label className="mt-8 block text-sm font-medium text-slate-700">
            Email
            <div className={`${field} ${emailErr ? 'border-red-400' : 'border-slate-200'}`}>
              <Mail size={16} className="text-slate-400" />
              <input
                type="email"
                autoComplete="username"
                autoFocus
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="w-full bg-transparent text-sm font-normal outline-none placeholder:text-slate-400"
              />
            </div>
            {emailErr && <p className="mt-1 text-xs text-red-600">{emailErr}</p>}
          </label>

          <label className="mt-5 block text-sm font-medium text-slate-700">
            Password
            <div className={`${field} ${pwErr ? 'border-red-400' : 'border-slate-200'}`}>
              <Lock size={16} className="text-slate-400" />
              <input
                type={show ? 'text' : 'password'}
                autoComplete="current-password"
                value={pw}
                onChange={e => setPw(e.target.value)}
                placeholder="Enter your password"
                className="w-full bg-transparent text-sm font-normal outline-none placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={() => setShow(!show)}
                aria-label={show ? 'Hide password' : 'Show password'}
                aria-pressed={show}
                className="text-slate-400 transition hover:text-[#1e4a37]"
              >
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {pwErr && <p className="mt-1 text-xs text-red-600">{pwErr}</p>}
          </label>

          {m.error && (
            <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
              {errMsg(m.error)}
            </p>
          )}

          <button
            disabled={m.isPending}
            style={{ background: GREEN }}
            onMouseEnter={e => (e.currentTarget.style.background = GREEN_HOVER)}
            onMouseLeave={e => (e.currentTarget.style.background = GREEN)}
            className="group mt-8 flex w-full items-center justify-center gap-2.5 rounded-xl py-3.5 text-sm font-semibold text-white transition-colors duration-200 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1e4a37]/25 disabled:opacity-60"
          >
            <span>{m.isPending ? 'Signing in…' : 'Sign in'}</span>
            {!m.isPending && (
              <ArrowRight size={18} className="transition-transform duration-200 group-hover:translate-x-1" />
            )}
          </button>

          <p className="mt-6 text-center text-xs text-slate-500">
            Forgot your password? Contact your system administrator.
          </p>
        </form>

        {/* ── Dark green panel (hidden on mobile) ── */}
        <aside
          style={{ background: GREEN }}
          className="relative hidden flex-col items-center justify-center overflow-hidden px-10 text-center text-white md:flex"
        >
          {/* subtle matte shapes */}
          <div aria-hidden className="absolute -right-24 -top-24 h-72 w-72 rounded-full border-[28px] border-white/[0.05]" />
          <div aria-hidden className="absolute -bottom-28 -left-20 h-80 w-80 rounded-full bg-white/[0.04]" />

          <div className="relative">
            <span className="mx-auto mb-6 grid h-16 w-16 place-items-center rounded-2xl bg-white/10">
              <HardHat size={30} />
            </span>
            <h2 className="text-3xl font-bold leading-tight tracking-tight">
              Build. Manage.<br />Grow together.
            </h2>
            <div className="mx-auto mt-5 h-0.5 w-12 rounded-full bg-white/40" />
            <p className="mx-auto mt-5 max-w-[16rem] text-sm leading-relaxed text-white/70">
              Follow every site, report and cost of your construction projects in one place.
            </p>
          </div>
        </aside>
      </div>
    </div>
  )
}
