
import { api } from '../lib/api'

export type RStatus = 'Pending' | 'Approved' | 'Returned'

export const CATEGORIES = [
  ['expenses', 'Expenses'],
  ['material', 'Material'],
  ['equipment', 'Equipment'],
  ['labor', 'Labor'],
  ['subcontractor', 'Subcontractor'],
  ['other', 'Other'],
] as const

export const reportKeys = [
  'reports',
  'report',
  'report-history',
  'project-reports',
  'projects',
  'project',
  'sites',
  'supervisors',
  'supervisor',
  'management',
  'section',
  'finance',
  'finance-list',
  'dashboard',
  'analytics',
  'work-done',
  'progress',
  'boq',
  'boq-full',
]

export interface ReportRow {
  id: string
  date: string
  projectId: string
  projectName: string
  site: string
  supervisor: string | null
  activity: string
  status: RStatus
  returnNote: string | null
}

interface RawRow {
  id: string
  date: string
  project_id: string
  project_name: string
  site: string
  supervisor: string | null
  activity: string
  status: RStatus
  return_note: string | null
}

const row = (r: RawRow): ReportRow => ({
  id: r.id,
  date: r.date,
  projectId: r.project_id,
  projectName: r.project_name,
  site: r.site,
  supervisor: r.supervisor,
  activity: r.activity,
  status: r.status,
  returnNote: r.return_note,
})

export interface ReportQuery {
  project: string
  site: string
  from: string
  to: string
  status: string
  search: string
  sort?: 'asc' | 'desc'
}

const params = (q: ReportQuery) => ({
  project: q.project || undefined,
  site: q.site || undefined,
  date_from: q.from || undefined,
  date_to: q.to || undefined,
  status: q.status || undefined,
  search: q.search || undefined,
  sort: q.sort || undefined,
})

export const listReports = async (
  q: ReportQuery,
  page: number,
  size: number,
) => {
  const { data } = await api.get('/reports', {
    params: { ...params(q), page, size },
  })

  return {
    rows: (data.items as RawRow[]).map(row),
    total: data.total as number,
  }
}

export const fetchAllReports = async (q: ReportQuery) => {
  // For export: walks every page (the server allows 100 per page)
  const out: ReportRow[] = []

  for (let page = 1; ; page++) {
    const r = await listReports(q, page, 100)
    out.push(...r.rows)

    if (out.length >= r.total || !r.rows.length) return out
  }
}

export interface ActivityLine {
  description: string
  quantity: number
  location: string
}

export interface EquipmentLine {
  kind: 'Machine' | 'Truck' | 'Tool'
  equipmentRegisterId: number | null
  name: string
  details: string
  hours: number
  fuelOpening: number
  tripsSand: number
  tripsStones: number
  fuelReceived: number
  fuelUsed: number
  fuelBalance: number
  rateSnapshot?: number | null
  rateUnit?: 'hour' | 'day' | null
  rateSource?: string | null
}

export interface MaterialLine {
  kind: 'received' | 'used'
  materialRegisterId: number | null
  name: string
  quantity: number
  unit: string
  rateSnapshot?: number | null
  rateSource?: string | null
}

export interface WorkerLine {
  role: string
  headcount: number
  dailyWage: number
}

export interface CostLine {
  category: string
  description: string
  unit: string
  quantity: number
  rate: number
}

export interface SubcontractWorkLine {
  id: number
  contractItemId: number
  itemNo: string
  description: string
  unit: string
  quantity: string
  rate: string
  amount: string
  contractedQuantity: string
}

export interface ReportDetail {
  id: string
  project: string
  projectName: string
  site: string
  supervisorId: number | null
  supervisor: string | null
  date: string
  status: RStatus
  returnNote: string | null
  photos: { url: string; caption: string | null }[]
  reviewedAt: string | null
  reviewedBy: string | null
  startTime: string
  endTime: string
  challenge: string
  notes: string

  activities: ActivityLine[]
  equipment: EquipmentLine[]
  materials: MaterialLine[]
  workers: WorkerLine[]
  subcontractWork: SubcontractWorkLine[]
  costs: (CostLine & { amount: number })[]

  work: {
    id: number
    boqItemId: number
    itemNo: number
    description: string
    unit: string
    rate: number
    quantity: number
    amount: number
    verifiedQuantity: number
    remainingQuantity: number
    verificationHistory: {
      id: number
      verifiedQuantity: number
      verificationDate: string
      verifiedBy: string
      notes: string | null
    }[]
  }[]
}

export const getReport = async (code: string): Promise<ReportDetail> => {
  const { data: d } = await api.get(`/reports/${code}`)

  return {
    id: d.id,
    project: d.project,
    projectName: d.project_name,
    site: d.site,
    supervisorId: d.supervisor_id,
    supervisor: d.supervisor ?? null,
    date: d.report_date,
    status: d.status,
    returnNote: d.return_note,
    notes: d.notes ?? null,
    photos: d.photos ?? [],
    reviewedAt: d.reviewed_at,
    reviewedBy: d.reviewed_by,
    startTime: d.start_time ?? '',
    endTime: d.end_time ?? '',
    challenge: d.challenge ?? '',

    activities: (d.activity_details ?? []).map(
      (a: { description: string; quantity?: number; location?: string | null }) => ({
        description: a.description,
        quantity: Number(a.quantity ?? 0),
        location: a.location ?? '',
      }),
    ),

    work: (d.work ?? []).map(
      (w: {
        id: number
        boq_item_id: number
        item_no: number
        description: string
        unit: string
        rate: number
        quantity: number
        amount: number
        verified_quantity: number
        remaining_quantity: number
        verification_history?: {
          id: number
          verified_quantity: number
          verification_date: string
          verified_by: string
          notes: string | null
        }[]
      }) => ({
        id: w.id,
        boqItemId: w.boq_item_id,
        itemNo: w.item_no,
        description: w.description,
        unit: w.unit,
        rate: Number(w.rate),
        quantity: Number(w.quantity),
        amount: Number(w.amount),
        verifiedQuantity: Number(w.verified_quantity ?? 0),
        remainingQuantity: Number(w.remaining_quantity ?? w.quantity),
        verificationHistory: (w.verification_history ?? []).map(v => ({
          id: v.id,
          verifiedQuantity: Number(v.verified_quantity),
          verificationDate: v.verification_date,
          verifiedBy: v.verified_by,
          notes: v.notes ?? null,
        })),
      }),
    ),

    equipment: d.equipment.map(
      (e: {
        name: string
        details: string | null
        hours: number
        equipment_register_id?: number | null
        fuel_opening?: number | null
        fuel_received: number
        fuel_used: number
        fuel_balance: number
        kind?: 'Machine' | 'Truck' | 'Tool'
        trips_sand?: number
        trips_stones?: number
        rate_snapshot?: number | null
        rate_unit?: 'hour' | 'day' | null
        rate_source?: string | null
      }) => ({
        kind: e.kind ?? 'Machine',
        equipmentRegisterId: e.equipment_register_id ?? null,
        name: e.name,
        details: e.details ?? '',
        hours: e.hours,
        fuelOpening: Number(e.fuel_opening ?? 0),
        tripsSand: e.trips_sand ?? 0,
        tripsStones: e.trips_stones ?? 0,
        fuelReceived: e.fuel_received,
        fuelUsed: e.fuel_used,
        fuelBalance: e.fuel_balance,
        rateSnapshot: e.rate_snapshot ?? null,
        rateUnit: e.rate_unit ?? null,
        rateSource: e.rate_source ?? null,
      }),
    ),

    materials: (d.materials ?? []).map((m: {
      kind: 'received' | 'used'
      name: string
      quantity: number
      unit: string
      material_register_id?: number | null
      rate_snapshot?: number | null
      rate_source?: string | null
    }) => ({
      kind: m.kind,
      materialRegisterId: m.material_register_id ?? null,
      name: m.name,
      quantity: Number(m.quantity),
      unit: m.unit,
      rateSnapshot: m.rate_snapshot ?? null,
      rateSource: m.rate_source ?? null,
    })),

    workers: d.workers.map(
      (w: {
        role: string
        headcount: number
        daily_wage: number
      }) => ({
        role: w.role,
        headcount: w.headcount,
        dailyWage: w.daily_wage,
      }),
    ),

    costs: (d.costs ?? []).map((c: CostLine & { amount: number }) => ({
      category: c.category,
      description: c.description,
      unit: c.unit ?? '',
      quantity: Number(c.quantity ?? 0),
      rate: Number(c.rate ?? 0),
      amount: Number(c.amount),
    })),

    subcontractWork: (d.subcontract_work ?? []).map(
      (s: {
        id: number
        contract_item_id: number
        item_no: string
        description: string
        unit: string
        quantity: string
        rate: string
        amount: string
        contracted_quantity: string
      }) => ({
        id: s.id,
        contractItemId: s.contract_item_id,
        itemNo: String(s.item_no),
        description: s.description,
        unit: s.unit,
        quantity: String(s.quantity),
        rate: String(s.rate),
        amount: String(s.amount),
        contractedQuantity: String(s.contracted_quantity),
      }),
    ),
  }
}

export interface ReportInput {
  project: string
  site: string
  supervisorId: number | null
  date: string
  activity: string
  status: RStatus
  startTime: string
  endTime: string
  challenge: string
  notes: string

  activities: ActivityLine[]
  equipment: EquipmentLine[]
  materials: MaterialLine[]
  workers: WorkerLine[]
  costs: CostLine[]

  work: {
    boqItemId: number
    quantity: number
  }[]

  // Subcontracted work, picked from the project's contracted items.
  // Quantities are decimal strings so they are sent exactly as typed.
  subcontractWork?: {
    contractItemId: number
    quantity: string
  }[]
}

const body = (d: ReportInput) => ({
  project: d.project,
  site: d.site,
  supervisor_id: d.supervisorId,
  report_date: d.date,
  activity: d.activity,
  status: d.status,
  start_time: d.startTime || null,
  end_time: d.endTime || null,
  challenge: d.challenge || null,
  notes: d.notes || null,

  activities: d.activities.map((a) => ({
    description: a.description,
    quantity: a.quantity,
    location: a.location || null,
  })),

  work: d.work.map((w) => ({
    boq_item_id: w.boqItemId,
    quantity: w.quantity,
  })),

  costs: d.costs.map((c) => ({
    category: c.category,
    description: c.description,
    unit: c.unit,
    quantity: c.quantity,
    rate: c.rate,
  })),

  equipment: d.equipment.map((e) => ({
    kind: e.kind,
    equipment_register_id: e.equipmentRegisterId,
    name: e.name,
    details: e.details || null,
    hours: e.hours,
    fuel_opening: e.fuelOpening,
    trips_sand: e.tripsSand,
    trips_stones: e.tripsStones,
    fuel_received: e.fuelReceived,
    fuel_used: e.fuelUsed,
  })),

  materials: d.materials.map((m) => ({
    kind: m.kind,
    material_register_id: m.materialRegisterId,
    name: m.name,
    quantity: m.quantity,
    unit: m.unit,
  })),

  workers: d.workers.map((w) => ({
    role: w.role,
    headcount: w.headcount,
    daily_wage: w.dailyWage,
  })),

  subcontract_work: (d.subcontractWork ?? []).map((s) => ({
    contract_item_id: s.contractItemId,
    quantity: s.quantity,
  })),
})

export interface ReportSaveResponse {
  id: string
  warnings: string[]
}

export const createReport = async (
  d: ReportInput,
): Promise<ReportSaveResponse> =>
  (await api.post('/reports', body(d))).data

export const updateReport = async (
  code: string,
  d: ReportInput,
): Promise<ReportSaveResponse> =>
  (await api.put(`/reports/${code}`, body(d))).data

// Closing fuel balance per machine = the opening balance of that machine's next report.
// Pass the code of the report being edited so it never counts as its own previous report.
export interface FuelBalance {
  equipmentRegisterId: number | null
  name: string
  openingBalance: number
}

export const getFuelBalances = async (
  project: string,
  asOf: string,
  exclude?: string,
): Promise<FuelBalance[]> => {
  const { data } = await api.get(`/projects/${project}/fuel-balances`, {
    params: { as_of: asOf || undefined, exclude: exclude || undefined },
  })
  return (data as {
    equipment_register_id: number | null
    name: string
    opening_balance: number
  }[]).map(b => ({
    equipmentRegisterId: b.equipment_register_id,
    name: b.name,
    openingBalance: Number(b.opening_balance),
  }))
}

export const getSuggestions = async () =>
  (await api.get('/suggestions')).data as {
    equipment: string[]
    materials: string[]
    roles: { role: string; daily_wage: number }[]
  }

export interface ReportWorkVerificationInput {
  verifiedQuantity: number
  verificationDate: string
  notes?: string
}

export const verifyReportWork = async (
  code: string,
  workId: number,
  input: ReportWorkVerificationInput,
) => (await api.post(`/reports/${code}/work/${workId}/verify`, {
  verified_quantity: input.verifiedQuantity,
  verification_date: input.verificationDate,
  notes: input.notes || null,
})).data
export const approveReport = async (code: string) => {
  await api.post(`/reports/${code}/approve`)
}

export const returnReport = async (code: string, note: string) => {
  await api.post(`/reports/${code}/return`, { note })
}

export const resubmitReport = async (code: string) => {
  await api.post(`/reports/${code}/resubmit`)
}

export const getHistory = async (code: string) =>
  (await api.get(`/reports/${code}/history`)).data as {
    action: string
    note: string | null
    by: string | null
    at: string
  }[]

export const deleteReport = async (code: string) => {
  await api.delete(`/reports/${code}`)
}

export const getFilterData = async () =>
  (await api.get('/filters')).data as {
    projects: { id: string; name: string; sites: string[]; supervisorIds?: number[] }[]
    supervisors: { id: number; name: string }[]
  }

export const listBoq = async (code: string) =>
  (await api.get(`/projects/${code}/boq-items`)).data as {
    id: number
    item_no: number
    description: string
    unit: string
    rate: number
    section_name?: string | null
    subsection_name?: string | null
  }[]

export const uploadReportPhoto = async (
  code: string,
  file: File,
  caption: string = '',
) => {
  const form = new FormData()
  form.append('photo', file)
  form.append('caption', caption)
  return (await api.post(`/reports/${code}/photos`, form)).data
}
