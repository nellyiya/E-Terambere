import { useRef, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X, ImagePlus, ClipboardList, Hammer, Wrench, Truck, Package, Users, Flag, Camera, MessageSquare, type LucideIcon } from 'lucide-react'
import ConfirmDialog from './ConfirmDialog'
import { errMsg } from '../lib/api'
import { getProjectLaborCategories } from '../services/wages'
import {
  getContractItems, getContractSections, getEquipmentRegister, getMaterialRegister,
} from '../services/managementApi'
import {
  createReport, getFilterData, getFuelBalances, getReport, getSuggestions, listBoq, listReports,
  reportKeys, updateReport, uploadReportPhoto,
  type ReportDetail, type ReportInput, type RStatus,
} from '../services/reportsApi'

const cls = 'mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20'
const small = 'rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20'
const GRAD = 'linear-gradient(145deg, #2fae9d 0%, #1c8578 52%, #0f4a43 100%)'
const rwf = (n: number) => new Intl.NumberFormat('en-US').format(n) + ' RWF'
const num = (s: string) => s.trim() === '' ? 0 : Number(s)

// Diesel is entered once, on the machine. The Mazout material line is added automatically.
// If the material register gets an `is_fuel` flag, it is used; otherwise the name is matched.
const FUEL_NAME = /mazout|diesel/i
const isFuelName = (s?: string | null) => !!s && FUEL_NAME.test(s)
const isFuel = (r: { description: string }) =>
  (r as { is_fuel?: boolean }).is_fuel === true || isFuelName(r.description)

// Equipment is priced per Hour or per Day in the register. Day-priced equipment records days (0 or 1 per report).
const isDayPriced = (r?: object | null) =>
  ['day', 'days'].includes(String((r as { unit?: string | null } | undefined)?.unit ?? '').trim().toLowerCase())

type Oc = { name: string; description: string; unit: string; quantity: string; rate: string }
const COST_UNITS = ['m', 'm2', 'm3', 'kg', 'Ls', 'pcs']
type Act = { description: string; quantity: string; location: string }
type BoqLine = { boqItemId: string; quantity: string }
type Eq = {
  kind: 'Machine' | 'Truck' | 'Tool'
  registerId: string
  name: string
  details: string
  hours: string
  sand: string
  stones: string
  opening: string
  received: string
  used: string
}
type Mat = { kind: 'received' | 'used'; registerId: string; name: string; qty: string; unit: string }
type Wk = { role: string; count: string; wage: string }
type SubLine = { contractItemId: string; quantity: string }

// "0.2000000000" from the database shows as "0.2"
const trimDec = (s: string) => (s.includes('.') ? s.replace(/\.?0+$/, '') : s)
const validQty = (s: string) => /^\d+(\.\d+)?$/.test(s.trim()) && Number(s) > 0
type Photo = { file: File; caption: string }

const upd = <T,>(l: T[], set: (x: T[]) => void, i: number, p: Partial<T>) =>
  set(l.map((x, j) => j === i ? { ...x, ...p } : x))

const drop = <T,>(l: T[], set: (x: T[]) => void, i: number) =>
  set(l.filter((_, j) => j !== i))

const Shell = ({ title, onClose, children }: {
  title: string
  onClose: () => void
  children: ReactNode
}) => (
  <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-3 backdrop-blur-sm sm:p-5" role="dialog" aria-modal="true" aria-label={title}>
    <div className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 sm:px-7">
        <div className="flex items-center gap-3">
          <span style={{ background: GRAD }} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-white shadow-md shadow-brand/30 ring-2 ring-white">
            <ClipboardList size={19} />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-slate-800">{title}</h2>
            <p className="text-xs text-slate-500">Daily site report</p>
          </div>
        </div>
        <button type="button" onClick={onClose} className="rounded-full p-2 text-slate-500 transition hover:bg-slate-100" aria-label="Close">
          <X size={18} />
        </button>
      </div>
      <div className="overflow-y-auto px-5 py-5 sm:px-7">{children}</div>
    </div>
  </div>
)

const Section = ({ title, subtitle, add, onAdd, icon: I = ClipboardList, children }: {
  title: string
  subtitle?: string
  add?: string
  onAdd?: () => void
  icon?: LucideIcon
  children: ReactNode
}) => (
  <section className="card-shadow overflow-hidden rounded-3xl border border-slate-200 bg-white">
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-brand/[0.04] px-5 py-3.5">
      <div className="flex items-center gap-3">
        <span style={{ background: GRAD }} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white shadow-sm shadow-brand/30">
          <I size={16} />
        </span>
        <div>
          <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {add && onAdd && (
        <button type="button" onClick={onAdd} className="flex shrink-0 items-center gap-1 rounded-full border border-brand/25 bg-white px-3 py-1.5 text-xs font-medium text-brand transition hover:bg-brand/10">
          <Plus size={15} />{add}
        </button>
      )}
    </div>
    <div className="space-y-3 p-5">{children}</div>
  </section>
)

const Remove = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} aria-label="Remove item" className="rounded-full p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600">
    <X size={16} />
  </button>
)

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block text-sm font-medium text-slate-700">
    {label}
    {children}
  </label>
)

export default function ReportDialog({
  onClose,
  code,
  defaultProject,
}: {
  onClose: () => void
  code?: string
  defaultProject?: string
}) {
  const detail = useQuery({
    queryKey: ['report', code],
    queryFn: () => getReport(code!),
    enabled: !!code,
  })

  const title = code ? `Edit report ${code}` : 'Add daily report'

  if (code && detail.isLoading) {
    return <Shell title={title} onClose={onClose}>
      <p className="text-sm text-slate-500">Loading report...</p>
    </Shell>
  }

  if (code && (detail.error || !detail.data)) {
    return <Shell title={title} onClose={onClose}>
      <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{errMsg(detail.error)}</p>
    </Shell>
  }

  return (
    <Form
      title={title}
      onClose={onClose}
      initial={detail.data}
      code={code}
      defaultProject={defaultProject}
    />
  )
}

function Form({
  title,
  onClose,
  initial,
  code,
  defaultProject,
}: {
  title: string
  onClose: () => void
  initial?: ReportDetail
  code?: string
  defaultProject?: string
}) {
  const qc = useQueryClient()
  const today = new Date().toISOString().slice(0, 10)
  const n = (x: number) => String(x)

  const [v, setV] = useState({
    project: initial?.project ?? defaultProject ?? '',
    site: initial?.site ?? '',
    supervisor: initial?.supervisorId ? n(initial.supervisorId) : '',
    date: initial?.date ?? today,
    start: initial?.startTime ?? '',
    end: initial?.endTime ?? '',
    status: (initial?.status ?? 'Pending') as RStatus,
    challenge: initial?.challenge ?? '',
    notes: initial?.notes ?? '',
  })

  const [acts, setActs] = useState<Act[]>(
    initial?.activities?.map(a => ({
      description: a.description,
      quantity: n(a.quantity),
      location: a.location ?? '',
    })) ?? [{ description: '', quantity: '', location: '' }]
  )

  const [boq, setBoq] = useState<BoqLine[]>(
    initial?.work?.map(w => ({
      boqItemId: String(w.boqItemId),
      quantity: n(w.quantity),
    })) ?? []
  )

  const [eq, setEq] = useState<Eq[]>(
    initial?.equipment?.map(e => ({
      kind: e.kind ?? 'Machine',
      registerId: e.equipmentRegisterId ? String(e.equipmentRegisterId) : '',
      name: e.name,
      details: e.details,
      hours: n(e.hours),
      opening: n(e.fuelOpening ?? 0),
      sand: n(e.tripsSand ?? 0),
      stones: n(e.tripsStones ?? 0),
      received: n(e.fuelReceived),
      used: n(e.fuelUsed),
    })) ?? []
  )

  // Saved Mazout lines are dropped here: they are rebuilt from the machines' "Fuel received".
  const [mats, setMats] = useState<Mat[]>(
    initial?.materials?.filter(m => !isFuelName(m.name)).map(m => ({
      kind: m.kind,
      registerId: m.materialRegisterId ? String(m.materialRegisterId) : '',
      name: m.name,
      qty: n(m.quantity),
      unit: m.unit || (m.kind === 'received' ? 'm??' : ''),
    })) ?? []
  )

  const [wk, setWk] = useState<Wk[]>(
    initial?.workers?.map(w => ({
      role: w.role,
      count: n(w.headcount),
      wage: n(w.dailyWage),
    })) ?? []
  )

  const [oc, setOc] = useState<Oc[]>(
    initial?.costs?.map(x => ({
      name: x.category,
      description: x.description,
      unit: x.unit,
      quantity: x.quantity ? String(x.quantity) : '',
      rate: x.rate ? String(x.rate) : '',
    })) ?? []
  )

  const [subs, setSubs] = useState<SubLine[]>(
    initial?.subcontractWork?.map(s => ({
      contractItemId: String(s.contractItemId),
      quantity: trimDec(s.quantity),
    })) ?? []
  )

  const [photos, setPhotos] = useState<Photo[]>([])
  const [touched, setTouched] = useState(false)
  const [warn, setWarn] = useState<string[] | null>(null)
  const [ask, setAsk] = useState<'save' | 'discard' | null>(null)
  const [uploadError, setUploadError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const snap = JSON.stringify([
    v,
    acts,
    boq,
    eq,
    mats,
    wk,
    oc,
    subs,
    photos.map(p => [p.file.name, p.caption]),
  ])

  const base = useRef(snap)
  const dirty = snap !== base.current

  const { data: fd } = useQuery({
    queryKey: ['filter-data'],
    queryFn: getFilterData,
  })

  const { data: boqItems = [], isLoading: boqLoading, error: boqError } = useQuery({
    queryKey: ['report-boq', v.project],
    queryFn: () => listBoq(v.project),
    enabled: !!v.project,
  })

  const { data: equipmentRegister = [], isLoading: equipmentLoading, error: equipmentError } = useQuery({
    queryKey: ['report-equipment-register', v.project],
    queryFn: () => getEquipmentRegister(v.project),
    enabled: !!v.project,
  })

  // Opening fuel is typed only on a machine's first report. After that it is the previous closing balance.
  const { data: fuelBalances = [], isLoading: fuelLoading } = useQuery({
    queryKey: ['report-fuel-balances', v.project, v.date, code ?? 'new'],
    queryFn: () => getFuelBalances(v.project, v.date, code),
    enabled: !!v.project && !!v.date,
    staleTime: 0,
    refetchOnMount: 'always', // never show a balance from before the last save
  })

  const previousFor = (x: Eq) =>
    x.registerId
      ? fuelBalances.find(b => b.equipmentRegisterId === Number(x.registerId))
      : fuelBalances.find(b => !b.equipmentRegisterId && b.name.trim().toLowerCase() === x.name.trim().toLowerCase())

  const openingFor = (x: Eq): number => previousFor(x)?.openingBalance ?? num(x.opening)

  const { data: materialRegister = [], isLoading: materialsLoading, error: materialsError } = useQuery({
    queryKey: ['report-material-register', v.project],
    queryFn: () => getMaterialRegister(v.project),
    enabled: !!v.project,
  })

  // Diesel received on machines becomes the Mazout line in Materials Received.
  const fuelItem = materialRegister.find(isFuel)
  const fuelLitres = eq.reduce((a, x) => a + (num(x.received) > 0 ? num(x.received) : 0), 0)
  // Fuel used on machines becomes the Mazout line in Materials Used. This is the line that is charged.
  const fuelUsedLitres = eq.reduce((a, x) => a + (num(x.used) > 0 ? num(x.used) : 0), 0)
  const stockMaterials = materialRegister.filter(r => !isFuel(r))

  const { data: contractItems = [], isLoading: contractLoading, error: contractError } = useQuery({
    queryKey: ['report-contract-items', v.project],
    queryFn: () => getContractItems(v.project),
    enabled: !!v.project,
  })

  const { data: contractSections = [] } = useQuery({
    queryKey: ['report-contract-sections', v.project],
    queryFn: () => getContractSections(v.project),
    enabled: !!v.project,
  })

  // Contracted items grouped by section, so the same number in two sections is easy to tell apart.
  const byNumber = (a: { item_no: string }, b: { item_no: string }) =>
    a.item_no.localeCompare(b.item_no, undefined, { numeric: true })

  const contractGroups = [
    ...contractSections.map(s => ({
      key: String(s.id),
      label: `${s.number ? `${s.number}. ` : ''}${s.name}`,
      items: contractItems.filter(i => i.section_id === s.id).sort(byNumber),
    })),
    {
      key: 'none',
      label: 'No section',
      items: contractItems
        .filter(i => i.section_id == null || !contractSections.some(s => s.id === i.section_id))
        .sort(byNumber),
    },
  ].filter(g => g.items.length)

  // BOQ items grouped by section for the same reason.
  const boqGroups = Array.from(
    boqItems.reduce((map, item) => {
      const key = item.section_name ?? ''
      map.set(key, [...(map.get(key) ?? []), item])
      return map
    }, new Map<string, typeof boqItems>())
  )

  const { data: sg } = useQuery({
    queryKey: ['suggestions'],
    queryFn: getSuggestions,
  })

  const { data: wageCategories = [], isLoading: wagesLoading, error: wagesError } = useQuery({
    queryKey: ['project-labor-categories', v.project],
    queryFn: () => getProjectLaborCategories(v.project),
    enabled: !!v.project,
  })

  const sites = fd?.projects.find(p => p.id === v.project)?.sites ?? []

  // One report per site, per supervisor, per day.
  const supervisorName = fd?.supervisors.find(s => String(s.id) === v.supervisor)?.name
  const { data: sameDay } = useQuery({
    queryKey: ['reports', 'same-day', v.project, v.site, v.date],
    queryFn: () => listReports(
      { project: v.project, site: v.site, from: v.date, to: v.date, status: '', search: '' }, 1, 100,
    ),
    enabled: !!v.project && !!v.site && !!v.date,
  })
  const taken = sameDay?.rows.find(r => r.id !== code && !!supervisorName && r.supervisor === supervisorName)

  // Active categories belong to the selected project. Keep saved report roles
  // as fallback options when a category has since been deactivated or renamed.
  const activeWageCategories = wageCategories.filter(c => c.is_active)
  const workerOptions = [
    ...activeWageCategories.map(c => ({ role: c.name, daily_wage: c.daily_wage })),
    ...wk
      .filter(w => w.role.trim())
      .filter(w => !activeWageCategories.some(
        c => c.name.toLowerCase() === w.role.toLowerCase()
      ))
      .map(w => ({ role: w.role, daily_wage: num(w.wage) })),
  ]

  const e: Record<string, string> = {}

  if (!v.project) e.project = 'Choose a project.'
  if (!v.site) e.site = 'Choose a site.'
  if (!v.supervisor) e.supervisor = 'Choose a supervisor.'
  if (!v.date || v.date > new Date(Date.now() + 864e5).toISOString().slice(0, 10)) {
    e.date = 'Enter a valid report date.'
  }
  if (v.start && v.end && v.end <= v.start) {
    e.end = 'Work end must be after work started.'
  }
  if (!initial?.activities?.length && !boq.some(w => w.boqItemId && num(w.quantity) > 0)) {
    e.boq = 'Add at least one BOQ item with a completed quantity.'
  }
  if (boq.some(w =>
    (w.boqItemId.trim() || w.quantity.trim()) &&
    (!w.boqItemId || !(num(w.quantity) > 0))
  )) {
    e.boq = 'Each BOQ row needs an item and a quantity greater than zero.'
  }
  if (eq.some(x =>
    (!x.registerId && x.name.trim().length < 2) ||
    [x.hours, x.opening, x.received, x.used, x.sand, x.stones].some(t => !(num(t) >= 0))
  )) {
    e.eq = 'Select registered equipment and enter valid non-negative numbers.'
  } else if (eq.some(x =>
    isDayPriced(equipmentRegister.find(r => String(r.id) === x.registerId)) && ![0, 1].includes(num(x.hours))
  )) {
    e.eq = 'Day-priced equipment needs 1 day (worked) or 0 (did not work).'
  }
  if (mats.some(x =>
    (!x.registerId && x.name.trim().length < 2) || !(num(x.qty) >= 0)
  )) {
    e.mats = 'Select a registered material and enter a valid quantity.'
  }
  if ((fuelLitres > 0 || fuelUsedLitres > 0) && !materialsLoading && !materialsError && !fuelItem) {
    e.fuel = 'Diesel was received, but Mazout is not in this project\'s Materials register. Add it on the Materials page first.'
  }
  if (subs.some(s =>
    (s.contractItemId || s.quantity.trim()) &&
    (!s.contractItemId || !validQty(s.quantity))
  )) {
    e.subs = 'Each subcontract row needs an item and a quantity greater than zero.'
  } else if (new Set(subs.map(s => s.contractItemId).filter(Boolean)).size !== subs.filter(s => s.contractItemId).length) {
    e.subs = 'Each contracted item can be used only once per report.'
  }
  if (wk.some(w =>
    w.role.trim().length < 2 ||
    !Number.isInteger(num(w.count)) ||
    num(w.count) < 0 ||
    !Number.isInteger(num(w.wage)) ||
    num(w.wage) < 0
  )) {
    e.wk = 'Each worker line needs a role, whole number of people and labor rate.'
  }

  if (oc.some(x =>
    x.name.trim().length < 2 || x.description.trim().length < 2 || !x.unit ||
    !(num(x.quantity) > 0) || !(num(x.rate) > 0)
  )) {
    e.costs = 'Each other cost needs a name, description, unit, quantity and rate.'
  }

  const labor = wk.reduce(
    (a, w) => a + num(w.count) * num(w.wage),
    0
  )

  const m = useMutation({
    mutationFn: async (d: ReportInput) => {
      const r = code
        ? await updateReport(code, d)
        : await createReport(d)

      const reportCode = code ?? r.id

      if (photos.length && reportCode) {
        setUploadError('')
        for (const p of photos) {
          await uploadReportPhoto(reportCode, p.file, p.caption)
        }
      }

      return r
    },

    onSuccess: r => {
      reportKeys.forEach(k => qc.invalidateQueries({ queryKey: [k] }))
      ;['suggestions', 'report'].forEach(k =>
        qc.invalidateQueries({ queryKey: [k] })
      )
      setAsk(null)
      r.warnings?.length ? setWarn(r.warnings) : onClose()
    },
  })

  const build = (): ReportInput => {
    const list = boq
      .map(w => boqItems.find(item => String(item.id) === w.boqItemId)?.description)
      .filter(Boolean) as string[]

    return {
      project: v.project,
      site: v.site,
      supervisorId: v.supervisor ? Number(v.supervisor) : null,
      date: v.date,
      activity: list[0]?.slice(0, 120) ?? 'BOQ work completed',
      status: v.status,
      startTime: v.start,
      endTime: v.end,
      challenge: v.challenge.trim(),
      notes: v.notes.trim(),

      activities: acts
        .filter(a => a.description.trim())
        .map(a => ({
          description: a.description.trim(),
          quantity: num(a.quantity),
          location: a.location.trim(),
        })),

      equipment: eq.map(x => {
        const registered = equipmentRegister.find(r => String(r.id) === x.registerId)
        const opening = openingFor(x)
        const received = num(x.received)
        const used = num(x.used)
        return {
          kind: x.kind,
          equipmentRegisterId: x.registerId ? Number(x.registerId) : null,
          name: registered ? `${registered.name} / ${registered.plate_no}` : x.name.trim(),
          details: x.details.trim(),
          hours: num(x.hours),
          fuelOpening: opening,
          tripsSand: num(x.sand),
          tripsStones: num(x.stones),
          fuelReceived: received,
          fuelUsed: used,
          fuelBalance: opening + received - used,
        }
      }),

      materials: [
        ...mats.map(x => {
          const registered = materialRegister.find(r => String(r.id) === x.registerId)
          return {
            kind: x.kind,
            materialRegisterId: x.registerId ? Number(x.registerId) : null,
            name: registered?.description ?? x.name.trim(),
            quantity: num(x.qty),
            unit: registered?.unit ?? x.unit.trim(),
          }
        }),
        // Automatic Mazout lines: received from the machines' fuel received, used from their fuel used.
        ...(fuelLitres > 0 && fuelItem ? [{
          kind: 'received' as const,
          materialRegisterId: fuelItem.id,
          name: fuelItem.description,
          quantity: fuelLitres,
          unit: fuelItem.unit,
        }] : []),
        ...(fuelUsedLitres > 0 && fuelItem ? [{
          kind: 'used' as const,
          materialRegisterId: fuelItem.id,
          name: fuelItem.description,
          quantity: fuelUsedLitres,
          unit: fuelItem.unit,
        }] : []),
      ],

      costs: oc.map(x => ({
        category: x.name.trim(),
        description: x.description.trim(),
        unit: x.unit,
        quantity: num(x.quantity),
        rate: num(x.rate),
      })),

      workers: wk.map(w => ({
        role: w.role.trim(),
        headcount: num(w.count),
        dailyWage: num(w.wage),
      })),

      subcontractWork: subs
        .filter(s => s.contractItemId && s.quantity.trim())
        .map(s => ({
          contractItemId: Number(s.contractItemId),
          quantity: s.quantity.trim(),
        })),

      work: boq
        .filter(w => w.boqItemId && w.quantity.trim())
        .map(w => ({
          boqItemId: Number(w.boqItemId),
          quantity: num(w.quantity),
        })),
    }
  }

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault()
    setTouched(true)

    if (Object.keys(e).length || taken) return

    m.reset()
    setAsk('save')
  }

  const tryClose = () => dirty && !m.isPending
    ? setAsk('discard')
    : onClose()

  const set = (k: keyof typeof v, val: string) => {
    if (k === 'project' && val !== v.project) { setBoq([]); setSubs([]) }
    setV(p => ({
      ...p,
      [k]: val,
      ...(k === 'project' ? { site: '' } : {}),
    }))
  }

  const Err = ({ k }: { k: string }) =>
    touched && e[k]
      ? <p className="mt-1 text-xs text-red-600">{e[k]}</p>
      : null

  const inputError = (k: string) =>
    touched && e[k] ? 'border-red-400' : 'border-slate-200'

  if (warn) {
    return (
      <Shell title="Report saved" onClose={onClose}>
        <p className="mb-2 text-sm">
          The report was saved. Please check these fuel balances:
        </p>
        <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-amber-700">
          {warn.map(w => <li key={w}>{w}</li>)}
        </ul>
        <div className="flex justify-end">
          <button onClick={onClose} className="rounded-full bg-brand px-5 py-2 text-sm font-medium text-white transition hover:opacity-90">
            Close
          </button>
        </div>
      </Shell>
    )
  }

  return (
    <>
      <Shell title={title} onClose={tryClose}>
        <form onSubmit={submit} noValidate className="space-y-5">

          <datalist id="eq-names">
            {sg?.equipment.map(x => <option key={x} value={x} />)}
          </datalist>

          <datalist id="mat-names">
            {sg?.materials.map(x => <option key={x} value={x} />)}
          </datalist>

          <Section title="General Information" subtitle="Project, site, supervisor and working hours">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">

              <Field label="Project">
                <select
                  disabled={!!code}
                  value={v.project}
                  onChange={ev => set('project', ev.target.value)}
                  className={`${cls} disabled:bg-slate-50 ${inputError('project')}`}
                >
                  <option value="">Select project...</option>
                  {fd?.projects.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.id}  -  {p.name}
                    </option>
                  ))}
                </select>
                <Err k="project" />
              </Field>

              <Field label="Site">
                <select
                  value={v.site}
                  disabled={!v.project}
                  onChange={ev => set('site', ev.target.value)}
                  className={`${cls} ${inputError('site')}`}
                >
                  <option value="">Select site...</option>
                  {sites.map(s => <option key={s}>{s}</option>)}
                </select>
                <Err k="site" />
              </Field>

              <Field label="Supervisor">
                <select
                  value={v.supervisor}
                  onChange={ev => set('supervisor', ev.target.value)}
                  className={`${cls} ${inputError('supervisor')}`}
                >
                  <option value="">Select supervisor...</option>
                  {fd?.supervisors.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                <Err k="supervisor" />
              </Field>

              <Field label="Report date">
                <input
                  type="date"
                  value={v.date}
                  onChange={ev => set('date', ev.target.value)}
                  className={`${cls} ${inputError('date')}`}
                />
                <Err k="date" />
                {taken && (
                  <p className="mt-1 text-xs text-red-600">
                    {supervisorName} already has a report for this site on this date ({taken.id}).
                  </p>
                )}
              </Field>

              <Field label="Work started">
                <input
                  type="time"
                  value={v.start}
                  onChange={ev => set('start', ev.target.value)}
                  className={cls}
                />
              </Field>

              <Field label="Work ended">
                <input
                  type="time"
                  value={v.end}
                  onChange={ev => set('end', ev.target.value)}
                  className={`${cls} ${inputError('end')}`}
                />
                <Err k="end" />
              </Field>
            </div>

            {v.start && v.end && v.end > v.start && (
              <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                Working duration: {(() => {
                  const mins =
                    (Number(v.end.slice(0, 2)) * 60 + Number(v.end.slice(3))) -
                    (Number(v.start.slice(0, 2)) * 60 + Number(v.start.slice(3)))
                  return `${Math.floor(mins / 60)} hours ${mins % 60} minutes`
                })()}
              </p>
            )}
          </Section>

          <Section
            title="Work Done" icon={Hammer}
            subtitle="Select contract BOQ items and enter quantities completed"
            add="Add BOQ item"
            onAdd={() => setBoq([...boq, { boqItemId: '', quantity: '' }])}
          >
            {boqLoading && <p className="text-sm text-slate-500">Loading project BOQ...</p>}
            {boqError && <p className="text-sm text-red-600">Could not load project BOQ items.</p>}
            {!boqLoading && !boqError && boqItems.length === 0 && (
              <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                No BOQ items are registered for this project yet.
              </p>
            )}
            {boq.map((w, i) => (
              <div key={i} className="mt-3 grid grid-cols-1 items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50/50 p-4 sm:grid-cols-[minmax(0,1fr)_180px_auto]">
                <Field label={`BOQ Item ${i + 1}`}>
                  <select value={w.boqItemId}
                    onChange={ev => upd(boq, setBoq, i, { boqItemId: ev.target.value })}
                    className={cls}>
                    <option value="">Select BOQ item...</option>
                    {boqGroups.map(([label, list]) => (
                      <optgroup key={label || 'none'} label={label || 'No section'}>
                        {list.map(item => (
                          <option key={item.id} value={String(item.id)}>
                            {item.item_no} · {item.description} ({item.unit})
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </Field>
                <Field label="Quantity completed">
                  <input type="number" min="0" step="any" value={w.quantity}
                    onChange={ev => upd(boq, setBoq, i, { quantity: ev.target.value })}
                    className={cls} />
                </Field>
                <Remove onClick={() => drop(boq, setBoq, i)} />
              </div>
            ))}
            <Err k="boq" />
          </Section>

          <Section
            title="Subcontracted Work" icon={ClipboardList}
            subtitle="Select the project's contracted items and enter the quantity done"
            add="Add subcontract item"
            onAdd={() => setSubs([...subs, { contractItemId: '', quantity: '' }])}
          >
            {contractLoading && subs.length > 0 && <p className="text-sm text-slate-500">Loading contracted items...</p>}
            {contractError && <p className="text-sm text-red-600">Could not load the contracted items.</p>}
            {!contractLoading && !contractError && contractItems.length === 0 && subs.length > 0 && (
              <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                No contracted items are registered for this project yet. Add them on the Subcontractors page.
              </p>
            )}
            {subs.map((s, i) => {
              const picked = contractItems.find(item => String(item.id) === s.contractItemId)
              return (
                <div key={i} className="mt-3 grid grid-cols-1 items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50/50 p-4 sm:grid-cols-[minmax(0,1fr)_180px_auto]">
                  <Field label={`Contracted item ${i + 1}`}>
                    <select value={s.contractItemId}
                      onChange={ev => upd(subs, setSubs, i, { contractItemId: ev.target.value })}
                      className={cls}>
                      <option value="">Select contracted item...</option>
                      {contractGroups.map(g => (
                        <optgroup key={g.key} label={g.label}>
                          {g.items.map(item => (
                            <option key={item.id} value={String(item.id)}
                              disabled={subs.some((x, j) => j !== i && x.contractItemId === String(item.id))}>
                              {item.item_no} · {item.description} ({item.unit})
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </Field>
                  <Field label={`Quantity done${picked ? ` (${picked.unit})` : ''}`}>
                    <input type="text" inputMode="decimal" value={s.quantity}
                      onChange={ev => upd(subs, setSubs, i, { quantity: ev.target.value })}
                      className={cls} placeholder="e.g. 0.2" />
                  </Field>
                  <Remove onClick={() => drop(subs, setSubs, i)} />
                  {picked && (
                    <p className="text-xs text-slate-500 sm:col-span-3">
                      Contract rate {trimDec(picked.rate)} RWF per {picked.unit} · contracted quantity {trimDec(picked.quantity)}.
                      The cost is counted when this report is approved.
                    </p>
                  )}
                </div>
              )
            })}
            <Err k="subs" />
          </Section>

          <Section
            title="Equipment Used" icon={Wrench}
            subtitle="Select equipment from this project's register"
            add="Add equipment"
            onAdd={() => setEq([...eq, {
              kind: 'Machine', registerId: '', name: '', details: '',
              hours: '', sand: '0', stones: '0', opening: '0',
              received: '0', used: '0',
            }])}
          >
            {equipmentLoading && <p className="text-sm text-slate-500">Loading equipment register...</p>}
            {equipmentError && <p className="text-sm text-red-600">Could not load equipment register.</p>}
            {eq.map((x, i) => {
              const perDay = isDayPriced(equipmentRegister.find(r => String(r.id) === x.registerId))
              return (
                <div key={i} className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">Equipment {i + 1}</span>
                    <Remove onClick={() => drop(eq, setEq, i)} />
                  </div>
                  {!x.registerId && x.name && (
                    <p className="mb-2 text-xs text-amber-700">Previously saved equipment: {x.name}</p>
                  )}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Field label="Type">
                      <select value={x.kind}
                        onChange={ev => upd(eq, setEq, i, { kind: ev.target.value as Eq['kind'] })}
                        className={cls}>
                        <option>Machine</option><option>Truck</option><option>Tool</option>
                      </select>
                    </Field>
                    <Field label="Registered equipment">
                      <select value={x.registerId} disabled={equipmentLoading}
                        onChange={ev => {
                          const r = equipmentRegister.find(item => String(item.id) === ev.target.value)
                          upd(eq, setEq, i, {
                            registerId: ev.target.value,
                            opening: '0',
                            name: r ? `${r.name} / ${r.plate_no}` : x.name,
                            // Day-priced equipment starts at 1 day; switching to hour-priced clears it.
                            hours: isDayPriced(r) ? '1' : (isDayPriced(equipmentRegister.find(item => String(item.id) === x.registerId)) ? '' : x.hours),
                          })
                        }} className={cls}>
                        <option value="">Select equipment...</option>
                        {equipmentRegister.map(r => (
                          <option key={r.id} value={String(r.id)}>{r.name} / {r.plate_no}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Activity / Details">
                      <input value={x.details}
                        onChange={ev => upd(eq, setEq, i, { details: ev.target.value })}
                        placeholder="What was it used for?" className={cls} />
                    </Field>
                    <Field label={perDay ? 'Days used' : 'Hours used'}>
                      <input type="number" min="0" max={perDay ? 1 : 24} step={perDay ? 1 : 'any'} value={x.hours}
                        onChange={ev => upd(eq, setEq, i, { hours: ev.target.value })}
                        className={cls} />
                      {perDay && <span className="mt-1 block text-[11px] text-slate-400">Day rate: 1 = worked today (charged as 1 day), 0 = did not work</span>}
                    </Field>
                  </div>
                  {x.kind === 'Truck' && (
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <Field label="Trips (sand)">
                        <input type="number" min="0" value={x.sand}
                          onChange={ev => upd(eq, setEq, i, { sand: ev.target.value })} className={cls} />
                      </Field>
                      <Field label="Trips (stones)">
                        <input type="number" min="0" value={x.stones}
                          onChange={ev => upd(eq, setEq, i, { stones: ev.target.value })} className={cls} />
                      </Field>
                    </div>
                  )}
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-4">
                    <Field label="Opening balance (L)">
                      <input type="number" min="0" step="any"
                        readOnly={fuelLoading || !x.name || !!previousFor(x)}
                        value={fuelLoading || !x.name ? '' : previousFor(x)?.openingBalance ?? x.opening}
                        onChange={ev => upd(eq, setEq, i, { opening: ev.target.value })}
                        className={`${cls} ${fuelLoading || !x.name || previousFor(x) ? 'cursor-not-allowed bg-slate-100 text-slate-600' : ''}`} />
                      <span className="mt-1 block text-[11px] text-slate-400">
                        {!x.name ? 'Select equipment first' : fuelLoading ? 'Loading...' : previousFor(x) ? 'From the previous report' : 'No earlier report: enter the opening fuel'}
                      </span>
                    </Field>
                    <Field label="Fuel received (L)">
                      <input type="number" min="0" step="any" value={x.received}
                        onChange={ev => upd(eq, setEq, i, { received: ev.target.value })} className={cls} />
                    </Field>
                    <Field label="Fuel used (L)">
                      <input type="number" min="0" step="any" value={x.used}
                        onChange={ev => upd(eq, setEq, i, { used: ev.target.value })} className={cls} />
                    </Field>
                    <div className="rounded-xl bg-brand/5 p-3">
                      <p className="text-xs font-medium text-brand">Closing balance</p>
                      <p className="mt-2 text-sm font-semibold text-brand">
                        {openingFor(x) + num(x.received) - num(x.used)} L
                      </p>
                      <p className="mt-1 text-xs text-brand">Opening + Received − Used</p>
                    </div>
                  </div>
                </div>
              )
            })}
            <Err k="eq" />
          </Section>

          {(['received', 'used'] as const).map(kind => (
            <Section
              key={kind}
              title={kind === 'received' ? 'Materials Received' : 'Materials Used'}
              icon={kind === 'received' ? Truck : Package}
              subtitle={kind === 'received' ? 'Materials delivered to the site (stock in, not charged)' : 'Materials consumed during work (this is what is charged)'}
              add={kind === 'received' ? 'Add received' : 'Add used'}
              onAdd={() => setMats([...mats, {
                kind, registerId: '', name: '', qty: '', unit: '',
              }])}
            >
              {materialsLoading && <p className="text-sm text-slate-500">Loading materials register...</p>}
              {materialsError && <p className="text-sm text-red-600">Could not load materials register.</p>}
              {(kind === 'received' ? fuelLitres : fuelUsedLitres) > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-brand/25 bg-brand/5 p-4">
                  <div>
                    <p className="text-sm font-semibold text-brand">
                      {fuelItem?.description ?? 'Mazout'}: {trimDec(String(kind === 'received' ? fuelLitres : fuelUsedLitres))} {fuelItem?.unit ?? 'L'}
                    </p>
                  </div>
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-500">Automatic</span>
                </div>
              )}
              {mats.filter(x => x.kind === kind).length === 0 && (kind === 'received' ? fuelLitres : fuelUsedLitres) <= 0 && (
                <p className="text-xs text-slate-400">No materials {kind} added.</p>
              )}
              {mats.map((x, i) => {
                if (x.kind !== kind) return null
                const registered = materialRegister.find(r => String(r.id) === x.registerId)
                return (
                  <div key={i} className="flex flex-wrap items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
                    {!x.registerId && x.name && (
                      <p className="w-full text-xs text-amber-700">Previously saved: {x.name} ({x.unit})</p>
                    )}
                    <div className="min-w-48 flex-1">
                      <Field label="Registered material">
                        <select value={x.registerId} disabled={materialsLoading}
                          onChange={ev => {
                            const r = materialRegister.find(item => String(item.id) === ev.target.value)
                            upd(mats, setMats, i, {
                              registerId: ev.target.value,
                              name: r?.description ?? x.name,
                              unit: r?.unit ?? x.unit,
                            })
                          }} className={cls}>
                          <option value="">Select material...</option>
                          {stockMaterials.map(r => (
                            <option key={r.id} value={String(r.id)}
                              disabled={mats.some((y, j) => j !== i && y.kind === kind && y.registerId === String(r.id))}>
                              {r.description} ({r.unit})
                            </option>
                          ))}
                        </select>
                      </Field>
                    </div>
                    <Field label="Quantity">
                      <input type="number" min="0" step="any" value={x.qty}
                        onChange={ev => upd(mats, setMats, i, { qty: ev.target.value })}
                        className={`${small} w-28`} />
                    </Field>
                    <div className="min-w-20">
                      <Field label="Unit">
                        <div className={`${small} mt-1 min-w-20 bg-slate-100`}>
                          {registered?.unit ?? x.unit ?? '—'}
                        </div>
                      </Field>
                    </div>
                    <Remove onClick={() => drop(mats, setMats, i)} />
                    {kind === 'received' && x.registerId && !mats.some(y => y.kind === 'used' && y.registerId === x.registerId) && (
                      <p className="w-full text-xs text-amber-700">
                        Not charged yet. The cost is counted when this material is entered under Materials Used.
                      </p>
                    )}
                  </div>
                )
              })}
              <Err k="mats" />
              {kind === 'received' && <Err k="fuel" />}
            </Section>
          ))}

          <Section
            title="Casual Workers" icon={Users}
            subtitle="Daily headcount and labor costs"
            add="Add workers"
            onAdd={() => setWk([...wk, { role: '', count: '', wage: '' }])}
          >
            {wk.map((w, i) => {
              return (
                <div key={i} className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">
                      Worker category {i + 1}
                    </span>
                    <Remove onClick={() => drop(wk, setWk, i)} />
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <Field label="Worker category">
                      <select
                        value={w.role}
                        disabled={wagesLoading}
                        onChange={ev => {
                          const selected = workerOptions.find(c => c.role === ev.target.value)
                          upd(wk, setWk, i, {
                            role: selected?.role ?? '',
                            wage: selected ? n(selected.daily_wage) : '',
                          })
                        }}
                        className={cls}
                      >
                        <option value="">
  {wagesLoading ? 'Loading categories...' : 'Select category...'}
</option>
{workerOptions.map(c => (
  <option key={c.role} value={c.role}>
    {c.role} — {Number(c.daily_wage).toLocaleString()} RWF
  </option>
))}
                      </select>
                    </Field>

                    <Field label="Number of people">
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={w.count}
                        onChange={ev => upd(wk, setWk, i, { count: ev.target.value })}
                        className={cls}
                      />
                    </Field>

                    <Field label="Official daily labor rate (RWF)">
                      <div className={`${cls} min-h-[42px] bg-slate-100 font-semibold text-slate-700`}>
                        {w.wage ? rwf(num(w.wage)) : 'Select a category'}
                      </div>
                    </Field>
                  </div>
                  {wagesError && (
                    <p className="mt-2 text-xs text-red-600">
                      Could not load official labor categories. {errMsg(wagesError)}
                    </p>
                  )}

                  <p className="mt-2 text-right text-xs text-slate-500">
                    Line cost:{' '}
                    <span className="font-semibold text-slate-700">
                      {rwf(num(w.count) * num(w.wage))}
                    </span>
                  </p>
                </div>
              )
            })}

            {wk.length > 0 && (
              <div className="rounded-2xl bg-brand/5 p-3.5 text-right text-sm font-semibold text-brand">
                Total labor cost: {rwf(labor)}  -  Total people: {wk.reduce((a, w) => a + num(w.count), 0)}
              </div>
            )}

            <Err k="wk" />
          </Section>

          <Section
            title="Other Costs" icon={ClipboardList}
            subtitle="Extra costs for this day"
            add="Add cost"
            onAdd={() => setOc([...oc, { name: '', description: '', unit: '', quantity: '', rate: '' }])}
          >
            {oc.map((x, i) => (
              <div key={i} className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">Cost {i + 1}</span>
                  <Remove onClick={() => drop(oc, setOc, i)} />
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <Field label="Cost name">
                    <input value={x.name} maxLength={40} className={cls}
                      onChange={ev => upd(oc, setOc, i, { name: ev.target.value })} />
                  </Field>
                  <Field label="Description">
                    <input value={x.description} maxLength={200} className={cls}
                      onChange={ev => upd(oc, setOc, i, { description: ev.target.value })} />
                  </Field>
                  <Field label="Unit">
                    <select value={x.unit} className={cls}
                      onChange={ev => upd(oc, setOc, i, { unit: ev.target.value })}>
                      <option value="">Select unit</option>
                      {COST_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </Field>
                  <Field label="Quantity">
                    <input type="number" min="0" step="any" value={x.quantity} className={cls}
                      onChange={ev => upd(oc, setOc, i, { quantity: ev.target.value })} />
                  </Field>
                  <Field label="Rate (RWF)">
                    <input type="number" min="0" step="any" value={x.rate} className={cls}
                      onChange={ev => upd(oc, setOc, i, { rate: ev.target.value })} />
                  </Field>
                  <Field label="Amount (RWF)">
                    <div className={`${cls} bg-slate-100 font-semibold text-slate-700`}>
                      {rwf(num(x.quantity) * num(x.rate))}
                    </div>
                  </Field>
                </div>
              </div>
            ))}
            <Err k="costs" />
          </Section>

          <Section
            title="Challenges" icon={Flag}
            subtitle="Site issues, delays or difficulties"
            add="Add challenge"
            onAdd={() => set('challenge', v.challenge ? v.challenge + '\n' : '')}
          >
            <textarea
              rows={4}
              value={v.challenge}
              onChange={ev => set('challenge', ev.target.value)}
              className={cls}
              placeholder="Record challenges encountered during the work..."
            />
            <p className="text-xs text-slate-500">
              You can record multiple challenges on separate lines.
            </p>
          </Section>

          <Section title="Site Progress Pictures" icon={Camera} subtitle="Attach site photos and optional captions">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="hidden"
              onChange={ev => {
                const files = Array.from(ev.target.files ?? [])
                setPhotos(prev => [
                  ...prev,
                  ...files.map(file => ({ file, caption: '' })),
                ])
                ev.target.value = ''
              }}
            />

            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand/30 bg-brand/5 p-5 text-sm font-medium text-brand hover:bg-brand/10"
            >
              <ImagePlus size={18} />Add site photos
            </button>

            <p className="text-xs text-slate-500">
              JPG, PNG or WEBP. Maximum 15 MB per image.
            </p>

            {photos.map((p, i) => (
              <div key={`${p.file.name}-${i}`} className="flex gap-3 rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
                <img
                  src={URL.createObjectURL(p.file)}
                  alt="Site preview"
                  className="h-20 w-20 rounded-lg object-cover"
                />

                <div className="flex-1">
                  <Field label="Caption">
                    <input
                      value={p.caption}
                      onChange={ev => upd(photos, setPhotos, i, { caption: ev.target.value })}
                      placeholder="Describe this photo"
                      className={cls}
                    />
                  </Field>
                  <p className="mt-1 truncate text-xs text-slate-500">{p.file.name}</p>
                </div>

                <Remove onClick={() => drop(photos, setPhotos, i)} />
              </div>
            ))}

            {uploadError && <p className="text-sm text-red-600">{uploadError}</p>}
          </Section>

          <Section title="Additional Comments" icon={MessageSquare} subtitle="Other observations or notes">
            <textarea
              rows={4}
              value={v.notes}
              onChange={ev => set('notes', ev.target.value)}
              className={cls}
              placeholder="Any additional comments..."
            />
          </Section>

          {code && (
            <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
              Saving changes sends this report back to Pending. It must be approved again before it counts towards project totals.
            </p>
          )}

          {m.error && (
            <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
              {errMsg(m.error)}
            </p>
          )}

          {touched && Object.keys(e).length > 0 && (
            <p className="text-sm text-red-600">
              Please fix the highlighted problems above.
            </p>
          )}

          <div className="sticky bottom-0 -mx-5 -mb-5 flex justify-end gap-2 border-t border-slate-100 bg-white px-5 py-4 sm:-mx-7 sm:px-7">
            <button
              type="button"
              onClick={tryClose}
              className="rounded-full border border-slate-200 px-5 py-2.5 text-sm transition hover:bg-slate-50"
            >
              Cancel
            </button>

            <button
              disabled={m.isPending || !!taken}
              className="rounded-full bg-brand px-6 py-2.5 text-sm font-medium text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
            >
              {m.isPending ? 'Saving...' : code ? 'Save changes' : 'Add report'}
            </button>
          </div>
        </form>
      </Shell>

      {ask === 'save' && (
        <ConfirmDialog
          title={code ? `Save changes to report ${code}?` : 'Add this report?'}
          confirmLabel={code ? 'Yes, save changes' : 'Yes, add report'}
          busy={m.isPending}
          error={m.error ? errMsg(m.error) : undefined}
          onConfirm={() => m.mutate(build())}
          onCancel={() => {
            m.reset()
            setAsk(null)
          }}
        >
          {code
            ? 'Your changes replace the saved report. The report will be sent back for approval.'
            : `This adds a report for ${fd?.projects.find(p => p.id === v.project)?.name ?? v.project} (${v.site}, ${v.date}).`}
        </ConfirmDialog>
      )}

      {ask === 'discard' && (
        <ConfirmDialog
          danger
          title="Discard your changes?"
          confirmLabel="Yes, discard"
          cancelLabel="Keep editing"
          onConfirm={onClose}
          onCancel={() => setAsk(null)}
        >
          Everything you typed in this report will be lost.
        </ConfirmDialog>
      )}
    </>
  )
}




