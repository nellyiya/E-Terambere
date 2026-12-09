
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import ConfirmDialog from './ConfirmDialog'
import { errMsg } from '../lib/api'
import {
  createContractItem,
  deleteContractItem,
  getContractItems,
  mgmtKeys,
  updateContractItem,
  type ProjectContractItem,
  type ProjectContractItemInput,
  type ContractItemUnit,
} from '../services/managementApi'

const cls = 'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm'

type Dlg =
  | { k: 'item'; item?: ProjectContractItem }
  | { k: 'delete'; item: ProjectContractItem }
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

function ContractItemDialog({
  code,
  item,
  onClose,
}: {
  code: string
  item?: ProjectContractItem
  onClose: () => void
}) {
  const qc = useQueryClient()
  const [touched, setTouched] = useState(false)
  const [ask, setAsk] = useState(false)

  const [v, setV] = useState({
    item_no: item?.item_no ?? '',
    description: item?.description ?? '',
    unit: (item?.unit ?? 'm3') as ContractItemUnit,
    quantity: item?.quantity ?? '',
    rate: item?.rate ?? '',
  })

  const validDecimal = (s: string) => {
    const n = decimalParts(s)
    return !!n && n.digits > 0n
  }

  const errors: Record<string, string> = {}

  if (!v.item_no.trim()) errors.item_no = 'Enter the item number.'
  if (v.description.trim().length < 2) errors.description = 'Enter an item description.'
  if (!validDecimal(v.quantity)) errors.quantity = 'Enter a valid quantity above 0.'
  if (!validDecimal(v.rate)) errors.rate = 'Enter a valid rate above 0.'

  const amount = validDecimal(v.quantity) && validDecimal(v.rate)
    ? multiplyDecimals(v.quantity, v.rate)
    : '0'

  const input = (): ProjectContractItemInput => ({
    item_no: v.item_no.trim(),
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
            Item No.
            <input
              autoFocus
              value={v.item_no}
              onChange={set('item_no')}
              className={`${cls} ${border('item_no')}`}
              placeholder="e.g. 1.0"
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

export default function ProjectSubcontractors({ id }: { id: string }) {
  const qc = useQueryClient()
  const [dlg, setDlg] = useState<Dlg>(null)

  const q = useQuery({
    queryKey: ['contract-items', id],
    queryFn: () => getContractItems(id),
  })

  const after = () => {
    qc.invalidateQueries({ queryKey: ['contract-items', id] })
    mgmtKeys.forEach(k => qc.invalidateQueries({ queryKey: [k] }))
    setDlg(null)
  }

  const del = useMutation({
    mutationFn: (itemId: number) => deleteContractItem(itemId),
    onSuccess: after,
  })

  const items = q.data ?? []
  const total = addDecimals(items.map(item => item.amount))

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-800">
            Contracted Work Items
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Project-level contracted quantities and rates. These amounts are not actual spending.
          </p>
        </div>

        <button
          onClick={() => setDlg({ k: 'item' })}
          className="flex shrink-0 items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-white"
        >
          <Plus size={16} /> Add Item
        </button>
      </div>

      {q.error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          {errMsg(q.error)}
          <button onClick={() => q.refetch()} className="ml-2 underline">
            Try again
          </button>
        </div>
      ) : q.isLoading ? (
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
              {items.map(item => (
                <tr key={item.id} className="border-t border-slate-100">
                  <td className="px-4 py-3 font-medium">{item.item_no}</td>
                  <td className="px-4 py-3">{item.description}</td>
                  <td className="px-4 py-3">{item.unit}</td>
                  <td className="px-4 py-3 text-right tnum">
                    {displayDecimal(item.quantity)}
                  </td>
                  <td className="px-4 py-3 text-right tnum">
                    {displayDecimal(item.rate)}
                  </td>
                  <td className="px-4 py-3 text-right font-medium tnum">
                    {displayDecimal(item.amount)}
                  </td>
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
              ))}

              {!items.length && (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                    No contracted work items yet. Click Add Item to add the first one.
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
    </div>
  )
}
