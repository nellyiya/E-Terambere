import { Fragment, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X, Trash2, ChevronDown, ChevronUp, Search, FileText, Send, CheckCircle2, Wallet } from 'lucide-react'
import { errMsg } from '../lib/api'
import { formatDecimal } from '../lib/decimal'
import { dmy } from '../lib/period'
import { rwf } from '../services/costs'
import { mgmtKeys } from '../services/managementApi'
import { projectChangedKeys } from '../services/projectsApi'
import {
  listInvoices,
  listBillingItems,
  createInvoice,
  updateInvoice,
  markInvoicePaid,
  deleteInvoice,
  type Invoice,
  type InvoiceRow,
  type InvoiceStatus,
} from '../services/invoiceApi'

const cls = 'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm'
const cell = 'border border-slate-200 px-2 py-1.5'
const num = `${cell} whitespace-nowrap text-right tnum`

const statusColor: Record<InvoiceStatus, string> = {
  Draft: 'bg-slate-100 text-slate-600',
  Submitted: 'bg-amber-100 text-amber-700',
  Paid: 'bg-emerald-100 text-emerald-700',
}

const n = (v: string | null | undefined) => Number(v) || 0
const fmt = (v: number) => formatDecimal(String(Number(v.toFixed(4))))

function SheetHead() {
  const th = `${cell} font-medium`
  return (
    <thead className="bg-slate-50 text-xs text-slate-500">
      <tr>
        {['Item', 'Description', 'Unit', 'BOQ Qty', 'Rate', 'BOQ Amount'].map(h => <th key={h} rowSpan={2} className={th}>{h}</th>)}
        <th colSpan={3} className={th}>Quantity executed</th>
        <th colSpan={3} className={th}>Amount executed (RWF)</th>
      </tr>
      <tr>
        {['q', 'a'].flatMap(g => ['Previous', 'Present', 'Cumulative'].map(h => <th key={g + h} className={th}>{h}</th>))}
      </tr>
    </thead>
  )
}

function Totals({ previous, present }: { previous: number; present: number }) {
  return (
    <tfoot>
      <tr className="bg-slate-50 font-semibold">
        <td colSpan={9} className={`${cell} text-right`}>Total (RWF)</td>
        <td className={num}>{fmt(previous)}</td>
        <td className={num}>{fmt(present)}</td>
        <td className={num}>{fmt(previous + present)}</td>
      </tr>
    </tfoot>
  )
}

interface SheetValues {
  item_no: string | null
  description: string
  unit: string
  boq_quantity: string | null
  rate: string
  previous_quantity: string
  previous_amount: string
}

function SheetRow({ row, quantity, amount, input }: { row: SheetValues; quantity: number; amount: number; input?: React.ReactNode }) {
  const cumulative = n(row.previous_quantity) + quantity
  const over = row.boq_quantity !== null && cumulative > n(row.boq_quantity)
  return (
    <tr>
      <td className={cell}>{row.item_no ?? '–'}</td>
      <td className={`${cell} min-w-56`}>{row.description}</td>
      <td className={cell}>{row.unit}</td>
      <td className={num}>{row.boq_quantity === null ? '–' : fmt(n(row.boq_quantity))}</td>
      <td className={num}>{fmt(n(row.rate))}</td>
      <td className={num}>{row.boq_quantity === null ? '–' : fmt(n(row.boq_quantity) * n(row.rate))}</td>
      <td className={num}>{fmt(n(row.previous_quantity))}</td>
      <td className={num}>{input ?? fmt(quantity)}</td>
      <td className={`${num} ${over ? 'font-semibold text-red-700' : ''}`} title={over ? 'Above the BOQ quantity' : undefined}>{fmt(cumulative)}</td>
      <td className={num}>{fmt(n(row.previous_amount))}</td>
      <td className={num}>{fmt(amount)}</td>
      <td className={num}>{fmt(n(row.previous_amount) + amount)}</td>
    </tr>
  )
}

interface Extra { description: string; unit: string; quantity: string; rate: string }

function InvoiceDialog({
  code,
  invoice,
  onClose,
}: {
  code: string
  invoice?: Invoice
  onClose: () => void
}) {
  const qc = useQueryClient()
  const [invoiceNo, setInvoiceNo] = useState(invoice?.invoice_no ?? '')
  const [invoiceDate, setInvoiceDate] = useState(invoice?.invoice_date ?? new Date().toLocaleDateString('en-CA'))
  const [status, setStatus] = useState<InvoiceStatus>(invoice?.status ?? 'Draft')
  const [notes, setNotes] = useState(invoice?.notes ?? '')
  const billed: InvoiceRow[] = invoice?.lines.filter(l => n(l.quantity) !== 0) ?? []
  const [present, setPresent] = useState<Record<number, string>>(
    () => Object.fromEntries(billed.flatMap(l => l.boq_item_id === null ? [] : [[l.boq_item_id, l.quantity]]))
  )
  const [extras, setExtras] = useState<Extra[]>(
    () => billed.filter(l => l.boq_item_id === null).map(l => ({ description: l.description, unit: l.unit, quantity: l.quantity, rate: l.rate }))
  )
  const [search, setSearch] = useState('')
  const [touched, setTouched] = useState(false)

  const items = useQuery({ queryKey: ['invoice-items', code, invoice?.id ?? 'new'], queryFn: () => listBillingItems(code, invoice?.id), staleTime: 0 })
  // A line already on the invoice keeps the rate and BOQ quantity it was billed with.
  const rows = (items.data ?? []).map(item => {
    const saved = billed.find(l => l.boq_item_id === item.boq_item_id)
    return saved ? { ...item, rate: saved.rate, boq_quantity: saved.boq_quantity } : item
  })
  const term = search.trim().toLowerCase()
  const shown = rows.filter(r => !term || `${r.item_no} ${r.description} ${r.group}`.toLowerCase().includes(term))

  const extraDone = (l: Extra) => l.description.trim().length > 1 && l.unit.trim() && n(l.quantity) !== 0 && n(l.rate) > 0
  const extraBlank = (l: Extra) => !l.description.trim() && !l.unit.trim() && !l.quantity && !l.rate
  const lines = [
    ...rows.filter(r => n(present[r.boq_item_id]) !== 0)
      .map(r => ({ boq_item_id: r.boq_item_id, description: '', unit: '', quantity: present[r.boq_item_id], rate: '0' })),
    ...extras.filter(extraDone).map(l => ({ boq_item_id: null, ...l })),
  ]
  const unfinished = extras.some(l => !extraDone(l) && !extraBlank(l))
  const canSave = invoiceNo.trim() && invoiceDate && lines.length > 0 && !unfinished && items.isSuccess

  const previousTotal = rows.reduce((s, r) => s + n(r.previous_amount), 0)
  const presentTotal = rows.reduce((s, r) => s + n(present[r.boq_item_id]) * n(r.rate), 0)
    + extras.reduce((s, l) => s + n(l.quantity) * n(l.rate), 0)

  const setExtra = (i: number, key: keyof Extra, val: string) =>
    setExtras(prev => prev.map((l, idx) => idx === i ? { ...l, [key]: val } : l))

  const fillVerified = () => setPresent(prev => {
    const next = { ...prev }
    rows.forEach(r => {
      const due = n(r.verified_quantity) - n(r.previous_quantity)
      if (!next[r.boq_item_id] && due > 0) next[r.boq_item_id] = String(Number(due.toFixed(10)))
    })
    return next
  })

  const m = useMutation({
    mutationFn: () => {
      const body = { invoice_no: invoiceNo.trim(), invoice_date: invoiceDate, status, notes: notes.trim(), lines }
      return invoice ? updateInvoice(invoice.id, body) : createInvoice(code, body)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['invoices', code] })
      qc.invalidateQueries({ queryKey: ['invoice-items', code] })
      ;[...mgmtKeys, ...projectChangedKeys].forEach(k => qc.invalidateQueries({ queryKey: [k] }))
      onClose()
    },
  })

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 overflow-y-auto" role="dialog" aria-modal="true">
      <form
        noValidate
        onSubmit={e => { e.preventDefault(); setTouched(true); if (canSave) m.mutate() }}
        className="w-full min-w-0 max-w-[96vw] space-y-5 rounded-2xl bg-white p-6 shadow-xl my-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{invoice ? 'Edit invoice' : 'New invoice'}</h2>
          <button type="button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="block text-sm">
            Invoice No.
            <input
              autoFocus
              value={invoiceNo}
              onChange={e => setInvoiceNo(e.target.value)}
              placeholder="e.g. INV-001"
              className={`${cls} ${touched && !invoiceNo.trim() ? 'border-red-400' : ''}`}
            />
            {touched && !invoiceNo.trim() && <p className="mt-1 text-xs text-red-600">Required.</p>}
          </label>

          <label className="block text-sm">
            Invoice Date
            <input
              type="date"
              value={invoiceDate}
              onChange={e => setInvoiceDate(e.target.value)}
              className={cls}
            />
          </label>

          <label className="block text-sm">
            Status
            <select value={status} onChange={e => setStatus(e.target.value as InvoiceStatus)} className={cls}>
              <option value="Draft">Draft</option>
              <option value="Submitted">Submitted</option>
              <option value="Paid">Paid</option>
            </select>
          </label>
        </div>

        <label className="block text-sm">
          Notes (optional)
          <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} className={cls} />
        </label>

        {/* BOQ items */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => e.key === 'Enter' && e.preventDefault()} placeholder="Search BOQ items…" className="w-full max-w-xs rounded-lg border border-slate-200 px-3 py-1.5 text-sm" />
            <div className="flex gap-4 text-xs text-brand">
              <button type="button" onClick={fillVerified} className="hover:underline">Fill from verified work</button>
              <button type="button" onClick={() => setExtras(p => [...p, { description: '', unit: '', quantity: '', rate: '' }])} className="flex items-center gap-1 hover:underline">
                <Plus size={13} /> Add line outside BOQ
              </button>
            </div>
          </div>

          {items.isLoading ? <p className="text-sm text-slate-500">Loading BOQ…</p>
            : items.error ? <p className="text-sm text-red-700">{errMsg(items.error)} <button type="button" onClick={() => items.refetch()} className="underline">Try again</button></p>
            : (
              <div className="max-h-[50vh] overflow-auto">
                {!rows.length && <p className="mb-2 text-sm text-slate-500">This project has no BOQ items yet. Add them in the BOQ tab.</p>}
                <table className="w-full border-collapse text-sm">
                  <SheetHead />
                  <tbody>
                    {shown.map((r, i) => (
                      <Fragment key={r.boq_item_id}>
                        {r.group !== shown[i - 1]?.group && <tr><td colSpan={12} className={`${cell} bg-slate-50 font-semibold`}>{r.group}</td></tr>}
                        <SheetRow
                          row={r}
                          quantity={n(present[r.boq_item_id])}
                          amount={n(present[r.boq_item_id]) * n(r.rate)}
                          input={
                            <input
                              type="number" step="any"
                              aria-label={`Present quantity for item ${r.item_no}`}
                              value={present[r.boq_item_id] ?? ''}
                              onChange={e => setPresent(p => ({ ...p, [r.boq_item_id]: e.target.value }))}
                              className="w-24 rounded border border-brand/50 px-2 py-1 text-right text-sm"
                            />
                          }
                        />
                      </Fragment>
                    ))}
                  </tbody>
                  <Totals previous={previousTotal} present={presentTotal} />
                </table>
              </div>
            )}

          {extras.map((l, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              {(['description', 'unit', 'quantity', 'rate'] as const).map(k => (
                <input
                  key={k}
                  type={k === 'quantity' || k === 'rate' ? 'number' : 'text'} step="any"
                  value={l[k]}
                  onChange={e => setExtra(i, k, e.target.value)}
                  placeholder={{ description: 'Description (outside BOQ)', unit: 'Unit', quantity: 'Present qty', rate: 'Rate (RWF)' }[k]}
                  className={`rounded border border-slate-200 px-2 py-1 text-sm ${k === 'description' ? 'min-w-56 flex-1' : 'w-28'}`}
                />
              ))}
              <button type="button" onClick={() => setExtras(p => p.filter((_, x) => x !== i))} aria-label="Remove line" className="text-red-500 hover:text-red-700"><Trash2 size={14} /></button>
            </div>
          ))}

          {touched && unfinished && <p className="text-xs text-red-600">Complete or remove the lines outside the BOQ.</p>}
          {touched && lines.length === 0 && <p className="text-xs text-red-600">Enter a present quantity for at least one item.</p>}
        </div>

        {m.error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{errMsg(m.error)}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border px-4 py-2 text-sm">Cancel</button>
          <button disabled={m.isPending} className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
            {m.isPending ? 'Saving...' : invoice ? 'Save changes' : 'Create invoice'}
          </button>
        </div>
      </form>
    </div>
  )
}

const GRADIENT = { background: 'linear-gradient(145deg, #2fae9d 0%, #1c8578 52%, #0f4a43 100%)' }

export default function ProjectInvoices({ id, name }: { id: string; name: string }) {
  const qc = useQueryClient()
  const [dlg, setDlg] = useState<{ kind: 'new' } | { kind: 'edit'; invoice: Invoice } | null>(null)
  const [expanded, setExpanded] = useState<number | null>(null)
  const [deleting, setDeleting] = useState<Invoice | null>(null)

  const q = useQuery({ queryKey: ['invoices', id], queryFn: () => listInvoices(id) })
  const invoices = q.data ?? []
  const draft = invoices.find(i => i.status === 'Draft')

  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<InvoiceStatus | ''>('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [sort, setSort] = useState('newest')
  const filtered = !!(search.trim() || status || from || to)
  const clear = () => { setSearch(''); setStatus(''); setFrom(''); setTo('') }
  // The server sends newest first.
  const matching = invoices.filter(i =>
    i.invoice_no.toLowerCase().includes(search.trim().toLowerCase())
    && (!from || i.invoice_date >= from)
    && (!to || i.invoice_date <= to))
  const shown = matching.filter(i => !status || i.status === status)
  if (sort === 'oldest') shown.reverse()
  if (sort === 'high') shown.sort((a, b) => n(b.total) - n(a.total))
  if (sort === 'low') shown.sort((a, b) => n(a.total) - n(b.total))
  const field = 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-brand'

  const paid = useMutation({
    mutationFn: (inv: Invoice) => markInvoicePaid(inv.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['invoices', id] })
      ;[...mgmtKeys, ...projectChangedKeys].forEach(k => qc.invalidateQueries({ queryKey: [k] }))
    },
  })

  const del = useMutation({
    mutationFn: (inv: Invoice) => deleteInvoice(inv.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['invoices', id] })
      qc.invalidateQueries({ queryKey: ['invoice-items', id] })
      ;[...mgmtKeys, ...projectChangedKeys].forEach(k => qc.invalidateQueries({ queryKey: [k] }))
      setDeleting(null)
    },
  })

  const totalInvoiced = shown.reduce((sum, inv) => sum + (inv.status === 'Draft' ? 0 : n(inv.total)), 0)

  const stats = [
    ...([['Draft', FileText], ['Submitted', Send], ['Paid', CheckCircle2]] as const).map(([st, icon]) => {
      const list = matching.filter(i => i.status === st)
      return { label: `${st} · ${list.length}`, value: list.reduce((sum, i) => sum + n(i.total), 0), icon, st: st as InvoiceStatus | '' }
    }),
    { label: filtered ? `Total invoiced · ${shown.length} of ${invoices.length}` : 'Total invoiced', value: totalInvoiced, icon: Wallet, st: '' as InvoiceStatus | '' },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-brand text-white"><FileText size={22} /></span>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold capitalize">{name.toLowerCase()}</h1>
            <p className="text-sm text-slate-500">Client invoices raised for this project</p>
          </div>
        </div>
        <button
          onClick={() => setDlg({ kind: 'new' })}
          disabled={!q.isSuccess || !!draft}
          title={draft ? `Submit or delete draft ${draft.invoice_no} first` : undefined}
          className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
        >
          <Plus size={16} />New Invoice
        </button>
      </div>

      {invoices.length > 0 && (
        <>
          <div className="card-shadow grid grid-cols-2 gap-2 rounded-3xl border border-slate-200 bg-white p-4 xl:grid-cols-4">
            {stats.map(({ label, value, icon: Icon, st }) => {
              const inner = (
                <>
                  <span style={GRADIENT} className="grid h-14 w-14 shrink-0 place-items-center rounded-full text-white shadow-md shadow-brand/30"><Icon size={22} /></span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-slate-500">{label}</span>
                    <span className="block text-lg font-bold text-brand tnum">{rwf(value)}</span>
                  </span>
                </>
              )
              const box = 'flex items-center gap-3 rounded-2xl p-3 text-left'
              return st
                ? <button key={label} type="button" aria-pressed={status === st} onClick={() => setStatus(status === st ? '' : st)} className={`${box} transition hover:bg-slate-50 ${status === st ? 'bg-brand/10 ring-2 ring-brand/30' : ''}`}>{inner}</button>
                : <div key={label} className={box}>{inner}</div>
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
            <div className="relative min-w-52 flex-1">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={e => setSearch(e.target.value)} aria-label="Search by invoice number" placeholder="Search invoice number…" className={`${field} w-full pl-9`} />
            </div>
            <label className="flex items-center gap-2">From
              <input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} className={field} />
            </label>
            <label className="flex items-center gap-2">To
              <input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} className={field} />
            </label>
            <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort order" className={field}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="high">Highest amount</option>
              <option value="low">Lowest amount</option>
            </select>
            {filtered && <button type="button" onClick={clear} className="text-brand hover:underline">Clear filters</button>}
          </div>
        </>
      )}

      {draft && <p className="text-sm text-amber-700">Submit or delete draft {draft.invoice_no} before starting the next invoice.</p>}
      {paid.error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{errMsg(paid.error)}</p>}
      {q.error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          {errMsg(q.error)} <button onClick={() => q.refetch()} className="underline">Try again</button>
        </div>
      )}

      {q.isLoading ? <p className="text-sm text-slate-500">Loading invoices…</p>
        : !shown.length ? (
          <div className="rounded-2xl border border-dashed border-slate-300 p-12 text-center text-slate-500">
            {invoices.length ? 'No invoices match these filters.' : 'No invoices yet. Click "New Invoice" to create the first one.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2 xl:grid-cols-3">
            {shown.map(inv => (
              <div key={inv.id} className={`card-shadow rounded-3xl border border-slate-200 bg-white p-5 transition hover:shadow-lg ${expanded === inv.id ? 'col-span-full' : ''}`}>
                <div className="flex items-start gap-3">
                  <span style={GRADIENT} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-white shadow-md shadow-brand/30"><FileText size={19} /></span>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-base font-semibold leading-7">{inv.invoice_no}</h3>
                    <p className="text-sm text-slate-500">{dmy(inv.invoice_date)} · {inv.lines.filter(l => n(l.quantity) !== 0).length} billed</p>
                  </div>
                  <span className={`shrink-0 rounded-full px-3 py-0.5 text-xs font-medium ${statusColor[inv.status]}`}>{inv.status}</span>
                </div>

                <dl className="mt-5 space-y-2 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-slate-500">This invoice</dt>
                    <dd className="text-lg font-bold text-brand tnum">{rwf(n(inv.total))}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-slate-500">Previous</dt>
                    <dd className="font-medium tnum">{rwf(n(inv.previous_total))}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-slate-500">{inv.status === 'Draft' ? 'Cumulative if submitted' : 'Cumulative'}</dt>
                    <dd className="font-medium tnum">{rwf(n(inv.previous_total) + n(inv.total))}</dd>
                  </div>
                </dl>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs">
                  <button type="button" aria-expanded={expanded === inv.id} onClick={() => setExpanded(expanded === inv.id ? null : inv.id)} className="flex items-center gap-1 font-medium text-brand">
                    {expanded === inv.id ? <>Hide details <ChevronUp size={14} /></> : <>View details <ChevronDown size={14} /></>}
                  </button>
                  <div className="flex gap-3">
                    {inv.status === 'Submitted' && <button disabled={paid.isPending} onClick={() => paid.mutate(inv)} className="text-emerald-700 hover:underline">Mark paid</button>}
                    {inv.latest && <button onClick={() => setDlg({ kind: 'edit', invoice: inv })} className="text-brand hover:underline">Edit</button>}
                    {inv.latest && <button onClick={() => { del.reset(); setDeleting(inv) }} className="text-red-600 hover:underline">Delete</button>}
                  </div>
                </div>

                {expanded === inv.id && (
                  <div className="mt-4">
                  {inv.notes && <p className="mb-3 mt-3 text-sm text-slate-500">{inv.notes}</p>}
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full border-collapse text-sm">
                      <SheetHead />
                      <tbody>
                        {inv.lines.map((line, i) => <SheetRow key={i} row={line} quantity={n(line.quantity)} amount={n(line.amount)} />)}
                      </tbody>
                      <Totals previous={n(inv.previous_total)} present={n(inv.total)} />
                    </table>
                  </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

      {dlg && (
        <InvoiceDialog
          code={id}
          invoice={dlg.kind === 'edit' ? dlg.invoice : undefined}
          onClose={() => setDlg(null)}
        />
      )}

      {deleting && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" role="alertdialog" aria-modal="true">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold">Delete {deleting.invoice_no}?</h2>
            <p className="text-sm text-slate-600">This will permanently delete the invoice and all its line items. This cannot be undone.</p>
            {del.error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{errMsg(del.error)}</p>}
            <div className="flex justify-end gap-2">
              <button onClick={() => setDeleting(null)} className="rounded-lg border px-4 py-2 text-sm">Cancel</button>
              <button
                disabled={del.isPending}
                onClick={() => del.mutate(deleting)}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
              >
                {del.isPending ? 'Deleting...' : 'Delete invoice'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
