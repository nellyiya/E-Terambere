import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X, Trash2 } from 'lucide-react'
import ConfirmDialog from './ConfirmDialog'
import { errMsg } from '../lib/api'
import {
  createContractItem,
  deleteContractItem,
  getContractItems,
  mgmtKeys,
  updateContractItem,
  getContractSections,
  createContractSection,
  createContractSubsection,
  updateContractSection,
  updateContractSubsection,
  deleteContractSection,
  deleteContractSubsection,
  type ProjectContractItem,
  type ProjectContractItemInput,
  type ContractItemUnit,
  type ContractSection,
} from '../services/managementApi'

const cls = 'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm'

type Dlg =
  | { k: 'item'; item?: ProjectContractItem; sectionId?: number | null; subsectionId?: number | null }
  | { k: 'delete'; item: ProjectContractItem }
  | null

type StructureDlg =
  | { kind: 'section' }
  | { kind: 'subsection'; section: ContractSection }
  | { kind: 'edit-section'; section: ContractSection }
  | { kind: 'edit-subsection'; section: ContractSection; subsection: ContractSection['subsections'][number] }
  | null

type StructureDeleteDlg =
  | { kind: 'section'; section: ContractSection }
  | { kind: 'subsection'; section: ContractSection; subsection: ContractSection['subsections'][number] }
  | null

// Exact decimal multiplication using BigInt.
function decimalParts(value: string) {
  const s = value.trim()
  if (!/^\d+(\.\d+)?$/.test(s)) return null

  const [whole, fraction = ''] = s.split('.')
  return {
    digits: BigInt(whole + fraction),
    scale: fraction.length,
  }
}

function multiplyDecimals(a: string, b: string): string {
  const x = decimalParts(a)
  const y = decimalParts(b)
  if (!x || !y) return '0'

  const product = (x.digits * y.digits).toString()
  const scale = x.scale + y.scale
  const padded = product.padStart(scale + 1, '0')
  const whole = scale ? padded.slice(0, -scale) : padded
  const fraction = scale ? padded.slice(-scale).replace(/0+$/, '') : ''

  return fraction ? `${whole}.${fraction}` : whole
}

// Exact decimal addition using BigInt.
function addDecimals(values: string[]): string {
  const scale = Math.max(0, ...values.map(v => (v.split('.')[1] || '').length))

  const total = values.reduce((sum, v) => {
    const [whole, fraction = ''] = v.split('.')
    return sum + BigInt(whole + fraction.padEnd(scale, '0'))
  }, 0n)

  const digits = total.toString().padStart(scale + 1, '0')
  const result = scale
    ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}`
    : digits

  return result.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')
}

function displayDecimal(value: string | number): string {
  const s = String(value)
  if (!/^-?\d+(\.\d+)?$/.test(s)) return s

  const [whole, fraction = ''] = s.split('.')
  const trimmed = fraction.replace(/0+$/, '')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')

  return trimmed ? `${grouped}.${trimmed}` : grouped
}

/* ------------------------- ITEM FORM ------------------------- */

function ContractItemDialog({
  code,
  item,
  sections,
  defaultSectionId,
  defaultSubsectionId,
  onClose,
}: {
  code: string
  item?: ProjectContractItem
  sections: ContractSection[]
  defaultSectionId?: number | null
  defaultSubsectionId?: number | null
  onClose: () => void
}) {
  const qc = useQueryClient()
  const [touched, setTouched] = useState(false)
  const [ask, setAsk] = useState(false)

  const startSection = item ? item.section_id : defaultSectionId ?? null
  const startSubsection = item ? item.subsection_id : defaultSubsectionId ?? null

  const [v, setV] = useState({
    item_no: item?.item_no ?? '',
    section_id: startSection != null ? String(startSection) : '',
    subsection_id: startSubsection != null ? String(startSubsection) : '',
    description: item?.description ?? '',
    unit: (item?.unit ?? 'm3') as ContractItemUnit,
    quantity: item?.quantity ?? '',
    rate: item?.rate ?? '',
  })

  const selectedSection = sections.find(s => String(s.id) === v.section_id)
  const subsectionOptions = selectedSection?.subsections ?? []

  const validDecimal = (s: string) => {
    const n = decimalParts(s)
    return !!n && n.digits > 0n
  }

  const errors: Record<string, string> = {}

  // Item number is free text: the admin chooses any numbering (1, A.1, III-2 ...).
  if (!v.item_no.trim()) errors.item_no = 'Enter the item number.'
  if (v.description.trim().length < 2) errors.description = 'Enter an item description.'
  if (!validDecimal(v.quantity)) errors.quantity = 'Enter a valid quantity above 0.'
  if (!validDecimal(v.rate)) errors.rate = 'Enter a valid rate above 0.'

  const amount = validDecimal(v.quantity) && validDecimal(v.rate)
    ? multiplyDecimals(v.quantity, v.rate)
    : '0'

  const input = (): ProjectContractItemInput => ({
    item_no: v.item_no.trim(),
    section_id: v.section_id ? Number(v.section_id) : null,
    subsection_id: v.section_id && v.subsection_id ? Number(v.subsection_id) : null,
    description: v.description.trim(),
    unit: v.unit,
    quantity: v.quantity.trim(),
    rate: v.rate.trim(),
  })

  const m = useMutation({
    mutationFn: () => item
      ? updateContractItem(item.id, input())
      : createContractItem(code, input()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contract-items', code] })
      qc.invalidateQueries({ queryKey: ['contract-sections', code] })
      mgmtKeys.forEach(k => qc.invalidateQueries({ queryKey: [k] }))
      onClose()
    },
  })

  const set = (key: keyof typeof v) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setV(old => ({ ...old, [key]: e.target.value }))

  const border = (key: string) =>
    touched && errors[key] ? 'border-red-400' : 'border-slate-200'

  const ErrorText = ({ field }: { field: string }) =>
    touched && errors[field]
      ? <p className="mt-1 text-xs text-red-600">{errors[field]}</p>
      : null

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={item ? 'Edit contract item' : 'Add contract item'}
    >
      <form
        noValidate
        onSubmit={e => {
          e.preventDefault()
          setTouched(true)
          if (!Object.keys(errors).length) {
            m.reset()
            setAsk(true)
          }
        }}
        className="w-full max-w-xl space-y-4 rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">
            {item ? 'Edit contracted work item' : 'Add contracted work item'}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            Section
            <select
              value={v.section_id}
              onChange={e =>
                setV(old => ({ ...old, section_id: e.target.value, subsection_id: '' }))
              }
              className={cls}
            >
              <option value="">No section</option>
              {sections.map(s => (
                <option key={s.id} value={s.id}>
                  {s.number ? `${s.number}. ` : ''}{s.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm">
            Subsection
            <select
              value={v.subsection_id}
              onChange={set('subsection_id')}
              disabled={!v.section_id || !subsectionOptions.length}
              className={`${cls} disabled:bg-slate-50 disabled:text-slate-400`}
            >
              <option value="">No subsection</option>
              {subsectionOptions.map(s => (
                <option key={s.id} value={s.id}>
                  {s.number ? `${s.number}. ` : ''}{s.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            Item No.
            <input
              autoFocus
              value={v.item_no}
              onChange={set('item_no')}
              className={`${cls} ${border('item_no')}`}
              placeholder="Any numbering, e.g. 1.1, A-2, 301"
            />
            <ErrorText field="item_no" />
          </label>

          <label className="block text-sm">
            Unit
            <select value={v.unit} onChange={set('unit')} className={cls}>
              {(['m', 'm2', 'm3', 'kg', 'Ls', 'pcs'] as ContractItemUnit[]).map(u =>
                <option key={u} value={u}>{u}</option>
              )}
            </select>
          </label>
        </div>

        <label className="block text-sm">
          Item Description
          <input
            value={v.description}
            onChange={set('description')}
            className={`${cls} ${border('description')}`}
            placeholder="Describe the contracted work"
          />
          <ErrorText field="description" />
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            Quantity
            <input
              type="text"
              inputMode="decimal"
              value={v.quantity}
              onChange={set('quantity')}
              className={`${cls} ${border('quantity')}`}
              placeholder="Enter quantity"
            />
            <ErrorText field="quantity" />
          </label>

          <label className="block text-sm">
            Rate (RWF)
            <input
              type="text"
              inputMode="decimal"
              value={v.rate}
              onChange={set('rate')}
              className={`${cls} ${border('rate')}`}
              placeholder="Enter rate"
            />
            <ErrorText field="rate" />
          </label>
        </div>

        <div className="rounded-lg bg-slate-50 p-4">
          <p className="text-xs text-slate-500">Calculated Amount (RWF)</p>
          <p className="mt-1 text-xl font-semibold tnum">
            {displayDecimal(amount)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Quantity × Rate. The full decimal result is retained without rounding.
          </p>
        </div>

        {m.error && !ask && (
          <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {errMsg(m.error)}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border px-4 py-2 text-sm"
          >
            Cancel
          </button>
          <button
            disabled={m.isPending}
            className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            {item ? 'Save changes' : 'Add item'}
          </button>
        </div>

        {ask && (
          <ConfirmDialog
            title={item ? 'Save changes to this item?' : 'Add this contracted work item?'}
            confirmLabel={item ? 'Yes, save changes' : 'Yes, add item'}
            busy={m.isPending}
            error={m.error ? errMsg(m.error) : undefined}
            onConfirm={() => m.mutate()}
            onCancel={() => {
              m.reset()
              setAsk(false)
            }}
          >
            {v.item_no} · {v.description} · {displayDecimal(amount)} RWF.
          </ConfirmDialog>
        )}
      </form>
    </div>
  )
}

/* ------------------------- SECTION / SUBSECTION FORM ------------------------- */

function StructureDialog({
  id,
  dialog,
  onClose,
}: {
  id: string
  dialog: Exclude<StructureDlg, null>
  onClose: () => void
}) {
  const qc = useQueryClient()

  const existing =
    dialog.kind === 'edit-section'
      ? dialog.section
      : dialog.kind === 'edit-subsection'
        ? dialog.subsection
        : null

  const [number, setNumber] = useState(existing?.number ?? '')
  const [name, setName] = useState(existing?.name ?? '')
  const [description, setDescription] = useState(existing?.description ?? '')

  const isSection = dialog.kind === 'section' || dialog.kind === 'edit-section'
  const isEditing = dialog.kind === 'edit-section' || dialog.kind === 'edit-subsection'

  const mutation = useMutation({
    mutationFn: () => {
      const data = {
        number: number.trim(),
        name: name.trim(),
        description: description.trim() || null,
      }

      if (dialog.kind === 'section') return createContractSection(id, data)
      if (dialog.kind === 'subsection') return createContractSubsection(dialog.section.id, data)
      if (dialog.kind === 'edit-section') return updateContractSection(dialog.section.id, data)
      return updateContractSubsection(dialog.subsection.id, data)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contract-sections', id] })
      qc.invalidateQueries({ queryKey: ['contract-items', id] })
      mgmtKeys.forEach(k => qc.invalidateQueries({ queryKey: [k] }))
      onClose()
    },
  })

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={e => {
          e.preventDefault()
          if (name.trim().length >= 2) mutation.mutate()
        }}
        className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">
            {isEditing
              ? (isSection ? 'Edit section' : 'Edit subsection')
              : (isSection ? 'Add section' : 'Add subsection')}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {!isSection && (
          <p className="text-sm text-slate-500">
            Section: {dialog.section.name}
          </p>
        )}

        <label className="block text-sm">
          {isSection ? 'Section Number' : 'Subsection Number'} (optional)
          <input
            value={number}
            onChange={e => setNumber(e.target.value)}
            placeholder="Any numbering, e.g. I, A, 1.1"
            className={cls}
          />
        </label>

        <label className="block text-sm">
          {isSection ? 'Section Name' : 'Subsection Name'}
          <input
            required
            minLength={2}
            autoFocus
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder={isSection ? 'e.g. Earthworks' : 'e.g. Excavation'}
            className={cls}
          />
        </label>

        <label className="block text-sm">
          Description (optional)
          <textarea
            value={description}
            onChange={e => setDescription(e.target.value)}
            rows={2}
            className={cls}
          />
        </label>

        {mutation.error && (
          <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {errMsg(mutation.error)}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border px-4 py-2 text-sm"
          >
            Cancel
          </button>
          <button
            disabled={mutation.isPending}
            className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            {mutation.isPending ? 'Saving...' : isEditing ? 'Save changes' : 'Add'}
          </button>
        </div>
      </form>
    </div>
  )
}

/* ------------------------- PAGE ------------------------- */

export default function ProjectSubcontractors({ id }: { id: string }) {
  const qc = useQueryClient()
  const [dlg, setDlg] = useState<Dlg>(null)
  const [structureDlg, setStructureDlg] = useState<StructureDlg>(null)
  const [deleteStructureDlg, setDeleteStructureDlg] = useState<StructureDeleteDlg>(null)

  const q = useQuery({
    queryKey: ['contract-items', id],
    queryFn: () => getContractItems(id),
  })

  const sectionsQuery = useQuery({
    queryKey: ['contract-sections', id],
    queryFn: () => getContractSections(id),
  })

  const after = () => {
    qc.invalidateQueries({ queryKey: ['contract-items', id] })
    qc.invalidateQueries({ queryKey: ['contract-sections', id] })
    mgmtKeys.forEach(k => qc.invalidateQueries({ queryKey: [k] }))
    setDlg(null)
  }

  const del = useMutation({
    mutationFn: (itemId: number) => deleteContractItem(itemId),
    onSuccess: after,
  })

  const deleteStructureMutation = useMutation({
    mutationFn: (target: Exclude<StructureDeleteDlg, null>) =>
      target.kind === 'section'
        ? deleteContractSection(target.section.id)
        : deleteContractSubsection(target.subsection.id),
    onSuccess: () => {
      after()
      setDeleteStructureDlg(null)
    },
  })

  const items = q.data ?? []
  const sections = sectionsQuery.data ?? []
  const total = addDecimals(items.map(item => item.amount))

  const sortItems = (list: ProjectContractItem[]) =>
    [...list].sort((a, b) =>
      a.item_no.localeCompare(b.item_no, undefined, { numeric: true }),
    )

  const structureDeleteItemCount = !deleteStructureDlg
    ? 0
    : deleteStructureDlg.kind === 'section'
      ? items.filter(i => i.section_id === deleteStructureDlg.section.id).length
      : items.filter(i => i.subsection_id === deleteStructureDlg.subsection.id).length

  const renderItemRow = (item: ProjectContractItem) => (
    <tr key={item.id} className="border-t border-slate-100">
      <td className="px-4 py-3 font-medium">{item.item_no}</td>
      <td className="px-4 py-3">{item.description}</td>
      <td className="px-4 py-3">{item.unit}</td>
      <td className="px-4 py-3 text-right tnum">{displayDecimal(item.quantity)}</td>
      <td className="px-4 py-3 text-right tnum">{displayDecimal(item.rate)}</td>
      <td className="px-4 py-3 text-right font-medium tnum">{displayDecimal(item.amount)}</td>
      <td className="whitespace-nowrap px-4 py-3 text-right">
        <button
          onClick={() => setDlg({ k: 'item', item })}
          className="mr-3 text-brand"
        >
          Edit
        </button>
        <button
          onClick={() => {
            del.reset()
            setDlg({ k: 'delete', item })
          }}
          className="text-red-700"
        >
          Delete
        </button>
      </td>
    </tr>
  )

  const buildRows = () => {
    const rows: React.ReactNode[] = []

    for (const section of sections) {
      rows.push(
        <tr key={`section-${section.id}`} className="border-t-2 border-slate-300 bg-slate-200">
          <td colSpan={7} className="px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="font-bold text-slate-800">
                  {section.number ? `${section.number}. ` : ''}{section.name}
                </span>
                {section.description && (
                  <p className="mt-1 text-xs font-normal text-slate-600">{section.description}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDlg({ k: 'item', sectionId: section.id, subsectionId: null })}
                  className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs hover:bg-slate-50"
                >
                  <Plus size={13} /> Add item
                </button>
                <button
                  type="button"
                  onClick={() => setStructureDlg({ kind: 'edit-section', section })}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs hover:bg-slate-50"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => setStructureDlg({ kind: 'subsection', section })}
                  className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs hover:bg-slate-50"
                >
                  <Plus size={13} /> Add subsection
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deleteStructureMutation.reset()
                    setDeleteStructureDlg({ kind: 'section', section })
                  }}
                  className="flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs text-red-600 hover:bg-red-50"
                >
                  <Trash2 size={13} /> Delete
                </button>
              </div>
            </div>
          </td>
        </tr>,
      )

      for (const subsection of section.subsections) {
        const subsectionItems = sortItems(
          items.filter(i => i.section_id === section.id && i.subsection_id === subsection.id),
        )

        rows.push(
          <tr key={`subsection-${subsection.id}`} className="border-t border-slate-200 bg-slate-100">
            <td colSpan={7} className="px-4 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="font-semibold text-slate-700">
                  {subsection.number ? `${subsection.number}. ` : ''}{subsection.name}
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setDlg({ k: 'item', sectionId: section.id, subsectionId: subsection.id })
                    }
                    className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs hover:bg-slate-50"
                  >
                    <Plus size={12} /> Add item
                  </button>
                  <button
                    type="button"
                    onClick={() => setStructureDlg({ kind: 'edit-subsection', section, subsection })}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs hover:bg-slate-50"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      deleteStructureMutation.reset()
                      setDeleteStructureDlg({ kind: 'subsection', section, subsection })
                    }}
                    className="flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1 text-xs text-red-600 hover:bg-red-50"
                  >
                    <Trash2 size={12} /> Delete
                  </button>
                </div>
              </div>
            </td>
          </tr>,
          ...subsectionItems.map(renderItemRow),
        )
      }

      const subsectionIds = new Set(section.subsections.map(s => s.id))
      const directItems = sortItems(
        items.filter(
          i =>
            i.section_id === section.id &&
            (i.subsection_id == null || !subsectionIds.has(i.subsection_id)),
        ),
      )
      rows.push(...directItems.map(renderItemRow))
    }

    const knownSectionIds = new Set(sections.map(s => s.id))
    const unassigned = sortItems(
      items.filter(i => i.section_id == null || !knownSectionIds.has(i.section_id)),
    )

    if (unassigned.length > 0) {
      if (sections.length > 0) {
        rows.push(
          <tr key="unassigned-heading" className="border-t-2 border-slate-300 bg-amber-50">
            <td colSpan={7} className="px-4 py-3 font-bold text-slate-800">
              Unassigned Items
            </td>
          </tr>,
        )
      }
      rows.push(...unassigned.map(renderItemRow))
    }

    return rows
  }

  const loading = q.isLoading || sectionsQuery.isLoading
  const hasContent = items.length > 0 || sections.length > 0

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-800">
            Contracted Work Items
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Project-level contracted quantities and rates, organised into sections and subsections.
            These amounts are not actual spending.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setStructureDlg({ kind: 'section' })}
            className="flex items-center gap-2 rounded-full border px-5 py-2.5 text-sm hover:bg-slate-50"
          >
            <Plus size={16} /> Add Section
          </button>
          <button
            onClick={() => setDlg({ k: 'item' })}
            className="flex shrink-0 items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-white"
          >
            <Plus size={16} /> Add Item
          </button>
        </div>
      </div>

      {q.error || sectionsQuery.error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          {errMsg(q.error ?? sectionsQuery.error)}
          <button
            onClick={() => {
              q.refetch()
              sectionsQuery.refetch()
            }}
            className="ml-2 underline"
          >
            Try again
          </button>
        </div>
      ) : loading ? (
        <p className="text-sm text-slate-500">Loading contracted work items…</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                {[
                  'Item No.',
                  'Item Description',
                  'Unit',
                  'Quantity',
                  'Rate (RWF)',
                  'Amount (RWF)',
                  'Actions',
                ].map(h => (
                  <th
                    key={h}
                    className={`px-4 py-3 font-medium ${
                      ['Quantity', 'Rate (RWF)', 'Amount (RWF)'].includes(h)
                        ? 'text-right'
                        : ''
                    }`}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {buildRows()}

              {!hasContent && (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                    No contracted work items yet. Add a section or click Add Item to add the first one.
                  </td>
                </tr>
              )}
            </tbody>

            {items.length > 0 && (
              <tfoot>
                <tr className="border-t border-slate-200 bg-slate-50">
                  <td colSpan={5} className="px-4 py-3 text-right font-semibold">
                    Total Contract Amount
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tnum">
                    {displayDecimal(total)} RWF
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {dlg?.k === 'item' && (
        <ContractItemDialog
          code={id}
          item={dlg.item}
          sections={sections}
          defaultSectionId={dlg.sectionId}
          defaultSubsectionId={dlg.subsectionId}
          onClose={() => setDlg(null)}
        />
      )}

      {dlg?.k === 'delete' && (
        <ConfirmDialog
          danger
          title={`Delete item ${dlg.item.item_no}?`}
          confirmLabel="Yes, delete item"
          busy={del.isPending}
          error={del.error ? errMsg(del.error) : undefined}
          onConfirm={() => del.mutate(dlg.item.id)}
          onCancel={() => setDlg(null)}
        >
          {dlg.item.description} · {displayDecimal(dlg.item.amount)} RWF.
          This deletes the contracted work item only; it does not change spending records.
        </ConfirmDialog>
      )}

      {structureDlg && (
        <StructureDialog
          key={
            structureDlg.kind === 'section'
              ? 'new-section'
              : structureDlg.kind === 'subsection'
                ? `new-subsection-${structureDlg.section.id}`
                : structureDlg.kind === 'edit-section'
                  ? `edit-section-${structureDlg.section.id}`
                  : `edit-subsection-${structureDlg.subsection.id}`
          }
          id={id}
          dialog={structureDlg}
          onClose={() => setStructureDlg(null)}
        />
      )}

      {deleteStructureDlg && structureDeleteItemCount > 0 && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4"
          role="alertdialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold">Cannot delete {deleteStructureDlg.kind}</h2>
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              {structureDeleteItemCount} item(s) are assigned to{' '}
              <strong>
                {deleteStructureDlg.kind === 'section'
                  ? deleteStructureDlg.section.name
                  : deleteStructureDlg.subsection.name}
              </strong>
              . Reassign or delete those items first.
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setDeleteStructureDlg(null)}
                className="rounded-lg border px-4 py-2 text-sm"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteStructureDlg && structureDeleteItemCount === 0 && (
        <ConfirmDialog
          danger
          title={`Delete ${deleteStructureDlg.kind}?`}
          confirmLabel="Yes, delete"
          busy={deleteStructureMutation.isPending}
          error={deleteStructureMutation.error ? errMsg(deleteStructureMutation.error) : undefined}
          onConfirm={() => deleteStructureMutation.mutate(deleteStructureDlg)}
          onCancel={() => setDeleteStructureDlg(null)}
        >
          {deleteStructureDlg.kind === 'section'
            ? deleteStructureDlg.section.name
            : deleteStructureDlg.subsection.name}
          . No items are assigned to it. This action cannot be undone.
        </ConfirmDialog>
      )}
    </div>
  )
}
