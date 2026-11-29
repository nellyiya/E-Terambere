
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X, ShieldCheck, Trash2 } from 'lucide-react'
import { errMsg } from '../lib/api'
import {
  boqKeys,
  createBoqItem,
  createBoqSection,
  createBoqSubsection,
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

type ItemDialog =
  | { kind: 'add' }
  | { kind: 'edit'; item: BoqItem }
  | { kind: 'delete'; item: BoqItem }
  | { kind: 'verify'; item: BoqItem }
  | null

type StructureDialog =
  | { kind: 'section' }
  | { kind: 'subsection'; section: BoqSection }
  | null

type StructureDeleteDialog =
  | { kind: 'section'; section: BoqSection }
  | {
      kind: 'subsection'
      section: BoqSection
      subsection: BoqSection['subsections'][number]
    }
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
  sections,
  onClose,
}: {
  id: string
  item?: BoqItem
  sections: BoqSection[]
  onClose: () => void
}) {
  const qc = useQueryClient()

  const [v, setV] = useState({
    description: item?.description ?? '',
    unit: item?.unit ?? '',
    rate: item ? String(item.rate) : '',
    quantity: item?.quantity != null ? String(item.quantity) : '',
    sectionId: item?.sectionId ? String(item.sectionId) : '',
    subsectionId: item?.subsectionId ? String(item.subsectionId) : '',
  })

  const [touched, setTouched] = useState(false)

  const rate = Number(v.rate)
  const quantity = v.quantity.trim() === '' ? null : Number(v.quantity)

  const err: Record<string, string> = {}

  if (v.description.trim().length < 2) {
    err.description = 'Enter a description of at least 2 characters.'
  }

  const allowedUnits = ['m', 'm2', 'm3', 'kg', 'Ls', 'pcs']

  if (!allowedUnits.includes(v.unit) && (!item || v.unit !== item.unit)) {
    err.unit = 'Select a valid unit.'
  }

  if (!Number.isInteger(rate) || rate <= 0) {
    err.rate = 'Enter a whole rate above 0.'
  }

  if (quantity === null || !Number.isFinite(quantity) || quantity < 0) {
    err.quantity = 'Enter a valid quantity.'
  }

  const amount =
    quantity !== null &&
    Number.isFinite(quantity) &&
    Number.isInteger(rate) &&
    rate > 0
      ? quantity * rate
      : null

  const selectedSection = sections.find(
    section => String(section.id) === v.sectionId,
  )

  const selectedSubsection = selectedSection?.subsections.find(
    sub => String(sub.id) === v.subsectionId,
  )

  const mutation = useMutation({
    mutationFn: () => {
      const data: BoqInput = {
        description: v.description.trim(),
        unit: v.unit.trim(),
        rate,
        quantity,
        section_id: selectedSection?.id ?? null,
        subsection_id: selectedSubsection?.id ?? null,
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
              value={item ? String(item.itemNo) : 'Assigned automatically'}
              readOnly
              className={`${cls} bg-slate-50 text-slate-500`}
            />
          </label>

          <label className="block text-sm">
            Item Description
            <input
              value={v.description}
              onChange={e => setV({ ...v, description: e.target.value })}
              autoFocus
              className={`${cls} ${border('description')}`}
            />
            <ErrorText field="description" />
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
            Qty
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
              min="1"
              step="1"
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

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            Section
            <select
              value={v.sectionId}
              onChange={e =>
                setV({
                  ...v,
                  sectionId: e.target.value,
                  subsectionId: '',
                })
              }
              className={cls}
            >
              <option value="">Unassigned</option>

              {sections.map(section => (
                <option key={section.id} value={section.id}>
                  {section.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm">
            Subsection
            <select
              value={v.subsectionId}
              disabled={!selectedSection}
              onChange={e =>
                setV({ ...v, subsectionId: e.target.value })
              }
              className={`${cls} disabled:bg-slate-100`}
            >
              <option value="">No subsection</option>

              {selectedSection?.subsections.map(sub => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
            </select>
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

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')

  const mutation = useMutation({
    mutationFn: () => {
      const data = {
        name: name.trim(),
        description: description.trim() || null,
      }

      return dialog.kind === 'section'
        ? createBoqSection(id, data)
        : createBoqSubsection(dialog.section.id, data)
    },

    onSuccess: () => {
      refreshBoq(qc, id)
      onClose()
    },
  })

  const isSection = dialog.kind === 'section'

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
            {isSection ? 'Add BOQ section' : 'Add subsection'}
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
          Name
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
            disabled={mutation.isPending || name.trim().length < 2}
            className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            {mutation.isPending ? 'Saving...' : 'Save'}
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
            Item {item.itemNo} · {item.unit}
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

/* ------------------------- MAIN BOQ SCREEN ------------------------- */

export default function ProjectBoq({ id }: { id: string }) {
  const qc = useQueryClient()

  const [dlg, setDlg] = useState<ItemDialog>(null)

  const [structureDlg, setStructureDlg] =
    useState<StructureDialog>(null)

  const [deleteStructureDlg, setDeleteStructureDlg] =
    useState<StructureDeleteDialog>(null)

  const itemsQuery = useQuery({
    queryKey: ['boq-full', id],
    queryFn: () => listBoqItems(id),
  })

  const sectionsQuery = useQuery({
    queryKey: ['boq-sections', id],
    queryFn: () => listBoqSections(id),
  })

  const items = itemsQuery.data ?? []
  const sections = sectionsQuery.data ?? []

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

  const loading = itemsQuery.isLoading || sectionsQuery.isLoading
  const error = itemsQuery.error || sectionsQuery.error

  const totalContract = items.reduce(
    (sum, item) =>
      sum + (item.quantity != null ? item.quantity * item.rate : 0),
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

        <button
          onClick={() => setDlg({ kind: 'add' })}
          className="flex shrink-0 items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-white"
        >
          <Plus size={16} />
          Add Item
        </button>
      </div>

      {/* Summary */}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Contract BOQ value</p>
          <p className="mt-1 text-lg font-semibold">
            {fmt(totalContract)} RWF
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Reported work value</p>
          <p className="mt-1 text-lg font-semibold">
            {fmt(totalReported)} RWF
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Verified work value</p>
          <p className="mt-1 text-lg font-semibold text-emerald-700">
            {fmt(totalVerified)} RWF
          </p>
        </div>
      </div>

      {/* Sections */}

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold">BOQ sections</h3>

            <p className="mt-1 text-xs text-slate-500">
              Group related work items into sections and subsections.
            </p>
          </div>

          <button
            onClick={() => setStructureDlg({ kind: 'section' })}
            className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-slate-50"
          >
            <Plus size={15} />
            Add section
          </button>
        </div>

        {sections.length === 0 ? (
          <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
            No sections created yet. You can still add BOQ items without
            assigning a section.
          </p>
        ) : (
          <div className="space-y-3">
            {sections.map(section => (
              <div
                key={section.id}
                className="rounded-xl border border-slate-200 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">{section.name}</p>

                    {section.description && (
                      <p className="mt-1 text-xs text-slate-500">
                        {section.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() =>
                        setStructureDlg({
                          kind: 'subsection',
                          section,
                        })
                      }
                      className="flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs hover:bg-slate-50"
                    >
                      <Plus size={13} />
                      Add subsection
                    </button>

                    <button
                      onClick={() => {
                        deleteStructureMutation.reset()
                        setDeleteStructureDlg({
                          kind: 'section',
                          section,
                        })
                      }}
                      className="flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50"
                    >
                      <Trash2 size={13} />
                      Delete
                    </button>
                  </div>
                </div>

                {section.subsections.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {section.subsections.map(sub => (
                      <span
                        key={sub.id}
                        className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600"
                      >
                        {sub.name}

                        <button
                          type="button"
                          title={`Delete ${sub.name}`}
                          aria-label={`Delete subsection ${sub.name}`}
                          onClick={() => {
                            deleteStructureMutation.reset()

                            setDeleteStructureDlg({
                              kind: 'subsection',
                              section,
                              subsection: sub,
                            })
                          }}
                          className="text-red-600 hover:text-red-800"
                        >
                          <Trash2 size={13} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Items table */}

      <section className="space-y-3">
        <div>
          <h3 className="font-semibold">BOQ items</h3>

          <p className="mt-1 text-xs text-slate-500">
            Reported quantities come from approved supervisor reports.
            Verified quantities are entered separately by the administrator.
          </p>
        </div>

        {error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
            {errMsg(error)}

            <button
              onClick={() => {
                itemsQuery.refetch()
                sectionsQuery.refetch()
              }}
              className="ml-2 underline"
            >
              Try again
            </button>
          </div>
        ) : loading ? (
          <p className="text-sm text-slate-500">Loading BOQ...</p>
        ) : !items.length ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-500">
            No items yet. Click Add Item to enter the first line of this
            project's bill of quantities.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  {[
                    'Item No',
                    'Description',
                    'Section',
                    'Subsection',
                    'Unit',
                    'Contract qty',
                    'Rate (RWF)',
                    'Reported qty',
                    'Verified qty',
                    'Verified progress',
                    'Actions',
                  ].map((heading, index) => (
                    <th
                      key={heading}
                      className={`px-3 py-3 font-medium ${
                        index >= 5 && index <= 8 ? 'text-right' : ''
                      }`}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {items.map(item => {
                  const progress =
                    item.quantity && item.quantity > 0
                      ? Math.min(
                          100,
                          Math.round(
                            (item.verifiedQuantity / item.quantity) * 100,
                          ),
                        )
                      : null

                  return (
                    <tr
                      key={item.id}
                      className="border-t border-slate-100"
                    >
                      <td className="px-3 py-3">{item.itemNo}</td>

                      <td className="px-3 py-3 font-medium">
                        {item.description}
                      </td>

                      <td className="px-3 py-3 text-slate-600">
                        {item.sectionName || '—'}
                      </td>

                      <td className="px-3 py-3 text-slate-600">
                        {item.subsectionName || '—'}
                      </td>

                      <td className="px-3 py-3">{item.unit}</td>

                      <td className="px-3 py-3 text-right">
                        {item.quantity != null ? fmt(item.quantity) : '—'}
                      </td>

                      <td className="px-3 py-3 text-right">
                        {fmt(item.rate)}
                      </td>

                      <td className="px-3 py-3 text-right">
                        {fmt(item.quantityDone)}
                      </td>

                      <td className="px-3 py-3 text-right font-medium text-emerald-700">
                        {fmt(item.verifiedQuantity)}
                      </td>

                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-emerald-600"
                              style={{ width: `${progress ?? 0}%` }}
                            />
                          </div>

                          <span className="text-xs text-slate-600">
                            {progress != null ? `${progress}%` : '—'}
                          </span>
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-3 py-3 text-right">
                        <button
                          onClick={() =>
                            setDlg({ kind: 'verify', item })
                          }
                          className="mr-3 text-xs font-medium text-emerald-700"
                        >
                          Verify
                        </button>

                        <button
                          onClick={() =>
                            setDlg({ kind: 'edit', item })
                          }
                          className="mr-3 text-xs text-brand"
                        >
                          Edit
                        </button>

                        <button
                          onClick={() => {
                            deleteMutation.reset()
                            setDlg({ kind: 'delete', item })
                          }}
                          className="text-xs text-red-700"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  )
                })}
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
          sections={sections}
          onClose={() => setDlg(null)}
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

      {/* Add section or subsection dialog */}

      {structureDlg && (
        <StructureDialog
          id={id}
          dialog={structureDlg}
          onClose={() => setStructureDlg(null)}
        />
      )}

      {/* Delete section or subsection dialog */}

      {deleteStructureDlg && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4"
          role="alertdialog"
          aria-modal="true"
          aria-label="Delete BOQ structure"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center gap-2 text-red-600">
              <Trash2 size={20} />

              <h2 className="text-lg font-semibold">
                Delete {deleteStructureDlg.kind}?
              </h2>
            </div>

            <p className="text-sm text-slate-600">
              Are you sure you want to delete{' '}
              <strong>
                {deleteStructureDlg.kind === 'section'
                  ? deleteStructureDlg.section.name
                  : deleteStructureDlg.subsection.name}
              </strong>
              ?
            </p>

            <p className="text-xs text-amber-700">
              The server may reject deletion if this structure still contains
              BOQ items or related records. Existing BOQ records will not be
              automatically deleted by this dialog.
            </p>

            {deleteStructureMutation.error && (
              <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                {errMsg(deleteStructureMutation.error)}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  deleteStructureMutation.reset()
                  setDeleteStructureDlg(null)
                }}
                className="rounded-lg border px-4 py-2 text-sm"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={deleteStructureMutation.isPending}
                onClick={() =>
                  deleteStructureMutation.mutate(deleteStructureDlg)
                }
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
              >
                {deleteStructureMutation.isPending
                  ? 'Deleting...'
                  : 'Confirm delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
