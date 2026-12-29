
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X, ShieldCheck, Trash2 } from 'lucide-react'
import { errMsg } from '../lib/api'
import {
  boqKeys,
  createBoqItem,
  createBoqSection,
  createBoqSubsection,
  updateBoqSection,
  updateBoqSubsection,
  deleteBoqItem,
  deleteBoqSection,
  deleteBoqSubsection,
  listBoqItems,
  listBoqSections,
  updateBoqItem,
  verifyBoqProgress,
  type BoqItem,
  type BoqSection,
  type BoqInput,
} from '../services/boqApi'

const cls = 'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm'

const fmt = (n: number) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n)
const fmtMoney = (n: number) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 5 }).format(n)

const hasTenderPrefix = (value: string, pattern: RegExp) => pattern.test(value.trim())

type StructureDialog =
  | { kind: 'section' }
  | { kind: 'subsection'; section: BoqSection }
  | { kind: 'edit-section'; section: BoqSection }
  | { kind: 'edit-subsection'; section: BoqSection; subsection: BoqSection['subsections'][number] }
  | null

type StructureDeleteDialog =
  | { kind: 'section'; section: BoqSection }
  | { kind: 'subsection'; section: BoqSection; subsection: BoqSection['subsections'][number] }
  | null
type ItemDialog =
  | { kind: 'add' }
  | { kind: 'edit'; item: BoqItem }
  | { kind: 'delete'; item: BoqItem }
  | { kind: 'verify'; item: BoqItem }
  | null


function refreshBoq(qc: ReturnType<typeof useQueryClient>, id: string) {
  boqKeys.forEach(key => {
    qc.invalidateQueries({ queryKey: [key] })
  })

  qc.invalidateQueries({ queryKey: ['boq-full', id] })
  qc.invalidateQueries({ queryKey: ['boq-sections', id] })
  qc.invalidateQueries({ queryKey: ['progress', id] })
}

/* ------------------------- BOQ ITEM FORM ------------------------- */

function BoqDialog({
  id,
  item,
  onClose,
  onAddSection,
  onAddSubsection,
}: {
  id: string
  item?: BoqItem
  onClose: () => void
  onAddSection: () => void
  onAddSubsection: (section: BoqSection) => void
}) {
  const qc = useQueryClient()

  const [v, setV] = useState({
    itemNo: item ? String(item.itemNo) : '',
    sectionId: item?.sectionId != null ? String(item.sectionId) : '',
    subsectionId: item?.subsectionId != null ? String(item.subsectionId) : '',
    description: item?.description ?? '',
    unit: item?.unit ?? '',
    rate: item ? String(item.rate) : '',
    quantity: item?.quantity != null ? String(item.quantity) : '',
  })

  const [touched, setTouched] = useState(false)
  const sectionsQuery = useQuery({
    queryKey: ['boq-sections', id],
    queryFn: () => listBoqSections(id),
  })
  const sections = sectionsQuery.data ?? []
  const selectedSection = sections.find(section => String(section.id) === v.sectionId)
  const subsections = selectedSection?.subsections ?? []

  const rate = Number(v.rate)
  const quantity = v.quantity.trim() === '' ? null : Number(v.quantity)

  const err: Record<string, string> = {}

  if (!/^\d+(?:\.\d+)?$/.test(v.itemNo.trim())) {
    err.itemNo = 'Enter the existing tender item number, for example 301.'
  }
  if (v.sectionId && !sections.some(section => String(section.id) === v.sectionId)) {
    err.sectionId = 'Select a valid section.'
  }

  if (v.description.trim().length < 2) {
    err.description = 'Enter a description of at least 2 characters.'
  }

  const allowedUnits = ['m', 'm2', 'm3', 'kg', 'Ls', 'pcs']

  if (!allowedUnits.includes(v.unit) && (!item || v.unit !== item.unit)) {
    err.unit = 'Select a valid unit.'
  }

  if (!Number.isFinite(rate) || rate <= 0) {
    err.rate = 'Enter a valid rate above 0.'
  }

  if (quantity === null || !Number.isFinite(quantity) || quantity < 0) {
    err.quantity = 'Enter a valid quantity.'
  }

  const amount =
    quantity !== null &&
    Number.isFinite(quantity) &&
    Number.isFinite(rate) &&
    rate > 0
      ? quantity * rate
      : null


  const mutation = useMutation({
    mutationFn: () => {
      const data: BoqInput = {
        item_no: v.itemNo.trim(),
        section_id: v.sectionId ? Number(v.sectionId) : null,
        subsection_id: v.subsectionId ? Number(v.subsectionId) : null,
        description: v.description.trim(),
        unit: v.unit.trim(),
        rate,
        quantity,
      }

      return item
        ? updateBoqItem(item.id, data)
        : createBoqItem(id, data)
    },
    onSuccess: () => {
      refreshBoq(qc, id)
      onClose()
    },
  })

  const border = (key: string) =>
    touched && err[key] ? 'border-red-400' : 'border-slate-200'

  const ErrorText = ({ field }: { field: string }) =>
    touched && err[field] ? (
      <p className="mt-1 text-xs text-red-600">{err[field]}</p>
    ) : null

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={item ? 'Edit BOQ item' : 'Add BOQ item'}
    >
      <form
        noValidate
        onSubmit={e => {
          e.preventDefault()
          setTouched(true)
          if (!Object.keys(err).length) mutation.mutate()
        }}
        className="w-full max-w-xl space-y-4 rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">
            {item ? `Edit item ${item.itemNo}` : 'Add BOQ item'}
          </h2>

          <button type="button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            Item No
            <input
              type="text"
              inputMode="decimal"
              placeholder="e.g. 1.0"
              value={v.itemNo}
              disabled={!!item?.itemNoLocked}
              onChange={e => setV({ ...v, itemNo: e.target.value })}
              className={`${cls} ${border('itemNo')}`}
            />
            <ErrorText field="itemNo" />
            {item?.itemNoLocked && (
              <p className="mt-1 text-xs text-slate-500">Locked because this item is already used in a report or verification.</p>
            )}
          </label>

          <label className="block text-sm">
            Item Description
            <textarea
              value={v.description}
              onChange={e => setV({ ...v, description: e.target.value })}
              autoFocus
              rows={3}
              className={`${cls} ${border('description')} resize-y`}
            />
            <ErrorText field="description" />
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            Section (optional)
            <select
              value={v.sectionId}
              onChange={e => setV({ ...v, sectionId: e.target.value, subsectionId: '' })}
              className={`${cls} ${border('sectionId')}`}
            >
              <option value="">Unassigned (no section)</option>
              {sections.map(section => (
                <option key={section.id} value={section.id}>{section.name}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={onAddSection}
              className="mt-2 flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs hover:bg-slate-50"
            >
              <Plus size={13} />
              Add section
            </button>
            <ErrorText field="sectionId" />
          </label>

          <label className="block text-sm">
            Subsection
            <select
              value={v.subsectionId}
              onChange={e => setV({ ...v, subsectionId: e.target.value })}
              disabled={!v.sectionId}
              className={`${cls} ${border('subsectionId')}`}
            >
              <option value="">No subsection (optional)</option>
              {subsections.map(sub => (
                <option key={sub.id} value={sub.id}>{sub.name}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={!selectedSection}
              onClick={() => selectedSection && onAddSubsection(selectedSection)}
              className="mt-2 flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus size={13} />
              Add subsection
            </button>
            {!subsections.length && v.sectionId && (
              <p className="mt-1 text-xs text-slate-500">You can add a subsection later. This field is optional.</p>
            )}
          </label>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block text-sm">
            Unit
            <select
              value={v.unit}
              onChange={e => setV({ ...v, unit: e.target.value })}
              className={`${cls} ${border('unit')}`}
            >
              <option value="">Select unit</option>
              {v.unit && !['m', 'm2', 'm3', 'kg', 'Ls', 'pcs'].includes(v.unit) && (
                <option value={v.unit}>Existing: {v.unit}</option>
              )}
              <option value="m">m</option>
              <option value="m2">m2</option>
              <option value="m3">m3</option>
              <option value="kg">kg</option>
              <option value="Ls">Ls</option>
              <option value="pcs">pcs</option>
            </select>
            <ErrorText field="unit" />
          </label>

          <label className="block text-sm">
            Contract Qty
            <input
              type="number"
              min="0"
              step="any"
              required
              value={v.quantity}
              onChange={e => setV({ ...v, quantity: e.target.value })}
              className={`${cls} ${border('quantity')}`}
            />
            <ErrorText field="quantity" />
          </label>

          <label className="block text-sm">
            Rate (RWF)
            <input
              type="number"
              min="0.01"
              step="0.00001"
              required
              value={v.rate}
              onChange={e => setV({ ...v, rate: e.target.value })}
              className={`${cls} ${border('rate')}`}
            />
            <ErrorText field="rate" />
          </label>

          <label className="block text-sm">
            Amount (RWF)
            <input
              value={amount === null ? '' : fmt(amount)}
              readOnly
              placeholder="Calculated automatically"
              className={`${cls} bg-slate-50 font-medium text-slate-700`}
            />
            <span className="mt-1 block text-xs text-slate-500">
              Qty x Rate
            </span>
          </label>
        </div>

        {item && item.reports > 0 && (
          <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-700">
            This item is already used in {item.reports} report lines.
            Changing its rate changes the value of work already recorded.
          </p>
        )}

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
            {mutation.isPending
              ? 'Saving...'
              : item
                ? 'Save changes'
                : 'Add item'}
          </button>
        </div>
      </form>
    </div>
  )
}

/* ------------------------- SECTION FORM ------------------------- */

function StructureDialog({
  id,
  dialog,
  onClose,
}: {
  id: string
  dialog: Exclude<StructureDialog, null>
  onClose: () => void
}) {
  const qc = useQueryClient()

  const [number, setNumber] = useState(
    dialog.kind === 'edit-section'
      ? dialog.section.number
      : dialog.kind === 'edit-subsection'
        ? dialog.subsection.number
        : '',
  )

  const [name, setName] = useState(
    dialog.kind === 'edit-section'
      ? dialog.section.name
      : dialog.kind === 'edit-subsection'
        ? dialog.subsection.name
        : '',
  )

  const [description, setDescription] = useState(
    dialog.kind === 'edit-section'
      ? dialog.section.description ?? ''
      : dialog.kind === 'edit-subsection'
        ? dialog.subsection.description ?? ''
        : '',
  )

  const mutation = useMutation({
    mutationFn: () => {
      const data = {
        number: number.trim(),
        name: name.trim(),
        description: description.trim() || null,
      }

      if (dialog.kind === 'section') {
        return createBoqSection(id, data)
      }
      if (dialog.kind === 'subsection') {
        return createBoqSubsection(dialog.section.id, data)
      }
      if (dialog.kind === 'edit-section') {
        return updateBoqSection(dialog.section.id, data)
      }
      return updateBoqSubsection(dialog.subsection.id, data)
    },

    onSuccess: () => {
      refreshBoq(qc, id)
      onClose()
    },
  })

  const isSection =
    dialog.kind === 'section' || dialog.kind === 'edit-section'

  const isEditing =
    dialog.kind === 'edit-section' || dialog.kind === 'edit-subsection'

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={e => {
          e.preventDefault()
          if (number.trim() && name.trim().length >= 2) mutation.mutate()
        }}
        className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">
            {isEditing
              ? (isSection ? 'Edit BOQ section' : 'Edit subsection')
              : (isSection ? 'Add BOQ section' : 'Add subsection')}
          </h2>

          <button type="button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {!isSection && (
          <p className="text-sm text-slate-500">
            Section (optional): {dialog.section.name}
          </p>
        )}

        <label className="block text-sm">
          {isSection ? 'Section Number' : 'Subsection Number'}
          <input
            required
            value={number}
            onChange={e => setNumber(e.target.value)}
            placeholder={isSection ? 'e.g. I' : 'e.g. 1'}
            className={cls}
          />
        </label>

        <label className="block text-sm">
          {isSection ? 'Section Name' : 'Subsection Name'}
          <input
            required
            minLength={2}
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
            disabled={mutation.isPending || !number.trim() || name.trim().length < 2}
            className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            {mutation.isPending
              ? 'Saving...'
              : isEditing
                ? 'Save changes'
                : 'Save'}
          </button>
        </div>
      </form>
    </div>
  )
}


/* ------------------------- VERIFICATION FORM ------------------------- */

function VerifyDialog({
  id,
  item,
  onClose,
}: {
  id: string
  item: BoqItem
  onClose: () => void
}) {
  const qc = useQueryClient()

  const [quantity, setQuantity] = useState('')

  const [verificationDate, setVerificationDate] = useState(
    new Date().toLocaleDateString('en-CA'),
  )

  const [notes, setNotes] = useState('')

  const amount = Number(quantity)
  const totalVerified = item.verifiedQuantity + amount

  const invalid =
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !verificationDate ||
    (item.quantity != null && totalVerified > item.quantity)

  const mutation = useMutation({
    mutationFn: () =>
      verifyBoqProgress(item.id, {
        verified_quantity: amount,
        verification_date: verificationDate,
        notes: notes.trim() || null,
      }),

    onSuccess: () => {
      refreshBoq(qc, id)
      onClose()
    },
  })

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Verify physical progress"
    >
      <form
        onSubmit={e => {
          e.preventDefault()
          if (!invalid) mutation.mutate()
        }}
        className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Verify physical progress</h2>

          <button type="button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="rounded-xl bg-slate-50 p-4">
          <p className="font-medium">{item.description}</p>

          <p className="mt-1 text-xs text-slate-500">
            Item {item.itemNo} Ã‚Â· {item.unit}
          </p>

          <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-slate-500">Reported quantity</p>
              <p className="font-semibold">{fmt(item.quantityDone)}</p>
            </div>

            <div>
              <p className="text-slate-500">Already verified</p>
              <p className="font-semibold">{fmt(item.verifiedQuantity)}</p>
            </div>
          </div>
        </div>

        <label className="block text-sm">
          Newly verified quantity ({item.unit})
          <input
            type="number"
            min="0.01"
            step="any"
            required
            value={quantity}
            onChange={e => setQuantity(e.target.value)}
            className={cls}
            placeholder="Enter quantity physically checked"
          />
        </label>

        {item.quantity != null && (
          <p className="text-xs text-slate-500">
            Contract quantity: {fmt(item.quantity)} {item.unit}.
            Remaining quantity available for verification:{' '}
            {fmt(Math.max(0, item.quantity - item.verifiedQuantity))}{' '}
            {item.unit}.
          </p>
        )}

        {item.quantity != null &&
          totalVerified > item.quantity &&
          amount > 0 && (
            <p className="text-xs text-red-600">
              The total verified quantity cannot exceed the contract quantity.
            </p>
          )}

        <label className="block text-sm">
          Verification date
          <input
            type="date"
            required
            max={new Date().toLocaleDateString('en-CA')}
            value={verificationDate}
            onChange={e => setVerificationDate(e.target.value)}
            className={cls}
          />
        </label>

        <label className="block text-sm">
          Verification notes (optional)
          <textarea
            rows={3}
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Record observations or inspection details..."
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
            disabled={mutation.isPending || invalid}
            className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            <ShieldCheck size={16} />
            {mutation.isPending ? 'Saving...' : 'Confirm verification'}
          </button>
        </div>
      </form>
    </div>
  )
}


// ------------------------- COMPLETE BOQ CREATION -------------------------

/* ------------------------- MAIN BOQ SCREEN ------------------------- */

export default function ProjectBoq({ id }: { id: string }) {
  const qc = useQueryClient()

  const [dlg, setDlg] = useState<ItemDialog>(null)
  const [structureDlg, setStructureDlg] = useState<StructureDialog>(null)
  const [deleteStructureDlg, setDeleteStructureDlg] = useState<StructureDeleteDialog>(null)

  const sectionsQuery = useQuery({
    queryKey: ['boq-sections', id],
    queryFn: () => listBoqSections(id),
  })

  const sections = sectionsQuery.data ?? []
const itemsQuery = useQuery({
    queryKey: ['boq-full', id],
    queryFn: () => listBoqItems(id),
  })


  const items = itemsQuery.data ?? []


  const deleteMutation = useMutation({
    mutationFn: (itemId: number) => deleteBoqItem(itemId),

    onSuccess: () => {
      refreshBoq(qc, id)
      setDlg(null)
    },
  })


  const deleteStructureMutation = useMutation({
    mutationFn: (dialog: Exclude<StructureDeleteDialog, null>) =>
      dialog.kind === 'section'
        ? deleteBoqSection(dialog.section.id)
        : deleteBoqSubsection(dialog.subsection.id),
    onSuccess: () => {
      refreshBoq(qc, id)
      setDeleteStructureDlg(null)
    },
  })

  const structureDeleteItemCount = deleteStructureDlg
    ? deleteStructureDlg.kind === 'section'
      ? items.filter(item => item.sectionId === deleteStructureDlg.section.id).length
      : items.filter(item => item.subsectionId === deleteStructureDlg.subsection.id).length
    : 0

  const loading = itemsQuery.isLoading
  const error = itemsQuery.error

  const totalContract = items.reduce(
    (sum, item) =>
      sum + (item.quantity != null ? (item.quantity ?? 0) * item.rate : 0),
    0,
  )

  const totalReported = items.reduce(
    (sum, item) => sum + item.amountDone,
    0,
  )

  const totalVerified = items.reduce(
    (sum, item) => sum + item.verifiedAmount,
    0,
  )

  const renderBoqItemRow = (item: BoqItem) => (
    <tr key={item.id} className="border-t border-slate-100">
      <td className="px-3 py-3 font-medium text-slate-700">{item.itemNo}</td>
      <td className="px-3 py-3 font-medium">{item.description}</td>
      <td className="px-3 py-3">{item.unit}</td>
      <td className="px-3 py-3 text-right">{item.quantity != null ? fmt(item.quantity) : 'Ã¢â‚¬â€'}</td>
      <td className="px-3 py-3 text-right">{fmtMoney(item.rate)}</td>
      <td className="px-3 py-3 text-right font-medium">{fmtMoney((item.quantity ?? 0) * item.rate)}</td>
      <td className="whitespace-nowrap px-3 py-3 text-right">
        <button onClick={() => setDlg({ kind: 'verify', item })} className="mr-3 text-xs font-medium text-emerald-700">Verify</button>
        <button onClick={() => setDlg({ kind: 'edit', item })} className="mr-3 text-xs text-brand">Edit</button>
        <button onClick={() => { deleteMutation.reset(); setDlg({ kind: 'delete', item }) }} className="text-xs text-red-700">Delete</button>
      </td>
    </tr>
  )

  return (
    <div className="space-y-6">
      {/* Header */}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-slate-800">
            Bill of Quantities
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            Organize contract work items and track reported and physically
            verified quantities separately.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">

          <button
            onClick={() => setDlg({ kind: 'add' })}
            className="flex shrink-0 items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-white"
          >
            <Plus size={16} />
            Add Item
          </button>
        </div>
      </div>

      {/* Summary */}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Contract BOQ value</p>
          <p className="mt-1 text-lg font-semibold">
            {fmtMoney(totalContract)} RWF
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Reported work value</p>
          <p className="mt-1 text-lg font-semibold">
            {fmtMoney(totalReported)} RWF
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Verified work value</p>
          <p className="mt-1 text-lg font-semibold text-emerald-700">
            {fmtMoney(totalVerified)} RWF
          </p>
        </div>
      </div>


      {/* BOQ items and section hierarchy */}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold">BOQ items</h3>
            <p className="mt-1 text-xs text-slate-500">
              Reported quantities come from approved supervisor reports.
              Verified quantities are entered separately by the administrator.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setStructureDlg({ kind: 'section' })}
            className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-slate-50"
          >
            <Plus size={15} />
            Add section
          </button>
        </div>

        {error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
            {errMsg(error)}

            <button
              onClick={() => itemsQuery.refetch()}
              className="ml-2 underline"
            >
              Try again
            </button>
          </div>
        ) : loading || sectionsQuery.isLoading ? (
          <p className="text-sm text-slate-500">Loading BOQ...</p>
        ) : !items.length && !sections.length ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-500">
            No BOQ items or sections yet. Add a section or your first tender BOQ item.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  {[
                    'Item No.',
                    'Description',
                    'Unit',
                    'Contract Qty',
                    'Rate (RWF)',
                    'Amount (RWF)',
                    'Actions',
                  ].map((heading, index) => (
                    <th
                      key={heading}
                      className={`px-3 py-3 font-medium ${index >= 3 ? 'text-right' : ''}`}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {(() => {
                  const sortItems = (list: BoqItem[]) =>
                    [...list].sort((a, b) =>
                      a.itemNo.localeCompare(b.itemNo, undefined, { numeric: true })
                    )

                  const rows = sections.flatMap(section => {
                    const sectionRows = [
                      <tr
                        key={`section-${section.id}`}
                        className="border-t-2 border-slate-300 bg-slate-200"
                      >
                        <td colSpan={7} className="px-3 py-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <span className="font-bold text-slate-800">
                                {section.name}
                              </span>
                              {section.description && (
                                <p className="mt-1 text-xs font-normal text-slate-600">
                                  {section.description}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setStructureDlg({ kind: 'edit-section', section })
                                }
                                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs hover:bg-slate-50"
                              >
                                Edit
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  setStructureDlg({ kind: 'subsection', section })
                                }
                                className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs hover:bg-slate-50"
                              >
                                <Plus size={13} />
                                Add subsection
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  deleteStructureMutation.reset()
                                  setDeleteStructureDlg({ kind: 'section', section })
                                }}
                                className="flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs text-red-600 hover:bg-red-50"
                              >
                                <Trash2 size={13} />
                                Delete
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>,
                    ]

                    for (const subsection of section.subsections) {
                      const subsectionItems = sortItems(
                        items.filter(
                          item =>
                            item.sectionId === section.id &&
                            item.subsectionId === subsection.id
                        )
                      )

                      sectionRows.push(
                        <tr
                          key={`subsection-${subsection.id}`}
                          className="border-t border-slate-200 bg-slate-100"
                        >
                          <td colSpan={7} className="px-3 py-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <span className="font-semibold text-slate-700">
                                {subsection.name}
                              </span>

                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStructureDlg({
                                      kind: 'edit-subsection',
                                      section,
                                      subsection,
                                    })
                                  }
                                  className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs hover:bg-slate-50"
                                >
                                  Edit
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    deleteStructureMutation.reset()
                                    setDeleteStructureDlg({
                                      kind: 'subsection',
                                      section,
                                      subsection,
                                    })
                                  }}
                                  className="flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1 text-xs text-red-600 hover:bg-red-50"
                                >
                                  <Trash2 size={12} />
                                  Delete
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>,
                        ...subsectionItems.map(item => renderBoqItemRow(item))
                      )
                    }

                    const subsectionIds = new Set(
                      section.subsections.map(subsection => subsection.id)
                    )

                    const directItems = sortItems(
                      items.filter(
                        item =>
                          item.sectionId === section.id &&
                          (item.subsectionId == null ||
                            !subsectionIds.has(item.subsectionId))
                      )
                    )

                    sectionRows.push(
                      ...directItems.map(item => renderBoqItemRow(item))
                    )

                    return sectionRows
                  })

                  const knownSectionIds = new Set(
                    sections.map(section => section.id)
                  )

                  const unassignedItems = sortItems(
                    items.filter(
                      item =>
                        item.sectionId == null ||
                        !knownSectionIds.has(item.sectionId)
                    )
                  )

                  if (unassignedItems.length > 0) {
                    rows.push(
                      <tr
                        key="unassigned-heading"
                        className="border-t-2 border-slate-300 bg-amber-50"
                      >
                        <td
                          colSpan={7}
                          className="px-3 py-3 font-bold text-slate-800"
                        >
                          Unassigned BOQ Items
                        </td>
                      </tr>,
                      ...unassignedItems.map(item => renderBoqItemRow(item))
                    )
                  }

                  return rows
                })()}

                <tr className="border-t-2 border-slate-300 bg-slate-100">
                  <td colSpan={5} className="px-3 py-4 text-right font-bold">
                    Grand Total
                  </td>
                  <td className="px-3 py-4 text-right font-bold">
                    {fmtMoney(totalContract)} RWF
                  </td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>
      {/* Add and edit item dialogs */}

      {(dlg?.kind === 'add' || dlg?.kind === 'edit') && (
        <BoqDialog
          id={id}
          item={dlg.kind === 'edit' ? dlg.item : undefined}
          onClose={() => setDlg(null)}
          onAddSection={() => setStructureDlg({ kind: 'section' })}
          onAddSubsection={section => setStructureDlg({ kind: 'subsection', section })}
        />
      )}

      {/* Verify dialog */}

      {dlg?.kind === 'verify' && (
        <VerifyDialog
          id={id}
          item={dlg.item}
          onClose={() => setDlg(null)}
        />
      )}

      {/* Delete BOQ item dialog */}

      {dlg?.kind === 'delete' && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4"
          role="alertdialog"
          aria-modal="true"
          aria-label="Delete BOQ item"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold">
              Delete item {dlg.item.itemNo}?
            </h2>

            <p className="text-sm text-slate-600">
              {dlg.item.description}. Items already used in reports cannot
              be deleted. This action cannot be undone.
            </p>

            {deleteMutation.error && (
              <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                {errMsg(deleteMutation.error)}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDlg(null)}
                className="rounded-lg border px-4 py-2 text-sm"
              >
                Cancel
              </button>

              <button
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(dlg.item.id)}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
              >
                {deleteMutation.isPending ? 'Deleting...' : 'Delete item'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add and edit section/subsection dialog */}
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

      {/* Delete section/subsection confirmation */}
      {deleteStructureDlg && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4"
          role="alertdialog"
          aria-modal="true"
          aria-label="Delete BOQ structure"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold">
              Delete {deleteStructureDlg.kind}?
            </h2>

            <p className="text-sm text-slate-600">
              You are about to delete{' '}
              <strong>
                {deleteStructureDlg.kind === 'section'
                  ? deleteStructureDlg.section.name
                  : deleteStructureDlg.subsection.name}
              </strong>.
            </p>

            {structureDeleteItemCount > 0 ? (
              <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                Cannot delete this {deleteStructureDlg.kind}: {structureDeleteItemCount} BOQ item(s) are assigned to it. Reassign those items first.
              </p>
            ) : (
              <p className="text-sm text-slate-500">
                No BOQ items are assigned to this {deleteStructureDlg.kind}. This action cannot be undone.
              </p>
            )}

            {deleteStructureMutation.error && (
              <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                {errMsg(deleteStructureMutation.error)}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteStructureDlg(null)}
                className="rounded-lg border px-4 py-2 text-sm"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={deleteStructureMutation.isPending || structureDeleteItemCount > 0}
                onClick={() => deleteStructureMutation.mutate(deleteStructureDlg)}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
              >
                {deleteStructureMutation.isPending ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}












