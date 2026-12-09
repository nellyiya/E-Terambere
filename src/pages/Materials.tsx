
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil, Trash2, X, Package } from 'lucide-react'
import { errMsg } from '../lib/api'
import { listProjects, type Project } from '../services/projectsApi'
import {
  createMaterialRegister,
  deleteMaterialRegister,
  getMaterialRegister,
  updateMaterialRegister,
  type MaterialRegister,
  type MaterialRegisterInput,
} from '../services/managementApi'

const input = 'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20'

const quantity = (value: number) =>
  value.toLocaleString('en-US', { maximumFractionDigits: 2 })

// Keep decimal values as strings so Rate and Amount are not rounded.
const decimalValue = (value: string | number | null | undefined) =>
  value === null || value === undefined || value === '' ? '0' : String(value)

const queryKey = (project: string) => ['material-register', project]

const emptyForm = {
  description: '',
  unit: '',
  opening_stock: '',
  rate: '0',
}

export default function Materials() {
  const qc = useQueryClient()
  const [selectedProject, setSelectedProject] = useState('')
  const [editing, setEditing] = useState<MaterialRegister | null>(null)
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [formError, setFormError] = useState('')

  const { data: projects = [], isLoading: projectsLoading } = useQuery({
    queryKey: ['projects', 'materials-selector'],
    queryFn: async () => {
      const first = await listProjects({
        search: '',
        status: '',
        page: 1,
        pageSize: 100,
      })

      let rows: Project[] = first.rows

      for (let page = 2; rows.length < first.total; page++) {
        const next = await listProjects({
          search: '',
          status: '',
          page,
          pageSize: 100,
        })

        if (!next.rows.length) break
        rows = rows.concat(next.rows)
      }

      return rows
    },
  })

  useEffect(() => {
    if (!selectedProject && projects.length) {
      setSelectedProject(projects[0].id)
    }
  }, [projects, selectedProject])

  const {
    data: materials = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKey(selectedProject),
    queryFn: () => getMaterialRegister(selectedProject),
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
      const payload: MaterialRegisterInput = {
        description: form.description.trim(),
        unit: form.unit.trim(),
        opening_stock: Number(form.opening_stock),
        rate: form.rate.trim() || '0',
      }

      return editing
        ? updateMaterialRegister(editing.id, payload)
        : createMaterialRegister(selectedProject, payload)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKey(selectedProject) })
      closeForm()
    },
    onError: e => setFormError(errMsg(e)),
  })

  const remove = useMutation({
    mutationFn: deleteMaterialRegister,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKey(selectedProject) })
    },
  })

  const startAdd = () => {
    setEditing(null)
    setForm(emptyForm)
    setFormError('')
    setIsFormOpen(true)
  }

  const startEdit = (item: MaterialRegister) => {
    setEditing(item)

    setForm({
      description: item.description,
      unit: item.unit,
      opening_stock: String(item.opening_stock),
      rate: decimalValue(item.rate),
    })

    setFormError('')
    setIsFormOpen(true)
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setFormError('')

    if (!selectedProject) {
      return setFormError('Select a project first.')
    }

    if (!form.description.trim() || !form.unit.trim()) {
      return setFormError('Complete the material description and unit.')
    }

    if (
      !Number.isFinite(Number(form.opening_stock)) ||
      Number(form.opening_stock) < 0
    ) {
      return setFormError('Opening stock must be zero or greater.')
    }

    if (
      !form.rate.trim() ||
      !Number.isFinite(Number(form.rate)) ||
      Number(form.rate) < 0
    ) {
      return setFormError('Rate must be a valid number that is zero or greater.')
    }

    save.mutate()
  }

  const totalClosing = materials.reduce(
    (sum, item) => sum + item.closing_stock,
    0,
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand/10 text-brand">
            <Package size={22} />
          </span>

          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Materials
            </h1>
            <p className="text-sm text-slate-500">
              Manage project material stock and usage.
            </p>
          </div>
        </div>

        <button
          onClick={startAdd}
          disabled={!selectedProject}
          className="inline-flex items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
        >
          <Plus size={17} /> Add material
        </button>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <label className="block text-sm font-medium text-slate-700">
          Select project

          <select
            className={input}
            value={selectedProject}
            onChange={e => {
              setSelectedProject(e.target.value)
              closeForm()
            }}
            disabled={projectsLoading || projects.length === 0}
          >
            {projects.length === 0 && (
              <option value="">No projects available</option>
            )}

            {projects.map(project => (
              <option key={project.id} value={project.id}>
                {project.id} - {project.name}
              </option>
            ))}
          </select>
        </label>

        <p className="mt-2 text-xs text-slate-500">
          Stock In and Used are taken from Approved daily reports only.
        </p>
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Registered materials</p>
          <p className="mt-1 text-2xl font-semibold">{materials.length}</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Combined closing stock</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            {quantity(totalClosing)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Across different units
          </p>
        </div>
      </div>

      {isFormOpen && (
        <form
          onSubmit={submit}
          className="rounded-2xl border border-slate-200 bg-white p-6"
        >
          <div className="mb-5 flex items-center justify-between">
            <h2 className="font-semibold">
              {editing ? 'Edit material' : 'Add material'}
            </h2>

            <button
              type="button"
              onClick={closeForm}
              className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              aria-label="Close form"
            >
              <X size={19} />
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-sm">
              Material Description
              <input
                className={input}
                value={form.description}
                onChange={e =>
                  setForm(v => ({ ...v, description: e.target.value }))
                }
                placeholder="e.g. Cement"
                maxLength={160}
              />
            </label>

            <label className="block text-sm">
              Unit
              <input
                className={input}
                value={form.unit}
                onChange={e =>
                  setForm(v => ({ ...v, unit: e.target.value }))
                }
                placeholder="e.g. bags, m3, kg"
                maxLength={20}
              />
            </label>

            <label className="block text-sm">
              Opening Stock
              <input
                className={input}
                type="number"
                min="0"
                step="any"
                value={form.opening_stock}
                onChange={e =>
                  setForm(v => ({ ...v, opening_stock: e.target.value }))
                }
                placeholder="Enter opening stock"
              />
            </label>

            <label className="block text-sm">
              Rate (RWF)
              <input
                className={input}
                type="number"
                min="0"
                step="any"
                value={form.rate}
                onChange={e =>
                  setForm(v => ({ ...v, rate: e.target.value }))
                }
                placeholder="Enter rate per unit"
              />
            </label>
          </div>

          <p className="mt-3 text-xs text-slate-500">
            Stock In, Balance, Used and Closing Stock are calculated from
            approved report entries. Amount is calculated automatically as
            Used × Rate.
          </p>

          {formError && (
            <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {formError}
            </p>
          )}

          <div className="mt-5 flex items-center gap-3">
            <button
              disabled={save.isPending}
              className="rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-white disabled:opacity-60"
            >
              {save.isPending
                ? 'Saving...'
                : editing
                  ? 'Save changes'
                  : 'Add material'}
            </button>

            <button
              type="button"
              onClick={closeForm}
              className="rounded-full border border-slate-200 px-5 py-2.5 text-sm hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          Could not load materials. {errMsg(error)}{' '}
          <button onClick={() => refetch()} className="underline">
            Try again
          </button>
        </div>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="font-semibold">Material stock register</h2>
          </div>

          {isLoading ? (
            <p className="p-6 text-sm text-slate-500">
              Loading materials...
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">No.</th>
                    <th className="px-5 py-3 font-medium">
                      Material Description
                    </th>
                    <th className="px-5 py-3 font-medium">Unit</th>
                    <th className="px-5 py-3 text-right font-medium">
                      Opening Stock
                    </th>
                    <th className="px-5 py-3 text-right font-medium">
                      Stock In
                    </th>
                    <th className="px-5 py-3 text-right font-medium">
                      Balance
                    </th>
                    <th className="px-5 py-3 text-right font-medium">
                      Used
                    </th>
                    <th className="px-5 py-3 text-right font-medium">
                      Closing Stock
                    </th>
                    <th className="px-5 py-3 text-right font-medium">
                      Rate (RWF)
                    </th>
                    <th className="px-5 py-3 text-right font-medium">
                      Amount (RWF)
                    </th>
                    <th className="px-5 py-3 text-right font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {materials.map((item, index) => (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-4 text-slate-500">
                        {index + 1}
                      </td>

                      <td className="px-5 py-4 font-medium text-slate-800">
                        {item.description}
                      </td>

                      <td className="px-5 py-4">{item.unit}</td>

                      <td className="px-5 py-4 text-right tabular-nums">
                        {quantity(item.opening_stock)}
                      </td>

                      <td className="px-5 py-4 text-right tabular-nums">
                        {quantity(item.stock_in)}
                      </td>

                      <td className="px-5 py-4 text-right tabular-nums">
                        {quantity(item.balance)}
                      </td>

                      <td className="px-5 py-4 text-right tabular-nums">
                        {quantity(item.used)}
                      </td>

                      <td
                        className={`px-5 py-4 text-right font-semibold tabular-nums ${
                          item.closing_stock < 0 ? 'text-red-600' : ''
                        }`}
                      >
                        {quantity(item.closing_stock)}
                      </td>

                      <td className="px-5 py-4 text-right tabular-nums whitespace-nowrap">
                        {decimalValue(item.rate)}
                      </td>

                      <td className="px-5 py-4 text-right font-medium tabular-nums whitespace-nowrap">
                        {decimalValue(item.amount)}
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => startEdit(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs hover:bg-slate-100"
                          >
                            <Pencil size={13} /> Edit
                          </button>

                          <button
                            disabled={remove.isPending}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Delete ${item.description}?`,
                                )
                              ) {
                                remove.mutate(item.id)
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                          >
                            <Trash2 size={13} /> Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}

                  {materials.length === 0 && (
                    <tr>
                      <td
                        colSpan={11}
                        className="px-5 py-8 text-center text-slate-500"
                      >
                        No materials registered for this project yet. Add the
                        first material above.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {remove.error && (
            <p className="border-t border-red-100 bg-red-50 px-5 py-3 text-sm text-red-700">
              {errMsg(remove.error)}
            </p>
          )}
        </section>
      )}
    </div>
  )
}
