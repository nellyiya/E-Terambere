import { useState } from 'react'
import { Link } from 'react-router-dom'
import { authClient, errMsg } from '../lib/api'

export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await authClient.post('/forgot-password', { email: email.trim() })
      setSent(true)
    } catch (err) {
      setError(errMsg(err))
    } finally {
      setBusy(false)
    }
  }

  if (sent) return (
    <div className="grid min-h-screen place-items-center bg-slate-50 p-4">
      <div className="w-full max-w-sm space-y-4 rounded-3xl bg-white p-8 shadow-xl text-center">
        <p className="text-lg font-bold">Check your email</p>
        <p className="text-sm text-slate-500">
          If <strong>{email}</strong> is registered, a reset link has been sent. It expires in 1 hour.
        </p>
        <Link to="/login" className="block text-sm text-brand hover:underline">Back to sign in</Link>
      </div>
    </div>
  )

  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-3xl bg-white p-8 shadow-xl">
        <div>
          <h1 className="text-xl font-bold">Forgot password?</h1>
          <p className="mt-1 text-sm text-slate-500">Enter your email and we'll send you a reset link.</p>
        </div>

        <label className="block text-sm font-medium">
          Email address
          <input
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            autoComplete="email"
            required
            className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
        </label>

        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        <button
          disabled={busy || !email.trim()}
          className="w-full rounded-full bg-brand py-2.5 text-sm font-medium text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
        >
          {busy ? 'Sending…' : 'Send reset link'}
        </button>

        <p className="text-center text-sm text-slate-500">
          <Link to="/login" className="text-brand hover:underline">Back to sign in</Link>
        </p>
      </form>
    </div>
  )
}
