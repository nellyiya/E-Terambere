import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X, Trash2, ChevronDown, ChevronUp } from 'lucide-react'
import { errMsg } from '../lib/api'
import { formatDecimal } from '../lib/decimal'
import { dmy } from '../lib/period'
import { rwf } from '../services/costs'
import {
  listInvoices,
  createInvoice,
  updateInvoice,
  deleteInvoice,
  mgmtKeys,
  type Invoice,
  type InvoiceInput,
  type InvoiceStatus,
  type InvoiceLineInput,
} from '../services/managementApi'

const cls = 'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm'

const statusColor: Record<InvoiceStatus, string> = {
  Draft: 'bg-slate-100 text-slate-600',
  Submitted: 'bg-amber-100 text-amber-700',
  Paid: 'bg-emerald-100 text-emerald-700',
}

const emptyLine = (): InvoiceLineInput => ({ description: '', unit: '', quantity: '', rate: '' })

function calcAmount(q: string, r: string): string {
  const qn = parseFloat(q), rn = parseFloat(r)
  if (isNaN(qn) || isNaN(rn)) return ''
  return formatDecimal(String(qn * rn))
}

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
  const [lines, setLines] = useState<InvoiceLineInput[]>(
    invoice?.lines.length
      ? invoice.lines.map(l => ({ description: l.description, unit: l.unit, quantity: l.quantity, rate: l.rate }))
      : [emptyLine()]
  )
  const [touched, setTouched] = useState(false)

  const setLine = (i: number, key: keyof InvoiceLineInput, val: string) =>
    setLines(prev => prev.map((l, idx) => idx === i ? { ...l, [key]: val } : l))

  const addLine = () => setLines(prev => [...prev, emptyLine()])
  const removeLine = (i: number) => setLines(prev => prev.filter((_, idx) => idx !== i))

  const validLines = lines.filter(l => l.description.trim() && l.unit.trim() && parseFloat(l.quantity) > 0 && parseFloat(l.rate) > 0)
  const canSave = invoiceNo.trim() && invoiceDate && validLines.length > 0

  const m = useMutation({
    mutationFn: () => {
      const body: InvoiceInput = {
        invoice_no: invoiceNo.trim(),
        invoice_date: invoiceDate,
        status,
        notes: notes.trim(),
        lines: validLines,
      }
      return invoice ? updateInvoice(invoice.id, body) : createInvoice(code, body)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['invoices', code] })
      mgmtKeys.forEach(k => qc.invalidateQueries({ queryKey: [k] }))
      onClose()
    },
  })

  const total = lines.reduce((sum, l) => {
    const a = parseFloat(l.quantity) * parseFloat(l.rate)
    return sum + (isNaN(a) ? 0 : a)
  }, 0)

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 overflow-y-auto" role="dialog" aria-modal="true">
      <form
        noValidate
        onSubmit={e => { e.preventDefault(); setTouched(true); if (canSave) m.mutate() }}
        className="w-full max-w-3xl space-y-5 rounded-2xl bg-white p-6 shadow-xl my-4"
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

        {/* Line items */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">Line items</p>
            <button type="button" onClick={addLine} className="flex items-center gap-1 text-xs text-brand hover:underline">
              <Plus size={13} /> Add line
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  {['Description', 'Unit', 'Quantity', 'Rate (RWF)', 'Amount (RWF)', ''].map(h => (
                    <th key={h} className="px-3 py-2 text-left font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lines.map((line, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    <td className="px-2 py-1.5">
                      <input
                        value={line.description}
                        onChange={e => setLine(i, 'description', e.target.value)}
                        placeholder="Description"
                        className="w-full rounded border border-slate-200 px-2 py-1 text-sm"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        value={line.unit}
                        onChange={e => setLine(i, 'unit', e.target.value)}
                        placeholder="m3"
                        className="w-20 rounded border border-slate-200 px-2 py-1 text-sm"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number" min="0" step="any"
                        value={line.quantity}
                        onChange={e => setLine(i, 'quantity', e.target.value)}
                        className="w-24 rounded border border-slate-200 px-2 py-1 text-sm"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number" min="0" step="any"
                        value={line.rate}
                        onChange={e => setLine(i, 'rate', e.target.value)}
                        className="w-28 rounded border border-slate-200 px-2 py-1 text-sm"
                      />
                    </td>
                    <td className="px-3 py-1.5 text-right font-medium tnum text-slate-700">
                      {calcAmount(line.quantity, line.rate) || '—'}
                    </td>
                    <td className="px-2 py-1.5">
                      {lines.length > 1 && (
                        <button type="button" onClick={() => removeLine(i)} className="text-red-500 hover:text-red-700">
                          <Trash2 size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50">
                  <td colSpan={4} className="px-3 py-2 text-right text-sm font-semibold">Total</td>
                  <td className="px-3 py-2 text-right font-semibold tnum">{formatDecimal(String(total))} RWF</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>

          {touched && validLines.length === 0 && (
            <p className="text-xs text-red-600">Add at least one complete line item.</p>
          )}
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

  const del = useMutation({
    mutationFn: (inv: Invoice) => deleteInvoice(inv.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['invoices', id] })
      mgmtKeys.forEach(k => qc.invalidateQueries({ queryKey: [k] }))
      setDeleting(null)
    },
  })

  const totalInvoiced = invoices.reduce((sum, inv) => sum + parseFloat(inv.total), 0)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-800">Invoices</h2>
          <p className="mt-1 text-sm text-slate-500">Client invoices raised for this project.</p>
        </div>
        <button
          onClick={() => setDlg({ kind: 'new' })}
          className="flex items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-white"
        >
          <Plus size={16} /> New Invoice
        </button>
      </div>

      {/* Summary */}
      {invoices.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {(['Draft', 'Submitted', 'Paid'] as InvoiceStatus[]).map(s => {
            const count = invoices.filter(i => i.status === s).length
            const amt = invoices.filter(i => i.status === s).reduce((sum, i) => sum + parseFloat(i.total), 0)
            return (
              <div key={s} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">{s}</p>
                <p className="mt-1 text-lg font-semibold">{count} invoice{count !== 1 ? 's' : ''}</p>
                <p className="text-xs text-slate-400">{rwf(amt)}</p>
              </div>
            )
          })}
        </div>
      )}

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
          {invoices.map(inv => (
            <div key={inv.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => setExpanded(expanded === inv.id ? null : inv.id)}
                    className="text-slate-400 hover:text-slate-600"
                  >
                    {expanded === inv.id ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>
                  <div>
                    <p className="font-semibold">{inv.invoice_no}</p>
                    <p className="text-xs text-slate-500">{dmy(inv.invoice_date)} · {inv.lines.length} line{inv.lines.length !== 1 ? 's' : ''}</p>
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${statusColor[inv.status]}`}>{inv.status}</span>
                  <p className="font-semibold tnum">{rwf(parseFloat(inv.total))}</p>
                  <div className="flex gap-2">
                    <button onClick={() => setDlg({ kind: 'edit', invoice: inv })} className="text-xs text-brand hover:underline">Edit</button>
                    <button onClick={() => { del.reset(); setDeleting(inv) }} className="text-xs text-red-600 hover:underline">Delete</button>
                  </div>
                </div>
              </div>

              {expanded === inv.id && (
                <div className="border-t border-slate-100 px-5 pb-4">
                  {inv.notes && <p className="mb-3 mt-3 text-sm text-slate-500">{inv.notes}</p>}
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500">
                      <tr>
                        {['Description', 'Unit', 'Qty', 'Rate (RWF)', 'Amount (RWF)'].map(h => (
                          <th key={h} className="px-3 py-2 text-left font-medium">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {inv.lines.map(line => (
                        <tr key={line.id} className="border-t border-slate-100">
                          <td className="px-3 py-2">{line.description}</td>
                          <td className="px-3 py-2">{line.unit}</td>
                          <td className="px-3 py-2 tnum">{formatDecimal(line.quantity)}</td>
                          <td className="px-3 py-2 tnum">{formatDecimal(line.rate)}</td>
                          <td className="px-3 py-2 font-medium tnum">{formatDecimal(line.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-slate-200 bg-slate-50">
                        <td colSpan={4} className="px-3 py-2 text-right font-semibold">Total</td>
                        <td className="px-3 py-2 font-semibold tnum">{formatDecimal(inv.total)} RWF</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          ))}

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-5 py-3 text-right">
            <span className="text-sm text-slate-500">Total invoiced: </span>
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
