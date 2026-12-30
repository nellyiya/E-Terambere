import { Fragment, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X, Trash2, ChevronDown, ChevronUp, Eye, Download, Pencil, CheckCircle2 } from 'lucide-react'
import { errMsg } from '../lib/api'
import { formatDecimal } from '../lib/decimal'
import { dmy } from '../lib/period'
import { rwf } from '../services/costs'
import { mgmtKeys } from '../services/managementApi'
import { getProject, projectChangedKeys } from '../services/projectsApi'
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

const esc = (v: string) => v.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

// Opens the print window for one invoice; "Save as PDF" there downloads it.
function downloadInvoice(inv: Invoice, project: string) {
  const td = (v: string, num = false) => `<td${num ? ' class="n"' : ''}>${esc(v)}</td>`
  const rows = inv.lines.map(l => '<tr>' + [
    td(l.item_no ?? '–'), td(l.description), td(l.unit),
    td(l.boq_quantity === null ? '–' : fmt(n(l.boq_quantity)), true), td(fmt(n(l.rate)), true),
    td(l.boq_quantity === null ? '–' : fmt(n(l.boq_quantity) * n(l.rate)), true),
    ...[l.previous_quantity, l.quantity, l.cumulative_quantity, l.previous_amount, l.amount, l.cumulative_amount].map(v => td(fmt(n(v)), true)),
  ].join('') + '</tr>').join('')
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(inv.invoice_no)}</title><style>
    @page { size: A4 landscape; margin: 10mm }
    body { font-family: Arial, sans-serif; font-size: 9px; color: #111 }
    h1 { font-size: 15px; margin: 0 0 4px } p { margin: 0 0 8px }
    table { width: 100%; border-collapse: collapse } thead { display: table-header-group } tr { break-inside: avoid }
    th, td { border: 1px solid #999; padding: 3px 4px; text-align: left; vertical-align: top } .n { text-align: right; white-space: nowrap }
    .t td { font-weight: bold }
  </style></head><body>
    <h1>${esc(project)}</h1>
    <p>Invoice ${esc(inv.invoice_no)} · ${esc(dmy(inv.invoice_date))} · ${inv.status}</p>
    <table><thead>
      <tr>${['Item', 'Description', 'Unit', 'BOQ Qty', 'Rate', 'BOQ Amount'].map(h => `<th rowspan="2">${h}</th>`).join('')}<th colspan="3">Quantity executed</th><th colspan="3">Amount executed (RWF)</th></tr>
      <tr>${'<th>Previous</th><th>Present</th><th>Cumulative</th>'.repeat(2)}</tr>
    </thead><tbody>${rows}
      <tr class="t"><td colspan="9" class="n">Total (RWF)</td>${[n(inv.previous_total), n(inv.total), n(inv.previous_total) + n(inv.total)].map(v => td(fmt(v), true)).join('')}</tr>
    </tbody></table>${inv.notes ? `<p style="margin-top:8px">${esc(inv.notes)}</p>` : ''}
  </body></html>`
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0'
  frame.onload = () => {
    const win = frame.contentWindow!
    win.onafterprint = () => frame.remove()
    win.focus()
    win.print()
  }
  frame.srcdoc = html
  document.body.appendChild(frame)
}

const iconBtn = 'rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-brand disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-500'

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
        className="w-full min-w-0 max-w-[96vw] space-y-5 rounded-2xl border-2 border-brand bg-white p-6 shadow-xl my-4"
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

export default function ProjectInvoices({ id }: { id: string }) {
  const qc = useQueryClient()
  const [dlg, setDlg] = useState<{ kind: 'new' } | { kind: 'edit'; invoice: Invoice } | null>(null)
  const [expanded, setExpanded] = useState<number | null>(null)
  const [deleting, setDeleting] = useState<Invoice | null>(null)

  const q = useQuery({ queryKey: ['invoices', id], queryFn: () => listInvoices(id) })
  const invoices = q.data ?? []
  const project = useQuery({ queryKey: ['project', id], queryFn: () => getProject(id) })
  const draft = invoices.find(i => i.status === 'Draft')

  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<InvoiceStatus | ''>('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [sort, setSort] = useState('newest')
  const filtered = !!(search.trim() || status || from || to)
  const clear = () => { setSearch(''); setStatus(''); setFrom(''); setTo('') }
  // The server sends newest first.
  const shown = invoices.filter(i =>
    i.invoice_no.toLowerCase().includes(search.trim().toLowerCase())
    && (!status || i.status === status)
    && (!from || i.invoice_date >= from)
    && (!to || i.invoice_date <= to))
  if (sort === 'oldest') shown.reverse()
  if (sort === 'high') shown.sort((a, b) => n(b.total) - n(a.total))
  if (sort === 'low') shown.sort((a, b) => n(a.total) - n(b.total))
  const field = 'mt-1 block rounded-full border border-slate-200 bg-white px-4 py-2 text-sm text-slate-800 outline-none focus:border-brand'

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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-800">Invoices</h2>
          <p className="mt-1 text-sm text-slate-500">Client invoices raised for this project.</p>
        </div>
        <button
          onClick={() => setDlg({ kind: 'new' })}
          disabled={!q.isSuccess || !!draft}
          title={draft ? `Submit or delete draft ${draft.invoice_no} first` : undefined}
          className="flex items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50"
        >
          <Plus size={16} /> New Invoice
        </button>
      </div>

      {invoices.length > 0 && (
        <div className="flex flex-wrap items-end gap-4 text-sm text-slate-500">
          <label>Invoice No.
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search…" className={`${field} w-44`} />
          </label>
          <label>From
            <input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} className={field} />
          </label>
          <label>To
            <input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} className={field} />
          </label>
          <label>Status
            <select value={status} onChange={e => setStatus(e.target.value as InvoiceStatus | '')} className={field}>
              <option value="">All</option>
              <option value="Draft">Draft</option>
              <option value="Submitted">Submitted</option>
              <option value="Paid">Paid</option>
            </select>
          </label>
          <label>Sort order
            <select value={sort} onChange={e => setSort(e.target.value)} className={field}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="high">Highest amount</option>
              <option value="low">Lowest amount</option>
            </select>
          </label>
          {filtered && <button type="button" onClick={clear} className="pb-2 text-brand hover:underline">Clear filters</button>}
        </div>
      )}

      {/* Summary */}
      {invoices.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {(['Draft', 'Submitted', 'Paid'] as InvoiceStatus[]).map(s => {
            const count = shown.filter(i => i.status === s).length
            const amt = shown.filter(i => i.status === s).reduce((sum, i) => sum + parseFloat(i.total), 0)
            return (
              <div key={s} className="rounded-xl border border-brand bg-white p-4">
                <p className="text-xs text-slate-500">{s}</p>
                <p className="mt-1 text-lg font-semibold">{count} invoice{count !== 1 ? 's' : ''}</p>
                <p className="text-xs text-slate-400">{rwf(amt)}</p>
              </div>
            )
          })}
        </div>
      )}

      {draft && <p className="text-sm text-amber-700">Submit or delete draft {draft.invoice_no} before starting the next invoice.</p>}
      {paid.error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{errMsg(paid.error)}</p>}

      {q.error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          {errMsg(q.error)} <button onClick={() => q.refetch()} className="underline">Try again</button>
        </div>
      )}

      {q.isLoading ? (
        <p className="text-sm text-slate-500">Loading invoices…</p>
      ) : invoices.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-500">
          No invoices yet. Click "New Invoice" to create the first one.
        </div>
      ) : (
        <div className="space-y-3">
          {!shown.length && <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">No invoices match these filters.</p>}
          <div className="card-shadow overflow-x-auto rounded-3xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>{['Invoice No.', 'Date', 'Status', 'Items', 'Previous', 'This invoice', 'Cumulative', ''].map(h => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {shown.map(inv => (
                  <Fragment key={inv.id}>
                    <tr className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <button type="button" aria-expanded={expanded === inv.id} onClick={() => setExpanded(expanded === inv.id ? null : inv.id)} className="flex items-center gap-2 whitespace-nowrap font-medium text-brand">
                          {expanded === inv.id ? <ChevronUp size={15} /> : <ChevronDown size={15} />}{inv.invoice_no}
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">{dmy(inv.invoice_date)}</td>
                      <td className="px-4 py-3"><span className={`rounded px-2 py-0.5 text-xs ${statusColor[inv.status]}`}>{inv.status}</span></td>
                      <td className="px-4 py-3">{inv.lines.filter(l => n(l.quantity) !== 0).length}</td>
                      <td className="whitespace-nowrap px-4 py-3 tnum">{rwf(n(inv.previous_total))}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium tnum">{rwf(n(inv.total))}</td>
                      <td className="whitespace-nowrap px-4 py-3 tnum" title={inv.status === 'Draft' ? 'If submitted' : undefined}>{rwf(n(inv.previous_total) + n(inv.total))}</td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1 whitespace-nowrap">
                          {inv.status === 'Submitted' && <button type="button" title="Mark paid" aria-label={`Mark ${inv.invoice_no} paid`} disabled={paid.isPending} onClick={() => paid.mutate(inv)} className={iconBtn}><CheckCircle2 size={17} /></button>}
                          <button type="button" title="View" aria-label={`View ${inv.invoice_no}`} aria-expanded={expanded === inv.id} onClick={() => setExpanded(expanded === inv.id ? null : inv.id)} className={iconBtn}><Eye size={17} /></button>
                          <button type="button" title="Download PDF" aria-label={`Download ${inv.invoice_no}`} disabled={!project.data} onClick={() => downloadInvoice(inv, project.data?.name ?? id)} className={iconBtn}><Download size={17} /></button>
                          <button type="button" title={inv.latest ? 'Edit' : 'Only the latest invoice can be edited'} aria-label={`Edit ${inv.invoice_no}`} disabled={!inv.latest} onClick={() => setDlg({ kind: 'edit', invoice: inv })} className={iconBtn}><Pencil size={17} /></button>
                          <button type="button" title={inv.latest ? 'Delete' : 'Only the latest invoice can be deleted'} aria-label={`Delete ${inv.invoice_no}`} disabled={!inv.latest} onClick={() => { del.reset(); setDeleting(inv) }} className={`${iconBtn} text-red-600 hover:text-red-700`}><Trash2 size={17} /></button>
                        </div>
                      </td>
                    </tr>
                    {expanded === inv.id && (
                      <tr className="border-t border-slate-100">
                        <td colSpan={8} className="px-4 pb-4">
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
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-5 py-3 text-right">
            <span className="text-sm text-slate-500">{filtered ? `Total invoiced (${shown.length} of ${invoices.length} shown): ` : 'Total invoiced: '}</span>
            <span className="font-semibold tnum">{rwf(totalInvoiced)}</span>
          </div>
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
