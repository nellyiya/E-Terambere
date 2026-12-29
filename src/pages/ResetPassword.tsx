import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { authClient, errMsg } from '../lib/api'
import { checkPassword } from '../lib/password'

export default function ResetPassword() {
  const [sp] = useSearchParams()
  const token = sp.get('token') ?? ''
  const nav = useNavigate()
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  const pwErr = pw ? checkPassword(pw) : ''
  const confirmErr = confirm && confirm !== pw ? 'Passwords do not match.' : ''

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (pwErr || confirmErr || !pw) return
    setBusy(true)
    setError('')
    try {
      await authClient.post('/reset-password', { token, new_password: pw })
      setDone(true)
    } catch (err) {
      setError(errMsg(err))
    } finally {
      setBusy(false)
    }
  }

  if (!token) return (
    <div className="grid min-h-screen place-items-center p-4">
      <p className="text-sm text-red-600">Invalid link. Please request a new reset link.</p>
    </div>
  )

  if (done) return (
    <div className="grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-sm space-y-4 text-center">
        <p className="text-lg font-semibold">Password changed!</p>
        <p className="text-sm text-slate-500">You can now sign in with your new password.</p>
        <button onClick={() => nav('/login')} className="rounded-full bg-brand px-6 py-2 text-sm font-medium text-white">Go to sign in</button>
      </div>
    </div>
  )

  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-3xl bg-white p-8 shadow-xl">
        <div>
          <h1 className="text-xl font-bold">Choose a new password</h1>
          <p className="mt-1 text-sm text-slate-500">Your new password must be at least 12 characters.</p>
        </div>

        <label className="block text-sm font-medium">
          New password
          <input
            type="password"
            value={pw}
            onChange={e => setPw(e.target.value)}
            autoComplete="new-password"
            className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
          {pwErr && <p className="mt-1 text-xs text-red-600">{pwErr}</p>}
        </label>

        <label className="block text-sm font-medium">
          Confirm password
          <input
            type="password"
            value={confirm}
            onChange={e => setConfirm(e.target.value)}
            autoComplete="new-password"
            className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
          {confirmErr && <p className="mt-1 text-xs text-red-600">{confirmErr}</p>}
        </label>

        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        <button
          disabled={busy || !!pwErr || !!confirmErr || !pw || !confirm}
          className="w-full rounded-full bg-brand py-2.5 text-sm font-medium text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
        >
          {busy ? 'Saving…' : 'Save new password'}
        </button>
      </form>
    </div>
  )
}
