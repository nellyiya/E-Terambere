import { api } from '../lib/api'

export type InvoiceStatus = 'Draft' | 'Submitted' | 'Paid'

export interface InvoiceRow {
  boq_item_id: number | null
  item_no: string | null
  description: string
  unit: string
  boq_quantity: string | null
  rate: string
  quantity: string
  amount: string
  previous_quantity: string
  previous_amount: string
  cumulative_quantity: string
  cumulative_amount: string
}

export interface Invoice {
  id: number
  invoice_no: string
  invoice_date: string
  status: InvoiceStatus
  notes: string | null
  latest: boolean
  total: string
  previous_total: string
  lines: InvoiceRow[]
}

export interface BillingItem {
  boq_item_id: number
  item_no: string
  description: string
  unit: string
  group: string
  boq_quantity: string | null
  rate: string
  previous_quantity: string
  previous_amount: string
  verified_quantity: string
}

export interface InvoiceInput {
  invoice_no: string
  invoice_date: string
  status: InvoiceStatus
  notes: string
  lines: { boq_item_id: number | null; description: string; unit: string; quantity: string; rate: string }[]
}

export const listInvoices = async (code: string): Promise<Invoice[]> =>
  (await api.get(`/projects/${code}/invoices`)).data

export const listBillingItems = async (code: string, invoiceId?: number): Promise<BillingItem[]> =>
  (await api.get(`/projects/${code}/invoice-items`, { params: { invoice_id: invoiceId } })).data

export const createInvoice = async (code: string, body: InvoiceInput) =>
  (await api.post(`/projects/${code}/invoices`, body)).data

export const updateInvoice = async (id: number, body: InvoiceInput) =>
  (await api.put(`/invoices/${id}`, body)).data

export const markInvoicePaid = async (id: number) =>
  (await api.post(`/invoices/${id}/paid`)).data

export const deleteInvoice = async (id: number) => {
  await api.delete(`/invoices/${id}`)
}
