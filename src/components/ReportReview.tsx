import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Check, Download, Eye, MoreVertical, Pencil, RefreshCw, RotateCcw, Trash2, X, type LucideIcon } from 'lucide-react'
import ConfirmDialog from './ConfirmDialog'
import { num } from './GroupTable'
import { errMsg } from '../lib/api'
import { dmy } from '../lib/period'
import { approveReport, getHistory, getReport, reportKeys, resubmitReport, returnReport, verifyReportWork } from '../services/reportsApi'
const PILL: Record<string, string> = { Pending: 'bg-amber-100 text-amber-700', Approved: 'bg-green-100 text-green-700', Returned: 'bg-red-100 text-red-700' }
export const StatusPill = ({ s }: { s: string }) => <span className={`inline-flex items-center whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${PILL[s] ?? 'bg-slate-100 text-slate-600'}`}>{s}</span>
const when = (at: string) => new Date(/(Z|[+-]\d{2}:?\d{2})$/i.test(at) ? at : at + 'Z').toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const LABEL: Record<string, string> = { submitted: 'Submitted', approved: 'Approved', returned: 'Returned for correction', resubmitted: 'Corrected and resubmitted', edited: 'Edited' }

// Fields the report API sends beyond the basic ones. All optional, so the view still works if one is missing.
type Extra = {
  supervisor?: string | null; notes?: string | null; reviewedAt?: string | null; reviewedBy?: string | null
  activityDetails?: { description: string; quantity?: string | null; location?: string | null }[]
  photos?: { url: string; caption?: string | null }[]
  costs?: { category: string; description: string; unit: string; quantity: number; rate: number; amount: number }[]
}
type EquipExtra = { kind?: string | null; tripsSand?: number | null; tripsStones?: number | null; fuelOpening?: number | null; rateSnapshot?: number | null; rateUnit?: string | null; rateSource?: string | null }
const savedRateSource = (source?: string | null) =>
  source === 'approval_snapshot' ? 'Saved at approval' :
  source === 'legacy_estimate' ? 'Legacy estimate' : 'No saved rate'
const savedRate = (rate?: number | null, source?: string | null, unit = '') =>
  rate == null ? 'No saved rate' :
  `${num(rate)} RWF${unit ? `/${unit}` : ''} - ${savedRateSource(source)}`
// A used line is charged only when the material was never received on the project (see costing.py).
const usedNote = (name: string, receivedNames: Set<string>) =>
  receivedNames.has(name.trim().toLowerCase())
    ? 'Not costed (counted from Received)'
    : 'Costed only if never received on the project'

const th = 'whitespace-nowrap border-b border-slate-200 px-3 py-2 text-left text-xs font-medium text-slate-500', td = 'px-3 py-3 align-top'
const Sec = ({ t, aside, bare, children }: { t: string; aside?: React.ReactNode; bare?: boolean; children: React.ReactNode }) =>
  <section className={bare ? '' : 'border-t border-slate-100 pt-6 first:border-0 first:pt-0'}>
    <div className="mb-3 flex items-center justify-between gap-3"><h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><span className="h-4 w-1 rounded-full bg-brand" />{t}</h3>{aside && <span className="text-xs text-slate-400">{aside}</span>}</div>
    {children}</section>
const None = ({ t = 'None recorded' }: { t?: string }) => <p className="text-sm text-slate-400">{t}</p>
const Fig = ({ k, v, unit }: { k: string; v: React.ReactNode; unit?: string }) =>
  <div className="min-w-0"><p className="text-xs text-slate-500">{k}</p><p className="tnum mt-1 truncate text-2xl font-semibold text-brand">{v}{unit && <span className="ml-1 text-sm font-normal text-slate-500">{unit}</span>}</p></div>
const Fact = ({ k, v }: { k: string; v: React.ReactNode }) =>
  <div className="min-w-0"><dt className="text-xs text-slate-500">{k}</dt><dd className="mt-0.5 break-words text-sm font-medium text-slate-900">{v}</dd></div>
const hrs = (a?: string | null, b?: string | null) => {
  if (!a || !b) return null
  const [h1, m1] = a.split(':').map(Number), [h2, m2] = b.split(':').map(Number), m = h2 * 60 + m2 - (h1 * 60 + m1)
  return Number.isFinite(m) && m > 0 ? Math.round((m / 60) * 10) / 10 : null
}
const DOT: Record<string, string> = { approved: 'bg-green-500', returned: 'bg-red-500', submitted: 'bg-brand', resubmitted: 'bg-amber-500' }
const Scroll = ({ children }: { children: React.ReactNode }) => <div className="-mx-1 overflow-x-auto px-1">{children}</div>
const Sub = ({ t }: { t: string }) => <h4 className="mb-2 text-xs font-medium text-slate-500">{t}</h4>
// Dialogs are drawn on <body>, not inside the table row, so they never inherit the row's text size, alignment or clipping.
const Portal = ({ children }: { children: React.ReactNode }) => createPortal(children, document.body)
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const row = 'border-b border-slate-100 last:border-0', foot = 'border-t border-slate-300 font-semibold'

type VerifyWorkLine = {
  id: number
  itemNo: number
  description: string
  unit: string
  quantity: number
  verifiedQuantity: number
  remainingQuantity: number
  verificationHistory: {
    id: number
    verifiedQuantity: number
    verificationDate: string
    verifiedBy: string
    notes: string | null
  }[]
}

function WorkVerificationPanel({ code, status, work }: {
  code: string
  status: string
  work: VerifyWorkLine
}) {
  const queryClient = useQueryClient()
  const [quantity, setQuantity] = useState('')
  const [verificationDate, setVerificationDate] = useState(() => {
    const today = new Date()
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  })
  const [notes, setNotes] = useState('')

  const mutation = useMutation({
    mutationFn: () => verifyReportWork(code, work.id, {
      verifiedQuantity: Number(quantity),
      verificationDate,
      notes: notes.trim() || undefined,
    }),
    onSuccess: async () => {
      setQuantity('')
      setNotes('')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['report', code] }),
        queryClient.invalidateQueries({ queryKey: ['reports'] }),
        queryClient.invalidateQueries({ queryKey: ['boq'] }),
        queryClient.invalidateQueries({ queryKey: ['boq-full'] }),
      ])
    },
  })

  const remaining = Math.max(0, Number(work.remainingQuantity) || 0)
  const entered = Number(quantity)
  const invalidQuantity = !quantity || !Number.isFinite(entered) || entered <= 0 || entered > remaining

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs">
        <span className="text-slate-500">Reported: <b className="text-slate-800">{num(work.quantity)} {work.unit}</b></span>
        <span className="text-slate-500">Verified: <b className="text-slate-800">{num(work.verifiedQuantity)} {work.unit}</b></span>
        <span className="text-slate-500">Remaining: <b className="text-slate-800">{num(remaining)} {work.unit}</b></span>
      </div>

      {status === 'Approved' && remaining > 0 && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium text-slate-600">
            Quantity to verify ({work.unit})
            <input
              type="number"
              min="0"
              max={remaining}
              step="any"
              value={quantity}
              onChange={e => setQuantity(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              placeholder={`Maximum ${num(remaining)}`}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Verification date
            <input
              type="date"
              value={verificationDate}
              onChange={e => setVerificationDate(e.target.value)}
              max={new Date().toLocaleDateString('en-CA')}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            />
          </label>
          <label className="block text-xs font-medium text-slate-600 sm:col-span-2">
            Notes (optional)
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              rows={2}
              maxLength={2000}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              placeholder="Add verification notes..."
            />
          </label>
          <div className="sm:col-span-2">
            <button
              type="button"
              disabled={invalidQuantity || !verificationDate || mutation.isPending}
              onClick={() => mutation.mutate()}
              className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Check size={16} />
              {mutation.isPending ? 'Verifying...' : 'Verify quantity'}
            </button>
          </div>
          {mutation.error && (
            <p className="text-xs text-red-600 sm:col-span-2">{errMsg(mutation.error)}</p>
          )}
        </div>
      )}

      {status === 'Approved' && remaining <= 0 && (
        <p className="mt-3 text-xs font-medium text-green-700">All reported quantity has been verified.</p>
      )}

      {work.verificationHistory.length > 0 && (
        <div className="mt-4 border-t border-slate-200 pt-3">
          <p className="mb-2 text-xs font-semibold text-slate-700">Verification history</p>
          <div className="space-y-2">
            {work.verificationHistory.map(v => (
              <div key={v.id} className="rounded-lg bg-white px-3 py-2 text-xs">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-medium text-slate-800">{num(v.verifiedQuantity)} {work.unit}</span>
                  <span className="text-slate-500">{v.verificationDate}</span>
                </div>
                <p className="mt-1 text-slate-500">Verified by {v.verifiedBy}</p>
                {v.notes && <p className="mt-1 text-slate-600">{v.notes}</p>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
function ReportView({ code, onClose, onAction }: { code: string; onClose: () => void; onAction?: (a: 'approve' | 'return' | 'resubmit') => void }) {
  const rep = useQuery({ queryKey: ['report', code], queryFn: () => getReport(code) }), hist = useQuery({ queryKey: ['report-history', code], queryFn: () => getHistory(code) })
  useEffect(() => { // lock the page behind the dialog and let Escape close it
    const prev = document.body.style.overflow, key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.body.style.overflow = 'hidden'; window.addEventListener('keydown', key)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', key) }
  }, [onClose])
  const d = rep.data as (typeof rep.data & Extra) | undefined
  const eq = d ? (d.equipment as (typeof d.equipment[number] & EquipExtra)[]) : []
  const acts: { description: string; quantity?: string | null; location?: string | null }[] =
    d ? (d.activityDetails?.length ? d.activityDetails : d.activities.map(a => ({ description: a.description, quantity: String(a.quantity), location: a.location }))) : []
  const received = d ? d.materials.filter(m => m.kind === 'received') : [], used = d ? d.materials.filter(m => m.kind === 'used') : []
  const headcount = d ? sum(d.workers.map(w => w.headcount)) : 0
  const labour = d ? sum(d.workers.map(w => w.headcount * w.dailyWage)) : 0
  const machineHrs = sum(eq.filter(e => (e.kind || 'Machine') === 'Machine').map(e => e.hours))
  const fuelUsed = sum(eq.map(e => Number(e.fuelUsed) || 0))
  const span = d ? hrs(d.startTime, d.endTime) : null
  const receivedNames = new Set(received.map(m => m.name.trim().toLowerCase()))
  const matTable = (rows: typeof received) => rows.length === 0 ? <None /> : <Scroll><table className="w-full min-w-[25rem] text-sm"><thead><tr><th className={th}>Material</th><th className={th}>Quantity</th><th className={th}>Rate</th></tr></thead>
    <tbody>{rows.map((m, i) => <tr key={i} className={row}><td className={td}>{m.name}</td><td className={`${td} tnum font-medium`}>{num(m.quantity)} {m.unit}</td><td className={`${td} text-xs text-slate-600`}>{m.kind === 'received' ? savedRate(m.rateSnapshot, m.rateSource, m.unit) : usedNote(m.name, receivedNames)}</td></tr>)}</tbody></table></Scroll>
  return (<Portal><div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={`Report ${code}`} onClick={onClose}>
    <div onClick={e => e.stopPropagation()} className="flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white text-left text-sm shadow-xl sm:max-h-[92dvh] sm:max-w-5xl sm:rounded-2xl">
      <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 sm:px-8">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3"><h2 className="text-lg font-semibold text-slate-900">{code}</h2>{d && <StatusPill s={d.status} />}</div>
          {d && <p className="mt-0.5 line-clamp-1 break-words text-sm capitalize text-slate-500">{d.projectName.toLowerCase()}{d.site ? `  -  ${d.site}` : ''}</p>}
        </div>
        <button onClick={onClose} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><X size={18} /></button></div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 sm:px-8">
        {rep.isLoading ? <div className="space-y-4">{[0, 1, 2].map(i => <div key={i} className="h-16 animate-pulse rounded-xl bg-slate-100" />)}</div> : rep.error || !d ? <p className="rounded-xl bg-red-50 p-4 text-red-700">{errMsg(rep.error)}</p> : <div className="flex flex-col gap-6">
          {d.status === 'Returned' && d.returnNote && <div className="flex gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-800"><AlertTriangle size={18} className="mt-0.5 shrink-0" /><p><b>Returned for correction</b><span className="mt-0.5 block">{d.returnNote}</span></p></div>}

          <div className="rounded-xl bg-brand/5 px-5 py-5">
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-4"><Fig k="Workers on site" v={headcount} /><Fig k="Labour cost" v={num(labour)} unit="RWF" /><Fig k="Machine hours" v={num(machineHrs)} unit="h" /><Fig k="Fuel used" v={num(fuelUsed)} unit="L" /></div>
          </div>

          <div>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
              <Fact k="Date" v={dmy(d.date)} />
              <Fact k="Working hours" v={<>{d.startTime ? `${d.startTime} - ${d.endTime || '...'}` : '-'}{span ? <span className="ml-1.5 text-xs font-normal text-slate-500"> -  {span} h</span> : null}</>} />
              <Fact k="Site" v={d.site || '-'} />
              <Fact k="Supervisor" v={<span className="capitalize">{d.supervisor?.toLowerCase() || '-'}</span>} />
            </dl>
            {d.reviewedBy && <p className="mt-4 text-xs text-slate-500">Reviewed by <b className="font-medium text-slate-700">{d.reviewedBy}</b>{d.reviewedAt && `  -  ${when(d.reviewedAt)}`}</p>}
          </div>

          <Sec t="Work done" aside={acts.length ? `${acts.length} ${acts.length === 1 ? 'task' : 'tasks'}` : undefined}>{acts.length === 0 ? <None /> :
            <ol className="space-y-3">{acts.map((a, i) => <li key={i} className="flex gap-3"><span className="tnum w-5 shrink-0 pt-px text-right text-sm font-semibold text-brand">{i + 1}.</span>
              <span className="min-w-0"><span className="break-words text-slate-800">{a.description}</span>
                {(a.quantity || a.location) && <span className="mt-0.5 block text-xs text-slate-500">{[a.quantity && `Quantity: ${a.quantity}`, a.location && `Location: ${a.location}`].filter(Boolean).join('  -  ')}</span>}</span></li>)}</ol>}
            {!!d.work?.length && <div className="mt-5"><Sub t="Bill of quantities items completed" /><Scroll><table className="w-full min-w-[28rem] text-sm"><thead><tr><th className={th}>Item</th><th className={th}>Description</th><th className={th}>Quantity</th><th className={th}>Amount</th></tr></thead>
              <tbody>{d.work.map((w, i) => <tr key={i} className={row}><td className={td}>{w.itemNo}</td><td className={td}>{w.description}</td><td className={`${td} tnum`}>{num(w.quantity)} {w.unit}</td><td className={`${td} tnum font-medium`}>{num(w.amount)} RWF</td></tr>)}</tbody></table></Scroll></div>}
            {!!d.work?.length && <div className="mt-4 space-y-3">{d.work.map(w => (
              <WorkVerificationPanel key={w.id} code={code} status={d.status} work={w} />
            ))}</div>}</Sec>

          <Sec t="Equipment used" aside={eq.length ? `${eq.length}` : undefined}>{eq.length === 0 ? <None /> : <Scroll><table className="w-full min-w-[40rem] text-sm"><thead><tr><th className={th}>Equipment</th><th className={th}>Hours / trips</th><th className={th}>Saved rate</th><th className={th}>Opening</th><th className={th}>Received</th><th className={th}>Used</th><th className={th}>Closing</th></tr></thead>
            <tbody>{eq.map((e, i) => { const kind = e.kind || 'Machine', tool = kind === 'Tool', truck = kind === 'Truck'
              return <tr key={i} className={row}><td className={td}><div className="font-medium capitalize text-slate-900">{e.name.toLowerCase()}</div><div className="text-xs capitalize text-slate-500">{kind}{e.details ? `  -  ${e.details}` : ''}</div></td>
                <td className={`${td} tnum`}>{tool ? '-' : truck ? `Sand ${e.tripsSand ?? 0}  -  Stones ${e.tripsStones ?? 0}` : `${num(e.hours)} h`}</td>
                <td className={`${td} text-xs text-slate-600`}>{savedRate(e.rateSnapshot, e.rateSource, e.rateUnit === 'day' ? 'day' : 'hr')}</td>
                <td className={`${td} tnum`}>{tool ? '-' : `${num(e.fuelOpening ?? 0)} L`}</td>
                <td className={`${td} tnum`}>{tool ? '-' : `${num(e.fuelReceived)} L`}</td>
                <td className={`${td} tnum`}>{num(e.fuelUsed)} L</td>
                <td className={`${td} tnum ${!tool && Number(e.fuelBalance) < 0 ? 'font-semibold text-red-600' : ''}`}>{tool ? '-' : `${num(e.fuelBalance)} L`}</td></tr> })}</tbody>
            <tfoot><tr className={foot}><td className={td}>Total</td><td className={`${td} tnum`}>{num(machineHrs)} h</td><td className={td} /><td className={td} /><td className={`${td} tnum`}>{num(sum(eq.map(e => e.fuelReceived)))} L</td><td className={`${td} tnum`}>{num(sum(eq.map(e => e.fuelUsed)))} L</td><td className={td} /></tr></tfoot></table></Scroll>}</Sec>

          <Sec t="Casual workers" aside={d.workers.length ? `${headcount} people` : undefined}>{d.workers.length === 0 ? <None /> : <Scroll><table className="w-full min-w-[26rem] text-sm"><thead><tr><th className={th}>Category</th><th className={th}>People</th><th className={th}>Labor rate per day</th><th className={th}>Line total</th></tr></thead>
            <tbody>{d.workers.map((w, i) => <tr key={i} className={row}><td className={td}>{w.role}</td><td className={`${td} tnum`}>{w.headcount}</td><td className={`${td} tnum`}>{num(w.dailyWage)} RWF</td><td className={`${td} tnum font-medium`}>{num(w.headcount * w.dailyWage)} RWF</td></tr>)}</tbody>
            <tfoot><tr className={foot}><td className={td}>Total</td><td className={`${td} tnum`}>{headcount}</td><td className={td} /><td className={`${td} tnum`}>{num(labour)} RWF</td></tr></tfoot></table></Scroll>}</Sec>

          <Sec t="Subcontracted work" aside={d.subcontractWork?.length ? `${d.subcontractWork.length} item${d.subcontractWork.length === 1 ? '' : 's'}` : undefined}>{!d.subcontractWork?.length ? <None /> : <Scroll><table className="w-full min-w-[34rem] text-sm"><thead><tr><th className={th}>Item no.</th><th className={th}>Description</th><th className={th}>Quantity done</th><th className={th}>Contract rate</th><th className={th}>Amount</th></tr></thead>
            <tbody>{d.subcontractWork.map(s => <tr key={s.id} className={row}><td className={td}>{s.itemNo}</td><td className={td}>{s.description}</td><td className={`${td} tnum`}>{num(Number(s.quantity))} {s.unit}</td><td className={`${td} tnum`}>{num(Number(s.rate))} RWF</td><td className={`${td} tnum font-medium`}>{num(Number(s.amount))} RWF</td></tr>)}</tbody>
            <tfoot><tr className={foot}><td className={td}>Total</td><td className={td} /><td className={td} /><td className={td} /><td className={`${td} tnum`}>{num(sum(d.subcontractWork.map(s => Number(s.amount))))} RWF</td></tr></tfoot></table></Scroll>}</Sec>

          <Sec t="Materials"><div className="grid gap-8 md:grid-cols-2"><div><Sub t="Received" />{matTable(received)}</div><div><Sub t="Used" />{matTable(used)}</div></div></Sec>

          {!!d.costs?.length && <Sec t="Other costs"><Scroll><table className="w-full min-w-[36rem] text-sm"><thead><tr><th className={th}>Cost name</th><th className={th}>Description</th><th className={th}>Unit</th><th className={th}>Quantity</th><th className={th}>Rate (RWF)</th><th className={th}>Amount (RWF)</th></tr></thead>
            <tbody>{d.costs.map((c, i) => <tr key={i} className={row}><td className={td}>{c.category}</td><td className={td}>{c.description}</td><td className={td}>{c.unit || '-'}</td><td className={`${td} tnum`}>{c.quantity ? num(c.quantity) : '-'}</td><td className={`${td} tnum`}>{c.rate ? num(c.rate) : '-'}</td><td className={`${td} tnum font-medium`}>{num(c.amount)}</td></tr>)}</tbody></table></Scroll></Sec>}

          <div className="grid gap-8 border-t border-slate-100 pt-6 md:grid-cols-2">
            <Sec bare t="Challenges">{d.challenge?.trim() ? <ul className="space-y-2">{d.challenge.split('\n').filter(l => l.trim()).map((l, i) => <li key={i} className="flex gap-3"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" /><span className="break-words text-slate-800">{l}</span></li>)}</ul> : <None />}</Sec>
            <Sec bare t="Comments">{d.notes?.trim() ? <p className="whitespace-pre-wrap break-words text-slate-800">{d.notes}</p> : <None />}</Sec>
          </div>

          <Sec t="Site photos" aside={d.photos?.length ? `${d.photos.length}` : undefined}>{d.photos?.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{d.photos.map((p, i) => <figure key={i} className="min-w-0"><a href={p.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-slate-200 bg-slate-100"><img src={p.url} alt={p.caption || `Site photo ${i + 1}`} loading="lazy" className="h-32 w-full object-cover" /></a>
            {p.caption && <figcaption className="mt-1.5 break-words text-xs text-slate-500">{p.caption}</figcaption>}</figure>)}</div> : <None t="No photos" />}</Sec>

          <Sec t="History">{hist.isLoading ? <p className="text-slate-500">Loading...</p> : <ul className="space-y-3">{hist.data?.map((e, i) => <li key={i} className="flex gap-3"><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT[e.action] ?? 'bg-slate-400'}`} />
            <div className="min-w-0"><span className="font-medium text-slate-900">{LABEL[e.action] ?? e.action}</span><span className="text-xs text-slate-500">  -  {e.by ?? 'unknown'}  -  {when(e.at)}</span>{e.note && <p className="mt-1 break-words text-slate-600">{e.note}</p>}</div></li>)}</ul>}</Sec>
        </div>}
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-white px-6 py-3 sm:px-8">
        <button onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-700 transition hover:bg-slate-50">Close</button>
        {onAction && d && d.status !== 'Returned' && <button onClick={() => onAction('return')} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-700 transition hover:bg-slate-50"><RotateCcw size={15} />Return for correction</button>}
        {onAction && d?.status === 'Returned' && <button onClick={() => onAction('resubmit')} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"><RefreshCw size={15} />Resubmit</button>}
        {onAction && d?.status === 'Pending' && <button onClick={() => onAction('approve')} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"><Check size={15} />Approve</button>}</div>
    </div></div></Portal>)
}

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[c])
const tbl = (heads: string[], rows: unknown[][]) => rows.length ? `<table><thead><tr>${heads.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="none">None recorded</p>'

// "Download" opens a clean printable copy of the report: choose "Save as PDF" in the print window.
async function downloadReport(code: string) {
  const w = window.open('', '_blank')
  if (!w) throw new Error('Your browser blocked the download window. Allow pop-ups for this site and try again.')
  w.document.write(`<title>Report ${esc(code)}</title><p style="font-family:sans-serif;padding:24px">Preparing report...</p>`)
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const d: any = await getReport(code)
    const acts: string[] = d.activityDetails?.length ? d.activityDetails.map((a: { description: string }) => a.description) : d.activities ?? []
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sourceLabel = (s: string | null | undefined) => s === 'approval_snapshot' ? 'Saved at approval' : s === 'legacy_estimate' ? 'Legacy estimate' : 'No saved rate'
    const rateLabel = (rate: number | null | undefined, source: string | null | undefined, unit: string) => rate == null ? 'No saved rate' : `${num(rate)} RWF/${unit} (${sourceLabel(source)})`
    const recNames = new Set<string>((d.materials ?? []).filter((m: any) => m.kind === 'received').map((m: any) => String(m.name).trim().toLowerCase()))
    const mats = (k: string) => (d.materials ?? []).filter((m: any) => m.kind === k).map((m: any) => [m.name, `${num(m.quantity)} ${m.unit}`, k === 'received' ? rateLabel(m.rateSnapshot, m.rateSource, m.unit) : usedNote(m.name, recNames)])
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Report ${esc(code)}</title><style>
      body{font-family:Poppins,Arial,sans-serif;color:#0f172a;margin:32px;font-size:13px;line-height:1.5}
      h1{font-size:22px;margin:0}h2{font-size:14px;margin:26px 0 8px;padding-bottom:6px;border-bottom:1px solid #e2e8f0}
      .sub{color:#64748b;margin:4px 0 0}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:18px}
      .grid div{border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px}.grid small{display:block;color:#64748b;font-size:11px}
      table{width:100%;border-collapse:collapse}th{text-align:left;color:#64748b;font-weight:500;font-size:11px;padding:6px 8px;border-bottom:1px solid #e2e8f0}
      td{padding:7px 8px;border-bottom:1px solid #f1f5f9}.none{color:#94a3b8}ol{margin:0;padding-left:20px}
      @media print{body{margin:14mm}}</style></head><body>
      <h1>Report ${esc(code)}</h1><p class="sub">${esc(d.projectName)}  -  ${esc(d.status)}</p>
      <div class="grid"><div><small>Date</small>${esc(dmy(d.date))}</div><div><small>Working hours</small>${esc(d.startTime ? `${d.startTime} - ${d.endTime ?? ''}` : '-')}</div><div><small>Site</small>${esc(d.site)}</div>
      <div><small>Supervisor</small>${esc(d.supervisor || '-')}</div><div><small>Reviewed by</small>${esc(d.reviewedBy || '-')}</div></div>
      <h2>Work done</h2>${acts.length ? `<ol>${acts.map(a => `<li>${esc(a)}</li>`).join('')}</ol>` : '<p class="none">None recorded</p>'}
      <h2>Equipment used</h2>${tbl(['Equipment', 'Hours', 'Saved rate', 'Opening', 'Fuel received', 'Fuel used', 'Closing'], (d.equipment ?? []).map((e: { name: string; hours: number; rateSnapshot?: number | null; rateUnit?: string | null; rateSource?: string | null; fuelOpening?: number | null; fuelReceived: number; fuelUsed: number; fuelBalance: number }) => [e.name, `${num(e.hours)} h`, rateLabel(e.rateSnapshot, e.rateSource, e.rateUnit === 'day' ? 'day' : 'hr'), `${num(e.fuelOpening ?? 0)} L`, `${num(e.fuelReceived)} L`, `${num(e.fuelUsed)} L`, `${num(e.fuelBalance)} L`]))}
      <h2>Materials received</h2>${tbl(['Material', 'Quantity', 'Saved rate'], mats('received'))}
      <h2>Materials used</h2>${tbl(['Material', 'Quantity', 'Cost treatment'], mats('used'))}
      <h2>Casual workers</h2>${tbl(['Category', 'People', 'Labor rate per day', 'Line total'], (d.workers ?? []).map((x: { role: string; headcount: number; dailyWage: number }) => [x.role, x.headcount, `${num(x.dailyWage)} RWF`, `${num(x.headcount * x.dailyWage)} RWF`]))}
      ${d.costs?.length ? `<h2>Other costs</h2>${tbl(['Cost name', 'Description', 'Unit', 'Quantity', 'Rate (RWF)', 'Amount (RWF)'], d.costs.map((c: { category: string; description: string; unit: string; quantity: number; rate: number; amount: number }) => [c.category, c.description, c.unit || '-', c.quantity, num(c.rate), num(c.amount)]))}` : ''}
      <h2>Subcontracted work</h2>${tbl(['Item no.', 'Description', 'Quantity done', 'Contract rate', 'Amount'], (d.subcontractWork ?? []).map((s: { itemNo: string; description: string; unit: string; quantity: string; rate: string; amount: string }) => [s.itemNo, s.description, `${num(Number(s.quantity))} ${s.unit}`, `${num(Number(s.rate))} RWF`, `${num(Number(s.amount))} RWF`]))}
      <h2>Challenges</h2><p>${d.challenge?.trim() ? esc(d.challenge).replace(/\n/g, '<br>') : '<span class="none">None recorded</span>'}</p>
      <h2>Comments</h2><p>${d.notes?.trim() ? esc(d.notes).replace(/\n/g, '<br>') : '<span class="none">None recorded</span>'}</p></body></html>`
    w.document.open(); w.document.write(html); w.document.close(); w.focus(); setTimeout(() => w.print(), 400)
  } catch (e) { w.close(); throw e }
}

const IconBtn = ({ icon: Icon, label, on, busy }: { icon: LucideIcon; label: string; on: (e: React.MouseEvent<HTMLButtonElement>) => void; busy?: boolean }) =>
  <button type="button" onClick={on} disabled={busy} aria-label={label} title={label} className="grid h-8 w-8 place-items-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-brand focus:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-40"><Icon size={17} /></button>
const Item = ({ icon: Icon, t, on, tone }: { icon: LucideIcon; t: string; on: () => void; tone?: 'brand' | 'red' }) =>
  <button type="button" role="menuitem" onClick={on} className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors ${tone === 'red' ? 'text-red-600 hover:bg-red-50' : tone === 'brand' ? 'font-medium text-brand hover:bg-brand/5' : 'text-slate-700 hover:bg-slate-50'}`}><Icon size={15} />{t}</button>
type Pos = { top?: number; bottom?: number; right: number }

// Row actions: View and Download stay visible; approve, return, edit, and delete are in the three-dot menu.
export function ReportActions({ r, onEdit, onDelete }: { r: { id: string; status: string; projectName: string }; onEdit?: () => void; onDelete?: () => void }) {
  const qc = useQueryClient(), [dlg, setDlg] = useState<'view' | 'approve' | 'return' | 'resubmit' | null>(null), [note, setNote] = useState(''), [menu, setMenu] = useState<Pos | null>(null), [dl, setDl] = useState(false)
  const done = () => { reportKeys.forEach(k => qc.invalidateQueries({ queryKey: [k] })); setDlg(null); setNote('') }
  const approve = useMutation({ mutationFn: () => approveReport(r.id), onSuccess: done }), ret = useMutation({ mutationFn: () => returnReport(r.id, note.trim()), onSuccess: done }), resub = useMutation({ mutationFn: () => resubmitReport(r.id), onSuccess: done })
  const open = (d: typeof dlg) => { approve.reset(); ret.reset(); resub.reset(); setMenu(null); setDlg(d) }
  useEffect(() => { // close the menu on Escape, scroll or resize
    if (!menu) return
    const close = () => setMenu(null), key = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', key); window.addEventListener('scroll', close, true); window.addEventListener('resize', close)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close) }
  }, [menu])
  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (menu) return setMenu(null)
    const b = e.currentTarget.getBoundingClientRect(), right = window.innerWidth - b.right
    setMenu(b.bottom + 260 > window.innerHeight ? { bottom: window.innerHeight - b.top + 6, right } : { top: b.bottom + 6, right })
  }
  const download = async () => { setDl(true); try { await downloadReport(r.id) } catch (e) { window.alert(errMsg(e)) } finally { setDl(false) } }
  return (<span className="inline-flex items-center justify-end gap-1 text-left">
    <IconBtn icon={Eye} label="View report" on={() => open('view')} />
    <IconBtn icon={Download} label="Download report" on={download} busy={dl} />
    <IconBtn icon={MoreVertical} label="More actions" on={toggle} />
    {menu && <Portal><div className="fixed inset-0 z-40" onClick={() => setMenu(null)} />
      <div role="menu" style={{ position: 'fixed', ...menu }} className="z-50 w-56 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
        {r.status === 'Pending' && <Item tone="brand" icon={Check} t="Approve" on={() => open('approve')} />}
        {r.status === 'Returned' && <Item tone="brand" icon={RefreshCw} t="Resubmit" on={() => open('resubmit')} />}
        {r.status !== 'Returned' && <Item icon={RotateCcw} t="Return for correction" on={() => open('return')} />}
        {onEdit && <Item icon={Pencil} t="Edit report" on={() => { setMenu(null); onEdit() }} />}
        {onDelete && <><div className="my-1 border-t border-slate-100" /><Item tone="red" icon={Trash2} t="Delete report" on={() => { setMenu(null); onDelete() }} /></>}
      </div></Portal>}
    {dlg === 'view' && <ReportView code={r.id} onClose={() => setDlg(null)} onAction={a => open(a)} />}
    {dlg === 'approve' && <Portal><ConfirmDialog title={`Approve report ${r.id}?`} confirmLabel="Yes, approve" busy={approve.isPending} error={approve.error ? errMsg(approve.error) : undefined} onConfirm={() => approve.mutate()} onCancel={() => setDlg(null)}>Its workers, equipment and materials will count towards {r.projectName}'s totals and progress.</ConfirmDialog></Portal>}
    {dlg === 'return' && <Portal><ConfirmDialog danger title={`Return report ${r.id} for correction?`} confirmLabel="Yes, return it" confirmDisabled={note.trim().length < 3} busy={ret.isPending} error={ret.error ? errMsg(ret.error) : undefined} onConfirm={() => ret.mutate()} onCancel={() => setDlg(null)}>
      {r.status === 'Approved' ? 'It will stop counting towards the project totals until it is corrected, resubmitted and approved again. ' : 'It will not count until it is corrected, resubmitted and approved. '}Tell the supervisor what to fix:
      <textarea value={note} onChange={e => setNote(e.target.value)} maxLength={500} rows={3} autoFocus placeholder="e.g. The number of helpers looks wrong" className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></ConfirmDialog></Portal>}
    {dlg === 'resubmit' && <Portal><ConfirmDialog title={`Resubmit report ${r.id}?`} confirmLabel="Yes, resubmit" busy={resub.isPending} error={resub.error ? errMsg(resub.error) : undefined} onConfirm={() => resub.mutate()} onCancel={() => setDlg(null)}>It goes back to Pending so it can be reviewed again. The same report is reused, nothing is duplicated.</ConfirmDialog></Portal>}</span>)
}
