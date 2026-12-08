import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil, Trash2, X, Truck } from 'lucide-react'
import { errMsg } from '../lib/api'
import { listProjects, type Project } from '../services/projectsApi'
import {
  createEquipmentRegister,
  deleteEquipmentRegister,
  getEquipmentRegister,
  updateEquipmentRegister,
  type EquipmentRegister,
  type EquipmentRegisterInput,
} from '../services/managementApi'

const input = 'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20'
const money = (value: number) => `${value.toLocaleString('en-US')} RWF`
const queryKey = (project: string) => ['equipment-register', project]

const emptyForm = { name: '', plate_no: '', unit: '', quantity: '', unit_price: '' }

export default function Equipment() {
  const qc = useQueryClient()
  const [selectedProject, setSelectedProject] = useState('')
  const [editing, setEditing] = useState<EquipmentRegister | null>(null)
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [formError, setFormError] = useState('')

  const { data: projects = [], isLoading: projectsLoading } = useQuery({
    queryKey: ['projects', 'equipment-selector'],
    queryFn: async () => {
      const first = await listProjects({ search: '', status: '', page: 1, pageSize: 100 })
      let rows: Project[] = first.rows
      for (let page = 2; rows.length < first.total; page++) {
        const next = await listProjects({ search: '', status: '', page, pageSize: 100 })
        if (!next.rows.length) break
        rows = rows.concat(next.rows)
      }
      return rows
    },
  })

  useEffect(() => {
    if (!selectedProject && projects.length) setSelectedProject(projects[0].id)
  }, [projects, selectedProject])

  const { data: equipment = [], isLoading, error, refetch } = useQuery({
    queryKey: queryKey(selectedProject),
    queryFn: () => getEquipmentRegister(selectedProject),
    enabled: !!selectedProject,
  })

  const closeForm = () => {
    setEditing(null)
    setIsFormOpen(false)
    setForm(emptyForm)
    setFormError('')
  }

  const save = useMutation({
    mutationFn: async () => {
      const payload: EquipmentRegisterInput = {
        name: form.name.trim(),
        plate_no: form.plate_no.trim(),
        unit: form.unit.trim(),
        quantity: Number(form.quantity),
        unit_price: Number(form.unit_price),
      }
      return editing
        ? updateEquipmentRegister(editing.id, payload)
        : createEquipmentRegister(selectedProject, payload)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKey(selectedProject) })
      closeForm()
    },
    onError: e => setFormError(errMsg(e)),
  })

  const remove = useMutation({
    mutationFn: deleteEquipmentRegister,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKey(selectedProject) }),
  })

  const startAdd = () => {
    setEditing(null)
    setForm(emptyForm)
    setFormError('')
    setIsFormOpen(true)
  }

  const startEdit = (item: EquipmentRegister) => {
    setEditing(item)
    setForm({
      name: item.name,
      plate_no: item.plate_no,
      unit: item.unit,
      quantity: String(item.quantity),
      unit_price: String(item.unit_price),
    })
    setFormError('')
    setIsFormOpen(true)
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setFormError('')
    if (!selectedProject) return setFormError('Select a project first.')
    if (!form.name.trim() || !form.plate_no.trim() || !form.unit.trim()) {
      return setFormError('Complete all equipment fields.')
    }
    if (!Number.isFinite(Number(form.quantity)) || Number(form.quantity) <= 0) {
      return setFormError('Quantity must be greater than zero.')
    }
    if (!Number.isFinite(Number(form.unit_price)) || Number(form.unit_price) < 0) {
      return setFormError('Enter a valid unit price.')
    }
    save.mutate()
  }

  const totalAmount = equipment.reduce((sum, item) => sum + item.amount, 0)
  const formAmount = (Number(form.quantity) || 0) * (Number(form.unit_price) || 0)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand/10 text-brand">
            <Truck size={22} />
          </span>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Equipment</h1>
            <p className="text-sm text-slate-500">Register equipment assigned to each project.</p>
          </div>
        </div>
        <button onClick={startAdd} disabled={!selectedProject}
          className="inline-flex items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">
          <Plus size={17} /> Add equipment
        </button>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <label className="block text-sm font-medium text-slate-700">
          Select project
          <select className={input} value={selectedProject}
            onChange={e => { setSelectedProject(e.target.value); closeForm() }}
            disabled={projectsLoading || projects.length === 0}>
            {projects.length === 0 && <option value="">No projects available</option>}
            {projects.map(project => <option key={project.id} value={project.id}>{project.id} - {project.name}</option>)}
          </select>
        </label>
        <p className="mt-2 text-xs text-slate-500">Equipment is registered separately for each project.</p>
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Registered equipment</p>
          <p className="mt-1 text-2xl font-semibold">{equipment.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Total equipment value</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{money(totalAmount)}</p>
        </div>
      </div>

      {isFormOpen && (
        <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="mb-5 flex items-center justify-between">
            <h2 className="font-semibold">{editing ? 'Edit equipment' : 'Add equipment'}</h2>
            <button type="button" onClick={closeForm} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100" aria-label="Close form"><X size={19} /></button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block text-sm">Name
              <input className={input} value={form.name} onChange={e => setForm(v => ({ ...v, name: e.target.value }))} placeholder="e.g. Excavator" maxLength={120} />
            </label>
            <label className="block text-sm">Plate No.
              <input className={input} value={form.plate_no} onChange={e => setForm(v => ({ ...v, plate_no: e.target.value }))} placeholder="e.g. RAB 123 A" maxLength={40} />
            </label>
            <label className="block text-sm">Unit
              <input className={input} value={form.unit} onChange={e => setForm(v => ({ ...v, unit: e.target.value }))} placeholder="e.g. pcs, vehicle" maxLength={20} />
            </label>
            <label className="block text-sm">Quantity
              <input className={input} type="number" min="0.01" step="0.01" value={form.quantity} onChange={e => setForm(v => ({ ...v, quantity: e.target.value }))} placeholder="Enter quantity" />
            </label>
            <label className="block text-sm">Unit Price (RWF)
              <input className={input} type="number" min="0" step="0.01" value={form.unit_price} onChange={e => setForm(v => ({ ...v, unit_price: e.target.value }))} placeholder="Enter unit price" />
            </label>
            <div className="text-sm">Amount (RWF)
              <div className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-semibold tabular-nums">{money(formAmount)}</div>
            </div>
          </div>
          {formError && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{formError}</p>}
          <div className="mt-5 flex items-center gap-3">
            <button disabled={save.isPending} className="rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-white disabled:opacity-60">
              {save.isPending ? 'Saving...' : editing ? 'Save changes' : 'Add equipment'}
            </button>
            <button type="button" onClick={closeForm} className="rounded-full border border-slate-200 px-5 py-2.5 text-sm hover:bg-slate-50">Cancel</button>
          </div>
        </form>
      )}

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          Could not load equipment. {errMsg(error)} <button onClick={() => refetch()} className="underline">Try again</button>
        </div>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="font-semibold">Equipment register</h2>
          </div>
          {isLoading ? <p className="p-6 text-sm text-slate-500">Loading equipment...</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">No.</th>
                    <th className="px-5 py-3 font-medium">Name (Plate No.)</th>
                    <th className="px-5 py-3 font-medium">Unit</th>
                    <th className="px-5 py-3 text-right font-medium">Quantity</th>
                    <th className="px-5 py-3 text-right font-medium">Unit Price (RWF)</th>
                    <th className="px-5 py-3 text-right font-medium">Amount (RWF)</th>
                    <th className="px-5 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {equipment.map((item, index) => (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-4 text-slate-500">{index + 1}</td>
                      <td className="px-5 py-4 font-medium text-slate-800">{item.name} <span className="font-normal text-slate-500">({item.plate_no})</span></td>
                      <td className="px-5 py-4">{item.unit}</td>
                      <td className="px-5 py-4 text-right tabular-nums">{item.quantity.toLocaleString('en-US')}</td>
                      <td className="px-5 py-4 text-right tabular-nums">{money(item.unit_price)}</td>
                      <td className="px-5 py-4 text-right font-medium tabular-nums">{money(item.amount)}</td>
                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-2">
                          <button onClick={() => startEdit(item)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs hover:bg-slate-100"><Pencil size={13} /> Edit</button>
                          <button disabled={remove.isPending} onClick={() => { if (window.confirm(`Delete ${item.name} (${item.plate_no})?`)) remove.mutate(item.id) }}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"><Trash2 size={13} /> Delete</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {equipment.length === 0 && <tr><td colSpan={7} className="px-5 py-8 text-center text-slate-500">No equipment registered for this project yet. Add the first item above.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
          {remove.error && <p className="border-t border-red-100 bg-red-50 px-5 py-3 text-sm text-red-700">{errMsg(remove.error)}</p>}
        </section>
      )}
    </div>
  )
}
