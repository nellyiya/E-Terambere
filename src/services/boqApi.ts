
import { api } from '../lib/api'
import type { Filters } from './reports'

export const boqKeys = [
  'boq',
  'boq-full',
  'boq-sections',
  'work-done',
  'finance',
  'finance-list',
  'management',
  'progress',
  'projects',
  'project',
  'project-reports',
]

export interface BoqSubsection {
  id: number
  number: string
  name: string
  description: string | null
  sortOrder: number
}

export interface BoqSection {
  id: number
  number: string
  name: string
  description: string | null
  sortOrder: number
  subsections: BoqSubsection[]
}

export interface BoqItem {
  id: number
  itemNo: string
  itemNoLocked: boolean
  description: string
  unit: string
  rate: number
  quantity: number | null
  sectionId: number | null
  subsectionId: number | null
  sectionName: string | null
  subsectionName: string | null
  quantityDone: number
  amountDone: number
  verifiedQuantity: number
  verifiedAmount: number
  reports: number
}

interface RawBoqItem {
  id: number
  item_no: string
  item_no_locked?: boolean
  description: string
  unit: string
  rate: number
  quantity: number | null
  section_id: number | null
  subsection_id: number | null
  section_name: string | null
  subsection_name: string | null
  quantity_done: number
  amount_done: number
  verified_quantity: number
  verified_amount: number
  reports: number
}

interface RawSubsection {
  id: number
  number?: string
  name: string
  description: string | null
  sort_order: number
}

interface RawSection {
  id: number
  number?: string
  name: string
  description: string | null
  sort_order: number
  subsections: RawSubsection[]
}

const mapBoqItem = (r: RawBoqItem): BoqItem => ({
  id: r.id,
  itemNo: String(r.item_no),
  itemNoLocked: r.item_no_locked ?? false,
  description: r.description,
  unit: r.unit,
  rate: r.rate,
  quantity: r.quantity,
  sectionId: r.section_id ?? null,
  subsectionId: r.subsection_id ?? null,
  sectionName: r.section_name ?? null,
  subsectionName: r.subsection_name ?? null,
  quantityDone: r.quantity_done ?? 0,
  amountDone: r.amount_done ?? 0,
  verifiedQuantity: r.verified_quantity ?? 0,
  verifiedAmount: r.verified_amount ?? 0,
  reports: r.reports ?? 0,
})

export const listBoqItems = async (code: string): Promise<BoqItem[]> =>
  ((await api.get(`/projects/${code}/boq-items`)).data as RawBoqItem[])
    .map(mapBoqItem)

export const listBoqSections = async (code: string): Promise<BoqSection[]> =>
  ((await api.get(`/projects/${code}/boq-sections`)).data as RawSection[])
    .map(section => ({
      id: section.id,
      number: section.number ?? "",
      name: section.name,
      description: section.description,
      sortOrder: section.sort_order,
      subsections: (section.subsections ?? []).map(sub => ({
        id: sub.id,
        number: sub.number ?? "",
        name: sub.name,
        description: sub.description,
        sortOrder: sub.sort_order,
      })),
    }))

export interface BoqInput {
  item_no: string
  item_no_locked?: boolean
  description: string
  unit: string
  rate: number
  quantity: number | null
  section_id: number | null
  subsection_id: number | null
}

export const createBoqItem = async (code: string, data: BoqInput) =>
  (await api.post(`/projects/${code}/boq-items`, data)).data

export const updateBoqItem = async (id: number, data: BoqInput) =>
  (await api.put(`/boq-items/${id}`, data)).data

export const deleteBoqItem = async (id: number) => {
  await api.delete(`/boq-items/${id}`)
}

export const createBoqSection = async (
  code: string,
  data: { number?: string; name: string; description: string | null },
) => (await api.post(`/projects/${code}/boq-sections`, data)).data

export const createBoqSubsection = async (
  sectionId: number,
  data: { number?: string; name: string; description: string | null },
) => (await api.post(`/boq-sections/${sectionId}/subsections`, data)).data

export const updateBoqSection = async (
  sectionId: number,
  data: { number?: string; name: string; description: string | null },
) => (await api.put(`/boq-sections/${sectionId}`, data)).data

export const updateBoqSubsection = async (
  subsectionId: number,
  data: { number?: string; name: string; description: string | null },
) => (await api.put(`/boq-subsections/${subsectionId}`, data)).data

// Complete BOQ creation

export interface CompleteBoqItemInput {
  item_no: string
  description: string
  unit: string
  quantity: number
  rate: number
}

export interface CompleteBoqSubsectionInput {
  name: string
  description: string | null
  items: CompleteBoqItemInput[]
}

export interface CompleteBoqSectionInput {
  name: string
  description: string | null
  subsections: CompleteBoqSubsectionInput[]
}

export interface CompleteBoqInput {
  sections: CompleteBoqSectionInput[]
}

export const createCompleteBoq = async (
  code: string,
  data: CompleteBoqInput,
) => {
  const response = await api.post(
    `/projects/${code}/boq/complete`,
    data,
  )
  return response.data
}

// Delete a BOQ section
export const deleteBoqSection = async (sectionId: number) => {
  await api.delete(`/boq-sections/${sectionId}`)
}

// Delete a BOQ subsection
export const deleteBoqSubsection = async (subsectionId: number) => {
  await api.delete(`/boq-subsections/${subsectionId}`)
}

export const verifyBoqProgress = async (
  itemId: number,
  data: {
    verified_quantity: number
    verification_date: string
    notes: string | null
  },
) => (await api.post(`/boq-items/${itemId}/verify`, data)).data

export interface WorkRow {
  projectId: string
  projectName: string
  itemNo: string
  description: string
  unit: string
  quantity: number
  rate: number
  amount: number
}

export const getWorkDone = async (
  f: Filters,
  page: number,
  size: number,
) => {
  const { data } = await api.get('/work-done', {
    params: {
      project: f.project || undefined,
      site: f.site || undefined,
      date_from: f.from || undefined,
      date_to: f.to || undefined,
      page,
      size,
    },
  })

  const rows = (
    data.items as {
      project_id: string
      project_name: string
      item_no: string
      description: string
      unit: string
      quantity: number
      rate: number
      amount: number
    }[]
  ).map(r => ({
    projectId: r.project_id,
    projectName: r.project_name,
    itemNo: String(r.item_no),
    description: r.description,
    unit: r.unit,
    quantity: r.quantity,
    rate: r.rate,
    amount: r.amount,
  }))

  return {
    rows,
    total: data.total as number,
    totalAmount: data.total_amount as number,
  }
}

export const fetchAllWorkDone = async (f: Filters) => {
  const out: WorkRow[] = []

  for (let page = 1; ; page++) {
    const result = await getWorkDone(f, page, 100)
    out.push(...result.rows)

    if (out.length >= result.total || !result.rows.length) {
      return out
    }
  }
}


