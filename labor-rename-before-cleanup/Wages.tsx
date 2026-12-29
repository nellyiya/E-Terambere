import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Wallet, Plus, Pencil, X } from 'lucide-react'
import { errMsg } from '../lib/api'
import {
  createWageCategory,
  getWageCategories,
  updateWageCategory,
  type WageCategory,
  type WageCategoryInput,
} from '../services/wages'

const input = 'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20'
const money = (value: number) => `${value.toLocaleString('en-US')} RWF`

export default function Labor() {
  const qc = useQueryClient()
  const { data = [], isLoading, error, refetch } = useQuery({
    queryKey: ['wage-categories'],
    queryFn: getWageCategories,
  })

  const [editing, setEditing] = useState<WageCategory | null>(null)
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [form, setForm] = useState({ name: '', daily_wage: '', is_active: true })
  const [formError, setFormError] = useState('')

  const save = useMutation({
    mutationFn: async () => {
      const payload: WageCategoryInput = {
        name: form.name.trim(),
        daily_wage: Number(form.daily_wage),
        is_active: editing ? editing.is_active : true,
      }
      return editing
        ? updateWageCategory(editing.id, payload)
        : createWageCategory(payload)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['wage-categories'] })
      setEditing(null)
      setIsFormOpen(false)
      setForm({ name: '', daily_wage: '', is_active: true })
      setFormError('')
    },
    onError: (e) => setFormError(errMsg(e)),
  })

  const toggleActive = useMutation({
    mutationFn: (category: WageCategory) =>
      updateWageCategory(category.id, {
        name: category.name,
        daily_wage: category.daily_wage,
        is_active: !category.is_active,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['wage-categories'] }),
  })

  const startAdd = () => {
    setEditing(null)
    setIsFormOpen(true)
    setForm({ name: '', daily_wage: '', is_active: true })
    setFormError('')
  }

  const startEdit = (category: WageCategory) => {
    setEditing(category)
    setIsFormOpen(true)
    setForm({
      name: category.name,
      daily_wage: String(category.daily_wage),
      is_active: category.is_active,
    })
    setFormError('')
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setFormError('')
    if (form.name.trim().length < 1) {
      setFormError('Enter a category name.')
      return
    }
    const wage = Number(form.daily_wage)
    if (!Number.isSafeInteger(wage) || wage <= 0 || wage > 10_000_000) {
      setFormError('Enter a valid daily labor rate greater than zero.')
      return
    }
    save.mutate()
  }

  const activeCount = data.filter(x => x.is_active).length

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand/10 text-brand">
              <Wallet size={22} />
            </span>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Labor</h1>
              <p className="text-sm text-slate-500">Manage official daily labor rates for casual-worker categories.</p>
            </div>
          </div>
        </div>
        <button onClick={startAdd} className="inline-flex items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-white hover:opacity-90">
          <Plus size={17} /> Add category
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Total categories</p>
          <p className="mt-1 text-2xl font-semibold">{data.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Active categories</p>
          <p className="mt-1 text-2xl font-semibold">{activeCount}</p>
        </div>
      </div>

      {isFormOpen && (
        <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="mb-5 flex items-center justify-between">
            <h2 className="font-semibold">{editing ? 'Edit labor category' : 'Add labor category'}</h2>
            <button type="button" onClick={() => { setEditing(null); setIsFormOpen(false); setForm({ name: '', daily_wage: '', is_active: true }); setFormError('') }} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100" aria-label="Close form">
              <X size={19} />
            </button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">Category name
              <input className={input} value={form.name} onChange={e => setForm(v => ({ ...v, name: e.target.value }))} placeholder="e.g. Helpers" maxLength={100} />
            </label>
            <label className="block text-sm">Daily labor rate (RWF)
              <input className={input} type="number" min="1" max="10000000" step="1" value={form.daily_wage} onChange={e => setForm(v => ({ ...v, daily_wage: e.target.value }))} placeholder="e.g. 3000" />
            </label>
          </div>
          {formError && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{formError}</p>}
          <div className="mt-5 flex items-center gap-3">
            <button disabled={save.isPending} className="rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-white disabled:opacity-60">
              {save.isPending ? 'Saving...' : editing ? 'Save changes' : 'Add category'}
            </button>
            <button type="button" onClick={() => { setEditing(null); setIsFormOpen(false); setForm({ name: '', daily_wage: '', is_active: true }); setFormError('') }} className="rounded-full border border-slate-200 px-5 py-2.5 text-sm hover:bg-slate-50">
              Cancel
            </button>
          </div>
        </form>
      )}

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          Could not load labor categories. {errMsg(error)} <button onClick={() => refetch()} className="underline">Try again</button>
        </div>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="font-semibold">Casual-worker categories</h2>
            <p className="mt-1 text-sm text-slate-500">Rates are recorded per person, per working day.</p>
          </div>
          {isLoading ? (
            <p className="p-6 text-sm text-slate-500">Loading labor categories...</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">Category</th>
                    <th className="px-5 py-3 font-medium">Daily labor rate</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.map(category => (
                    <tr key={category.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-4 font-medium text-slate-800">{category.name}</td>
                      <td className="px-5 py-4 tabular-nums">{money(category.daily_wage)}</td>
                      <td className="px-5 py-4">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${category.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                          {category.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-2">
                          <button onClick={() => startEdit(category)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs hover:bg-slate-100">
                            <Pencil size={13} /> Edit
                          </button>
                          <button
                            disabled={toggleActive.isPending}
                            onClick={() => {
                              if (window.confirm(`${category.is_active ? 'Deactivate' : 'Reactivate'} ${category.name}?`)) toggleActive.mutate(category)
                            }}
                            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs hover:bg-slate-100 disabled:opacity-50"
                          >
                            {category.is_active ? 'Deactivate' : 'Reactivate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {data.length === 0 && <tr><td colSpan={4} className="px-5 py-8 text-center text-slate-500">No labor categories yet.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
          {toggleActive.error && <p className="border-t border-red-100 bg-red-50 px-5 py-3 text-sm text-red-700">{errMsg(toggleActive.error)}</p>}
        </section>
      )}
    </div>
  )
}

