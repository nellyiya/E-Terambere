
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
  listBoqBills,
  listBoqSections,
  updateBoqItem,
  verifyBoqProgress,
  type BoqItem,
  type BoqBill,
  type BoqSection,
  type BoqInput,
} from '../services/boqApi'

const cls = 'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm'

const fmt = (n: number) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n)
const fmtMoney = (n: number) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 5 }).format(n)

type StructureDialog =
  | { kind: 'section' }
  | { kind: 'subsection'; section: BoqSection }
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
}: {
  id: string
  item?: BoqItem
  onClose: () => void
}) {
  const qc = useQueryClient()

  const [v, setV] = useState({
    itemNo: item ? String(item.itemNo) : '',
    billId: item?.billId ? String(item.billId) : '',
    billOrder: item?.billOrder ? String(item.billOrder) : '',
    description: item?.description ?? '',
    unit: item?.unit ?? '',
    rate: item ? String(item.rate) : '',
    quantity: item?.quantity != null ? String(item.quantity) : '',
  })

  const [touched, setTouched] = useState(false)

  const billsQuery = useQuery({ queryKey: ['boq-bills', id], queryFn: () => listBoqBills(id) })
  const bills = billsQuery.data ?? []

  const rate = Number(v.rate)
  const quantity = v.quantity.trim() === '' ? null : Number(v.quantity)

  const err: Record<string, string> = {}

  if (v.itemNo.trim() === '' || !Number.isInteger(Number(v.itemNo)) || Number(v.itemNo) <= 0) {
    err.itemNo = 'Enter a positive whole item number.'
  }

  if (!Number.isInteger(Number(v.billId)) || Number(v.billId) <= 0) {
    err.billId = 'Select a bill.'
  }
  if (v.billOrder.trim() !== '' && (!Number.isInteger(Number(v.billOrder)) || Number(v.billOrder) < 1)) {
    err.billOrder = 'Enter a positive whole position.'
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
        item_no: Number(v.itemNo),
        bill_id: Number(v.billId),
        bill_order: v.billOrder.trim() === '' ? null : Number(v.billOrder),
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
              type="number"
              min="1"
              step="1"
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
            Bill
            <select
              value={v.billId}
              onChange={e => setV({ ...v, billId: e.target.value })}
              className={`${cls} ${border('billId')}`}
            >
              <option value="">Select bill</option>
              {bills.map(bill => (
                <option key={bill.id} value={bill.id}>
                  Bill {bill.bill_number}{bill.name ? ` - ${bill.name}` : ''}
                </option>
              ))}
            </select>
            <ErrorText field="billId" />
          </label>

          <label className="block text-sm">
            Position within bill
            <input
              type="number"
              min="1"
              step="1"
              value={v.billOrder}
              onChange={e => setV({ ...v, billOrder: e.target.value })}
              placeholder="Automatic if blank"
              className={`${cls} ${border('billOrder')}`}
            />
            <ErrorText field="billOrder" />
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
            Item {item.itemNo} ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· {item.unit}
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


  const billsQuery = useQuery({
    queryKey: ['boq-bills', id],
    queryFn: () => listBoqBills(id),
  })
  const bills = billsQuery.data ?? []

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
                        setStructureDlg({ kind: 'subsection', section })
                      }
                      className="flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs hover:bg-slate-50"
                    >
                      <Plus size={13} />
                      Add subsection
                    </button>

                    <button
                      onClick={() => {
                        deleteStructureMutation.reset()
                        setDeleteStructureDlg({ kind: 'section', section })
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
                    'Outline No.',
                    'Tender Code',
                    'Description',
                    'Unit',
                    'Contract Qty',
                    'Rate (RWF)',
                    'Amount (RWF)',
                    'Actions',
                  ].map((heading, index) => (
                    <th
                      key={heading}
                      className={`px-3 py-3 font-medium ${
                        index >= 6 ? 'text-right' : ''
                      }`}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {bills.flatMap(bill => {
                  const billItems = items
                    .filter(item => item.billId === bill.id)
                    .sort((a, b) => (a.billOrder ?? 999999) - (b.billOrder ?? 999999))

                  const subtotal = billItems.reduce(
                    (sum, item) => sum + (item.quantity ?? 0) * item.rate,
                    0
                  )

                  return [
                    <tr key={`bill-${bill.id}`} className="border-t border-slate-200 bg-slate-100">
                      <td colSpan={8} className="px-3 py-3 font-semibold text-slate-800">
                        Bill {bill.bill_number}{bill.name ? ` ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ${bill.name}` : ''}
                      </td>
                    </tr>,
                    ...billItems.map((item, index) => (
                      <tr key={item.id} className="border-t border-slate-100">
                        <td className="px-3 py-3 font-medium text-slate-700">
                          {bill.bill_number}.{index + 1}
                        </td>

                        <td className="px-3 py-3 text-slate-500">
                          {item.itemNo}
                        </td>

                        <td className="px-3 py-3 font-medium">
                          {item.description}
                        </td>

                        <td className="px-3 py-3">{item.unit}</td>

                        <td className="px-3 py-3 text-right">
                          {item.quantity != null ? fmt(item.quantity) : 'ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â'}
                        </td>

                        <td className="px-3 py-3 text-right">
                          {fmtMoney(item.rate)}
                        </td>

                        <td className="px-3 py-3 text-right font-medium">
                          {fmtMoney((item.quantity ?? 0) * item.rate)}
                        </td>

                        <td className="whitespace-nowrap px-3 py-3 text-right">
                          <button
                            onClick={() => setDlg({ kind: 'verify', item })}
                            className="mr-3 text-xs font-medium text-emerald-700"
                          >
                            Verify
                          </button>

                          <button
                            onClick={() => setDlg({ kind: 'edit', item })}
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
                    )),
                    <tr key={`subtotal-${bill.id}`} className="border-t border-slate-200 bg-slate-50">
                      <td colSpan={6} className="px-3 py-3 text-right font-semibold">
                        Bill {bill.bill_number} subtotal
                      </td>
                      <td className="px-3 py-3 text-right font-semibold">
                        {fmtMoney(subtotal)} RWF
                      </td>
                      <td />
                    </tr>,
                  ]
                })}

                {items.some(item => !item.billId || !bills.some(bill => bill.id === item.billId)) && (
                  <>
                    <tr className="border-t border-slate-200 bg-slate-100">
                      <td colSpan={8} className="px-3 py-3 font-semibold text-slate-700">
                        Unassigned items
                      </td>
                    </tr>
                    {items
                      .filter(item => !item.billId || !bills.some(bill => bill.id === item.billId))
                      .map(item => (
                        <tr key={item.id} className="border-t border-slate-100">
                          <td className="px-3 py-3">ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â</td>
                          <td className="px-3 py-3 text-slate-500">{item.itemNo}</td>
                          <td className="px-3 py-3 font-medium">{item.description}</td>
                          <td className="px-3 py-3">{item.unit}</td>
                          <td className="px-3 py-3 text-right">{item.quantity != null ? fmt(item.quantity) : 'ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â'}</td>
                          <td className="px-3 py-3 text-right">{fmtMoney(item.rate)}</td>
                          <td className="px-3 py-3 text-right font-medium">{fmtMoney((item.quantity ?? 0) * item.rate)}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-right">
                            <button onClick={() => setDlg({ kind: 'verify', item })} className="mr-3 text-xs font-medium text-emerald-700">Verify</button>
                            <button onClick={() => setDlg({ kind: 'edit', item })} className="mr-3 text-xs text-brand">Edit</button>
                            <button onClick={() => { deleteMutation.reset(); setDlg({ kind: 'delete', item }) }} className="text-xs text-red-700">Delete</button>
                          </td>
                        </tr>
                      ))}
                  </>
                )}

                <tr className="border-t-2 border-slate-300 bg-slate-100">
                  <td colSpan={6} className="px-3 py-4 text-right font-bold">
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

    </div>
  )
}
