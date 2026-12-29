
import { api } from '../lib/api'

export type PeriodKey = 'all' | 'this_week' | 'this_month' | 'last_month' | 'last_2_months' | 'custom'
export interface Period { key: PeriodKey; from: string; to: string }
export interface Resolved { key: PeriodKey; from: string | null; to: string | null }

export const periodReady = (p: Period) =>
  p.key !== 'custom' || (!!p.from && !!p.to && p.from <= p.to)

const pq = (p: Period) => ({
  period: p.key,
  date_from: p.key === 'custom' ? p.from : undefined,
  date_to: p.key === 'custom' ? p.to : undefined,
})

// Everything that changes when a report is reviewed or a cost is entered
export const mgmtKeys = [
  'management',
  'section',
  'finance',
  'finance-list',
  'dashboard',
  'analytics',
  'work-done',
  'progress',
  'project',
  'projects',
  'boq-full',
  'invoices',
]

export interface MRow {
  item_no: number
  key: string
  description: string
  unit: string
  quantity: number
  rate: number | null
  rate_varies: boolean
  amount: number | null
  note: string | null
}

export const getManagement = async (code: string, p: Period) =>
  (await api.get(`/projects/${code}/management`, { params: pq(p) })).data as {
    period: Resolved
    rows: MRow[]
    total: number
    incomplete: boolean
  }

export const getSection = async <T,>(code: string, section: string, p: Period) =>
  (await api.get(`/projects/${code}/management/${section}`, { params: pq(p) })).data as {
    period: Resolved
  } & T

export interface EquipRec {
  date: string
  report: string
  site: string
  hours: number
  trips: number
  fuel_received: number
  fuel_used: number
  fuel_balance: number
  details: string | null
  amount: number | null
  rate_snapshot?: number | null
  rate_source?: string | null
}

export interface EquipGroup {
  key: string
  name: string
  days_used: number
  reports: number
  hours: number
  trips: number
  fuel_received: number
  fuel_used: number
  fuel_balance: number
  rate: number | null
  rate_id: number | null
  current_rate?: number | null
  amount: number | null
  calc: string
  rate_varies?: boolean
  unpriced_records?: number
  legacy_estimate_count?: number
  rate_source?: string | null
  records: EquipRec[]
}

export interface LabourGroup {
  key: string
  role: string
  days: number
  person_days: number
  amount: number
  rate: number | null
  rates: { wage: number; person_days: number; amount: number }[]
  calc: string
  records: {
    date: string
    report: string
    site: string
    headcount: number
    wage: number
    amount: number
  }[]
}

export interface MatGroup {
  key: string
  name: string
  unit: string
  received: number
  used: number
  balance: number
  rate: number | null
  rate_id: number | null
  current_rate?: number | null
  amount: number | null
  calc: string
  rate_varies?: boolean
  unpriced_records?: number
  legacy_estimate_count?: number
  rate_source?: string | null
  records: {
    date: string
    report: string
    site: string
    kind: string
    quantity: number
    amount: number | null
    rate_snapshot?: number | null
    rate_source?: string | null
  }[]
}

export interface OtherCost {
  id: number
  number: number | null
  date: string
  category: string
  description: string
  quantity: number | null
  unit: string | null
  rate: number | null
  amount: number
  notes: string | null
  site: string | null
}

export interface SubCost {
  id: number
  date: string
  description: string
  quantity: number | null
  unit: string | null
  rate: number | null
  amount: number
  notes: string | null
}

// ------------------------------------------------------------
// Project-level contracted work items
// Separate from actual dated spending records.

export type ContractItemUnit = 'm' | 'm2' | 'm3' | 'kg' | 'Ls' | 'pcs'

export interface ProjectContractItem {
  id: number
  project_id: number
  item_no: string
  description: string
  unit: ContractItemUnit
  quantity: string
  rate: string
  amount: string
  section_id: number | null
  subsection_id: number | null
}

export interface ProjectContractItemInput {
  item_no: string
  section_id?: number | null
  subsection_id?: number | null
  description: string
  unit: ContractItemUnit
  quantity: string
  rate: string
}

export const getContractItems = async (code: string) =>
  (await api.get(`/projects/${code}/contract-items`)).data as ProjectContractItem[]

export const createContractItem = async (
  code: string,
  d: ProjectContractItemInput,
) =>
  (await api.post(`/projects/${code}/contract-items`, d)).data as ProjectContractItem

export const updateContractItem = async (
  itemId: number,
  d: ProjectContractItemInput,
) =>
  (await api.put(`/contract-items/${itemId}`, d)).data as ProjectContractItem

export const deleteContractItem = async (itemId: number) => {
  await api.delete(`/contract-items/${itemId}`)
}

// ------------------------------------------------------------
// Contract sections and subsections (belong to the project)

export interface ContractSubsection {
  id: number
  number: string
  name: string
  description: string | null
  sortOrder: number
}

export interface ContractSection extends ContractSubsection {
  subsections: ContractSubsection[]
}

interface RawContractSubsection {
  id: number
  number?: string | null
  name: string
  description: string | null
  sort_order: number
}

interface RawContractSection extends RawContractSubsection {
  subsections?: RawContractSubsection[]
}

const mapContractSub = (s: RawContractSubsection): ContractSubsection => ({
  id: s.id,
  number: s.number ?? '',
  name: s.name,
  description: s.description,
  sortOrder: s.sort_order,
})

export const getContractSections = async (code: string): Promise<ContractSection[]> =>
  ((await api.get(`/projects/${code}/contract-sections`)).data as RawContractSection[])
    .map(s => ({
      ...mapContractSub(s),
      subsections: (s.subsections ?? []).map(mapContractSub),
    }))

type StructureInput = { number?: string; name: string; description: string | null }

export const createContractSection = async (code: string, data: StructureInput) =>
  (await api.post(`/projects/${code}/contract-sections`, data)).data

export const createContractSubsection = async (sectionId: number, data: StructureInput) =>
  (await api.post(`/contract-sections/${sectionId}/subsections`, data)).data

export const updateContractSection = async (sectionId: number, data: StructureInput) =>
  (await api.put(`/contract-sections/${sectionId}`, data)).data

export const updateContractSubsection = async (subsectionId: number, data: StructureInput) =>
  (await api.put(`/contract-subsections/${subsectionId}`, data)).data

export const deleteContractSection = async (sectionId: number) => {
  await api.delete(`/contract-sections/${sectionId}`)
}

export const deleteContractSubsection = async (subsectionId: number) => {
  await api.delete(`/contract-subsections/${subsectionId}`)
}

// ------------------------------------------------------------
// Project rates

export const setRate = async (
  code: string,
  d: { kind: 'equipment' | 'material'; name: string; unit?: string; rate: number },
) => (await api.put(`/projects/${code}/rates`, d)).data

export const removeRate = async (id: number) => {
  await api.delete(`/rates/${id}`)
}

// ------------------------------------------------------------
// Other project costs

export interface CostInput {
  number?: number | null
  category: string
  description: string
  costDate: string
  quantity: number | null
  unit: string
  rate: number | null
  amount: number | null
  notes: string
  site: string
}

const costBody = (d: CostInput) => ({
  number: d.number ?? null,
  category: d.category,
  description: d.description,
  cost_date: d.costDate,
  quantity: d.quantity,
  unit: d.unit || null,
  rate: d.rate,
  amount: d.quantity === null ? d.amount : null,
  notes: d.notes || null,
  site: d.site || null,
})

export const createOtherCost = async (code: string, d: CostInput) =>
  (await api.post(`/projects/${code}/costs`, costBody(d))).data

export const updateOtherCost = async (id: number, d: CostInput) =>
  (await api.put(`/costs/${id}`, costBody(d))).data

export const deleteOtherCost = async (id: number) => {
  await api.delete(`/costs/${id}`)
}

// ------------------------------------------------------------
// Legacy subcontractor records and actual dated spending.
// Retained to protect existing spending history and calculations.

export interface SubInput {
  number: string
  name: string
  scope: string
  unit: 'm' | 'm2' | 'm3' | 'kg' | 'Ls' | 'pcs'
  rate: number
  agreedAmount: number
}

const subBody = (d: SubInput) => ({
  number: d.number,
  name: d.name,
  scope: d.scope,
  unit: d.unit,
  rate: d.rate,
  agreed_amount: d.agreedAmount,
})

export const createSub = async (code: string, d: SubInput) =>
  (await api.post(`/projects/${code}/subcontractors`, subBody(d))).data

export const updateSub = async (id: number, d: SubInput) =>
  (await api.put(`/subcontractors/${id}`, subBody(d))).data

export const deleteSub = async (id: number) => {
  await api.delete(`/subcontractors/${id}`)
}

export interface SubCostInput {
  costDate: string
  description: string
  quantity: number | null
  unit: string
  rate: number | null
  amount: number | null
  notes: string
}

const scBody = (d: SubCostInput) => ({
  cost_date: d.costDate,
  description: d.description,
  quantity: d.quantity,
  unit: d.unit || null,
  rate: d.rate,
  amount: d.quantity === null ? d.amount : null,
  notes: d.notes || null,
})

export const createSubCost = async (sid: number, d: SubCostInput) =>
  (await api.post(`/subcontractors/${sid}/costs`, scBody(d))).data

export const updateSubCost = async (id: number, d: SubCostInput) =>
  (await api.put(`/subcontractor-costs/${id}`, scBody(d))).data

export const deleteSubCost = async (id: number) => {
  await api.delete(`/subcontractor-costs/${id}`)
}

// ------------------------------------------------------------
// Project progress

export const getProgress = async (code: string) =>
  (await api.get(`/projects/${code}/progress`)).data as {
    contract_value: number
    timeline: {
      date: string
      work_value: number
      cumulative: number
      progress: number
      reports: number
    }[]
    reports: Record<string, number>
    financial: {
      total_costs: number
      budget: number
      remaining: number
      pct: number
    }
    physical: {
      reported_work_value: number
      pct: number
    }
    invoicing: {
      total: number
      pct: number
    }
  }

// ------------------------------------------------------------
// Invoices

export type InvoiceStatus = 'Draft' | 'Submitted' | 'Paid'

export interface InvoiceLine {
  id: number
  description: string
  unit: string
  quantity: string
  rate: string
  amount: string
}

export interface Invoice {
  id: number
  invoice_no: string
  invoice_date: string
  status: InvoiceStatus
  notes: string | null
  total: string
  lines: InvoiceLine[]
}

export interface InvoiceLineInput {
  description: string
  unit: string
  quantity: string
  rate: string
}

export interface InvoiceInput {
  invoice_no: string
  invoice_date: string
  status: InvoiceStatus
  notes: string
  lines: InvoiceLineInput[]
}

export const listInvoices = async (code: string) =>
  (await api.get(`/projects/${code}/invoices`)).data as Invoice[]

export const createInvoice = async (code: string, d: InvoiceInput) =>
  (await api.post(`/projects/${code}/invoices`, d)).data as Invoice

export const updateInvoice = async (id: number, d: InvoiceInput) =>
  (await api.put(`/invoices/${id}`, d)).data as Invoice

export const deleteInvoice = async (id: number) => {
  await api.delete(`/invoices/${id}`)
}

// ------------------------------------------------------------
// Project equipment and material registers

export interface EquipmentRegister {
  id: number
  project_id: number
  name: string
  plate_no: string
  unit: string
  quantity: number
  unit_price: number
  amount: number
}

export interface EquipmentRegisterInput {
  name: string
  plate_no: string
  unit: string
  quantity: number
  unit_price: number
}

export interface MaterialRegister {
  id: number
  project_id: number
  description: string
  unit: string
  opening_stock: number
  stock_in: number
  balance: number
  used: number
  closing_stock: number
  rate: string
  amount: string
}

export interface MaterialRegisterInput {
  description: string
  unit: string
  opening_stock: number
  rate: string
}

export const getEquipmentRegister = async (code: string) =>
  (await api.get(`/projects/${code}/equipment-register`)).data as EquipmentRegister[]

export const createEquipmentRegister = async (
  code: string,
  d: EquipmentRegisterInput,
) => (await api.post(`/projects/${code}/equipment-register`, d)).data as EquipmentRegister

export const updateEquipmentRegister = async (
  id: number,
  d: EquipmentRegisterInput,
) => (await api.put(`/equipment-register/${id}`, d)).data as EquipmentRegister

export const deleteEquipmentRegister = async (id: number) => {
  await api.delete(`/equipment-register/${id}`)
}

export const getMaterialRegister = async (code: string) =>
  (await api.get(`/projects/${code}/material-register`)).data as MaterialRegister[]

export const createMaterialRegister = async (
  code: string,
  d: MaterialRegisterInput,
) => (await api.post(`/projects/${code}/material-register`, d)).data as MaterialRegister

export const updateMaterialRegister = async (
  id: number,
  d: MaterialRegisterInput,
) => (await api.put(`/material-register/${id}`, d)).data as MaterialRegister

export const deleteMaterialRegister = async (id: number) => {
  await api.delete(`/material-register/${id}`)
}
