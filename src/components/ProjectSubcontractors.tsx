import { Fragment, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import ConfirmDialog from './ConfirmDialog'
import CostFormDialog from './CostFormDialog'
import { money, num, rateNum } from './GroupTable'
import { errMsg } from '../lib/api'
import { PeriodFilter, dmy, usePeriod } from '../lib/period'
import { createSub, createSubCost, deleteSub, deleteSubCost, getSection, mgmtKeys, periodReady, updateSub, updateSubCost, type SubCost, type SubGroup, type SubInput } from '../services/managementApi'
const cls = 'mt-1 w-full rounded-lg border px-3 py-2 text-sm'
type Dlg = { k: 'sub'; s?: SubGroup } | { k: 'delsub'; s: SubGroup } | { k: 'cost'; s: SubGroup; c?: SubCost } | { k: 'delcost'; c: SubCost } | null
function SubDialog({ id, sub, onClose }: { id: string; sub?: SubGroup; onClose: () => void }) {
  const qc = useQueryClient(), [t, setT] = useState(false), [ask, setAsk] = useState(false)
  const [v, setV] = useState({
    number: sub?.number ?? '',
    name: sub?.name ?? '',
    scope: sub?.scope ?? '',
    unit: sub?.unit ?? 'm',
    rate: sub?.rate != null ? String(sub.rate) : '',
    amount: sub ? String(sub.agreed_amount) : ''
  })
  const rate = Number(v.rate), amount = Number(v.amount), err: Record<string, string> = {}
  if (!v.number.trim()) err.number = 'Enter the subcontractor number.'
  if (v.name.trim().length < 2) err.name = 'Enter the contractor or company name.'
  if (v.scope.trim().length < 2) err.scope = 'Enter a description.'
  if (!Number.isFinite(rate) || rate <= 0) err.rate = 'Enter a valid rate above 0.'
  if (!Number.isFinite(amount) || amount <= 0) err.amount = 'Enter a valid agreed amount above 0.'

  const input = (): SubInput => ({
    number: v.number.trim(),
    name: v.name.trim(),
    scope: v.scope.trim(),
    unit: v.unit as SubInput['unit'],
    rate,
    agreedAmount: amount
  })

  const m = useMutation({
    mutationFn: () => (sub ? updateSub(sub.id, input()) : createSub(id, input())),
    onSuccess: () => { mgmtKeys.forEach(k => qc.invalidateQueries({ queryKey: [k] })); onClose() }
  })

  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value })
  const border = (k: string) => t && err[k] ? 'border-red-400' : 'border-slate-200'
  const ErrorText = ({ field }: { field: string }) => t && err[field] ? <p className="mt-1 text-xs text-red-600">{err[field]}</p> : null

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label={sub ? 'Edit subcontractor' : 'Add subcontractor'}>
      <form noValidate onSubmit={e => { e.preventDefault(); setT(true); if (!Object.keys(err).length) { m.reset(); setAsk(true) } }} className="max-h-[92vh] w-full max-w-xl space-y-4 overflow-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{sub ? `Edit ${sub.name}` : 'Add subcontractor'}</h2>
          <button type="button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            Subcontractor No.
            <input value={v.number} onChange={set('number')} className={`${cls} ${border('number')}`} placeholder="Enter subcontractor number" />
            <ErrorText field="number" />
          </label>
          <label className="block text-sm">
            Contractor / Company
            <input value={v.name} onChange={set('name')} autoFocus className={`${cls} ${border('name')}`} />
            <ErrorText field="name" />
          </label>
        </div>

        <label className="block text-sm">
          Description
          <input value={v.scope} onChange={set('scope')} className={`${cls} ${border('scope')}`} placeholder="Describe the subcontracted work" />
          <ErrorText field="scope" />
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            Unit
            <select value={v.unit} onChange={set('unit')} className={`${cls} border-slate-200`}>
              {['m', 'm2', 'm3', 'kg', 'Ls', 'pcs'].map(u => <option key={u} value={u}>{u}</option>)}
            </select>
          </label>
          <label className="block text-sm">
            Rate (RWF)
            <input type="number" min="0.01" step="0.00001" value={v.rate} onChange={set('rate')} className={`${cls} ${border('rate')}`} />
            <ErrorText field="rate" />
          </label>
        </div>

        <label className="block text-sm">
          Agreed Amount (RWF)
          <input type="number" min="0.01" step="0.01" value={v.amount} onChange={set('amount')} className={`${cls} ${border('amount')}`} />
          <ErrorText field="amount" />
        </label>

        <p className="text-xs text-slate-500">The agreed amount is not counted as spending. Spending is calculated from the dated cost records added under each subcontractor.</p>

        {m.error && !ask && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{errMsg(m.error)}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border px-4 py-2 text-sm">Cancel</button>
          <button disabled={m.isPending} className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60">{sub ? 'Save changes' : 'Add subcontractor'}</button>
        </div>

        {ask && <ConfirmDialog title={sub ? `Save changes to ${sub.name}?` : 'Add this subcontractor?'} confirmLabel={sub ? 'Yes, save changes' : 'Yes, add subcontractor'} busy={m.isPending} error={m.error ? errMsg(m.error) : undefined} onConfirm={() => m.mutate()} onCancel={() => { m.reset(); setAsk(false) }}>{v.name.trim()} · agreed {num(amount)} RWF.</ConfirmDialog>}
      </form>
    </div>
  )
}
export default function ProjectSubcontractors({ id }: { id: string }) {
  const p = usePeriod(), qc = useQueryClient(), [dlg, setDlg] = useState<Dlg>(null)
  const q = useQuery({ queryKey: ['section', id, 'subcontractors', p], queryFn: () => getSection<{ groups: SubGroup[] }>(id, 'subcontractors', p), enabled: periodReady(p), placeholderData: keepPreviousData })
  const after = () => { mgmtKeys.forEach(k => qc.invalidateQueries({ queryKey: [k] })); setDlg(null) }
  const delSub = useMutation({ mutationFn: (sid: number) => deleteSub(sid), onSuccess: after }), delCost = useMutation({ mutationFn: (cid: number) => deleteSubCost(cid), onSuccess: after })
  const g = q.data?.groups ?? [], sum = (f: (s: SubGroup) => number) => g.reduce((a, s) => a + f(s), 0)
  return (<div className="space-y-5"><div className="flex items-start justify-between gap-4"><PeriodFilter resolved={q.data?.period} />
      <button onClick={() => setDlg({ k: 'sub' })} className="flex shrink-0 items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-white"><Plus size={16} />Add Subcontractor</button></div>
    <p className="text-xs text-slate-500">Added and managed by the Admin only. Only the dated cost records count as spending, never the whole agreed amount.</p>
    <div className="grid grid-cols-4 gap-4">{([['Subcontractors', String(g.length)], ['Agreed in total', money(sum(s => s.agreed_amount))], ['Spent in this period', money(sum(s => s.spent_in_period))], ['Spent in total', money(sum(s => s.spent_total))]] as [string, string][]).map(([l, v]) =>
      <div key={l} className="border-l-2 border-brand/40 py-1 pl-4"><p className="text-sm text-slate-500">{l}</p><p className="mt-1 text-xl font-semibold tnum">{v}</p></div>)}</div>
    {q.error ? <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">{errMsg(q.error)} <button onClick={() => q.refetch()} className="underline">Try again</button></div> : q.isLoading ? <p className="text-sm text-slate-500">Loadingâ€¦</p>
      : !g.length ? <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-500">No subcontractors yet. Click Add Subcontractor to add the first one.</div>
      : <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[950px] text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              {['Subcontractor No.', 'Contractor / Company', 'Description', 'Unit', 'Agreed Amount (RWF)', 'Rate (RWF)', 'Actions'].map(h =>
                <th key={h} className="px-4 py-3 font-medium">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {g.map(s => (
              <Fragment key={s.id}>
                <tr className="border-t border-slate-100">
                  <td className="px-4 py-3 font-medium">{s.number || '—'}</td>
                  <td className="px-4 py-3 font-medium">{s.name}</td>
                  <td className="px-4 py-3">{s.scope}</td>
                  <td className="px-4 py-3">{s.unit ?? '—'}</td>
                  <td className="px-4 py-3 text-right tnum">{money(s.agreed_amount)}</td>
                  <td className="px-4 py-3 text-right tnum">{s.rate != null ? rateNum(s.rate) : '—'}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <button onClick={() => setDlg({ k: 'cost', s })} className="mr-3 text-brand">Add cost</button>
                    <button onClick={() => setDlg({ k: 'sub', s })} className="mr-3 text-brand">Edit</button>
                    <button onClick={() => { delSub.reset(); setDlg({ k: 'delsub', s }) }} className="text-red-700">Delete</button>
                  </td>
                </tr>
                <tr className="border-t border-slate-100 bg-slate-50/60">
                  <td colSpan={7} className="px-4 py-4">
                    <div className="mb-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                      {([
                        ['Spent in this period', money(s.spent_in_period), ''],
                        ['Spent in total', money(s.spent_total), ''],
                        [s.over_agreed ? 'Over the agreed amount by' : 'Remaining', money(Math.abs(s.remaining)), s.over_agreed ? 'text-red-700' : '']
                      ] as [string, string, string][]).map(([label, value, color]) =>
                        <div key={label}>
                          <p className="text-xs text-slate-500">{label}</p>
                          <p className={`font-medium tnum ${color}`}>{value}</p>
                        </div>
                      )}
                    </div>
                    <p className="mb-2 text-xs font-semibold text-slate-600">Dated Cost Records</p>
                    {s.records.length > 0 ? (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[600px] text-xs">
                          <thead className="text-slate-500">
                            <tr>
                              {['Date', 'Description', 'Quantity × Rate', 'Amount (RWF)', 'Actions'].map(h =>
                                <th key={h} className={`py-2 pr-4 font-medium ${h === 'Amount (RWF)' ? 'text-right' : 'text-left'}`}>{h}</th>)}
                            </tr>
                          </thead>
                          <tbody>
                            {s.records.map(c => (
                              <tr key={c.id} className="border-t border-slate-200">
                                <td className="py-2 pr-4">{dmy(c.date)}</td>
                                <td className="pr-4">{c.description}{c.notes && <span className="block text-slate-500">{c.notes}</span>}</td>
                                <td className="pr-4 text-slate-500">{c.quantity !== null ? `${num(c.quantity)} ${c.unit ?? ''} × ${num(c.rate ?? 0)}` : '—'}</td>
                                <td className="pr-4 text-right tnum">{money(c.amount)}</td>
                                <td className="space-x-3 whitespace-nowrap text-right">
                                  <button onClick={() => setDlg({ k: 'cost', s, c })} className="text-brand">Edit</button>
                                  <button onClick={() => { delCost.reset(); setDlg({ k: 'delcost', c }) }} className="text-red-700">Delete</button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : <p className="text-xs text-slate-500">No cost records in this period.</p>}
                  </td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>}
    {dlg?.k === 'sub' && <SubDialog id={id} sub={dlg.s} onClose={() => setDlg(null)} />}
    {dlg?.k === 'cost' && <CostFormDialog title={dlg.c ? 'Edit cost record' : `Add cost record Â· ${dlg.s.name}`} noun="cost record" save={x => (dlg.c ? updateSubCost(dlg.c.id, { costDate: x.costDate, description: x.description, quantity: x.quantity, unit: x.unit, rate: x.rate, amount: x.amount, notes: x.notes }) : createSubCost(dlg.s.id, { costDate: x.costDate, description: x.description, quantity: x.quantity, unit: x.unit, rate: x.rate, amount: x.amount, notes: x.notes }))}
      initial={dlg.c ? { description: dlg.c.description, costDate: dlg.c.date, quantity: dlg.c.quantity, unit: dlg.c.unit ?? '', rate: dlg.c.rate, amount: dlg.c.amount, notes: dlg.c.notes ?? '' } : undefined} onClose={() => setDlg(null)} />}
    {dlg?.k === 'delsub' && <ConfirmDialog danger title={`Delete ${dlg.s.name}?`} confirmLabel="Yes, delete it" busy={delSub.isPending} error={delSub.error ? errMsg(delSub.error) : undefined} onConfirm={() => delSub.mutate(dlg.s.id)} onCancel={() => setDlg(null)}>A subcontractor with any cost history cannot be deleted. Change its status to Terminated instead. Only subcontractors without cost records can be deleted.</ConfirmDialog>}
    {dlg?.k === 'delcost' && <ConfirmDialog danger title="Delete this cost record?" confirmLabel="Yes, delete it" busy={delCost.isPending} error={delCost.error ? errMsg(delCost.error) : undefined} onConfirm={() => delCost.mutate(dlg.c.id)} onCancel={() => setDlg(null)}>{dlg.c.description} Â· {num(dlg.c.amount)} RWF. The project's totals will drop by this amount.</ConfirmDialog>}</div>)
}





