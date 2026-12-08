import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Wallet, Plus, Pencil, X, Trash2 } from 'lucide-react'
import { errMsg } from '../lib/api'
import {
  createProjectLaborCategory,
  deleteProjectLaborCategory,
  getProjectLaborCategories,
  updateProjectLaborCategory,
  type ProjectLaborCategory,
  type ProjectLaborCategoryInput,
} from '../services/wages'
import { listProjects, type Project } from '../services/projectsApi'

const input = 'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20'
const money = (value: number) => `${value.toLocaleString('en-US')} RWF`
const queryKey = (project: string) => ['project-labor-categories', project]

export default function Labor() {
  const qc = useQueryClient()
  const [selectedProject, setSelectedProject] = useState('')
  const [editing, setEditing] = useState<ProjectLaborCategory | null>(null)
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [form, setForm] = useState({ name: '', daily_wage: '', is_active: true })
  const [formError, setFormError] = useState('')

  const { data: projects = [], isLoading: projectsLoading } = useQuery({
    queryKey: ['projects', 'labor-selector'],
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
    if (!selectedProject && projects.length) {
      setSelectedProject(projects[0].id)
    }
  }, [projects, selectedProject])

  const {
    data: categories = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKey(selectedProject),
    queryFn: () => getProjectLaborCategories(selectedProject),
    enabled: !!selectedProject,
  })

  const closeForm = () => {
    setEditing(null)
    setIsFormOpen(false)
    setForm({ name: '', daily_wage: '', is_active: true })
    setFormError('')
  }

  const save = useMutation({
    mutationFn: async () => {
      const payload: ProjectLaborCategoryInput = {
        name: form.name.trim(),
        daily_wage: Number(form.daily_wage),
        is_active: form.is_active,
      }
      return editing
        ? updateProjectLaborCategory(selectedProject, editing.id, payload)
        : createProjectLaborCategory(selectedProject, payload)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKey(selectedProject) })
      closeForm()
    },
    onError: (e) => setFormError(errMsg(e)),
  })

  const toggleActive = useMutation({
    mutationFn: (category: ProjectLaborCategory) =>
      updateProjectLaborCategory(selectedProject, category.id, {
        name: category.name,
        daily_wage: category.daily_wage,
        is_active: !category.is_active,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKey(selectedProject) }),
  })

  const remove = useMutation({
    mutationFn: (categoryId: number) =>
      deleteProjectLaborCategory(selectedProject, categoryId),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKey(selectedProject) }),
  })

  const startAdd = () => {
    setEditing(null)
    setForm({ name: '', daily_wage: '', is_active: true })
    setFormError('')
    setIsFormOpen(true)
  }

  const startEdit = (category: ProjectLaborCategory) => {
    setEditing(category)
    setForm({
      name: category.name,
      daily_wage: String(category.daily_wage),
      is_active: category.is_active,
    })
    setFormError('')
    setIsFormOpen(true)
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setFormError('')
    if (!selectedProject) {
      setFormError('Select a project first.')
      return
    }
    if (!form.name.trim()) {
      setFormError('Enter a category name.')
      return
    }
    const wage = Number(form.daily_wage)
    if (!Number.isSafeInteger(wage) || wage <= 0 || wage > 10_000_000) {
      setFormError('Enter a valid daily labor rate greater than zero.')
      return
    }
    save.mutate()
  }

  const activeCount = categories.filter(category => category.is_active).length

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand/10 text-brand">
            <Wallet size={22} />
          </span>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Labor</h1>
            <p className="text-sm text-slate-500">Manage labor categories and daily rates for each project.</p>
          </div>
        </div>
        <button
          onClick={startAdd}
          disabled={!selectedProject}
          className="inline-flex items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
        >
          <Plus size={17} /> Add category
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
            {projects.length === 0 && <option value="">No projects available</option>}
            {projects.map(project => (
              <option key={project.id} value={project.id}>
                {project.id} ? {project.name}
              </option>
            ))}
          </select>
        </label>
        <p className="mt-2 text-xs text-slate-500">
          Categories and rates are independent for each project. Changes here do not affect other projects.
        </p>
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Total categories</p>
          <p className="mt-1 text-2xl font-semibold">{categories.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Active categories</p>
          <p className="mt-1 text-2xl font-semibold">{activeCount}</p>
        </div>
      </div>

      {isFormOpen && (
        <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="mb-5 flex items-center justify-between">
            <h2 className="font-semibold">{editing ? 'Edit labor category' : 'Add labor category'}</h2>
            <button type="button" onClick={closeForm} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100" aria-label="Close form">
              <X size={19} />
            </button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">Category name
              <input
                className={input}
                value={form.name}
                onChange={e => setForm(v => ({ ...v, name: e.target.value }))}
                placeholder="e.g. Helpers"
                maxLength={100}
              />
            </label>
            <label className="block text-sm">Daily labor rate (RWF)
              <input
                className={input}
                type="number"
                min="1"
                max="10000000"
                step="1"
                value={form.daily_wage}
                onChange={e => setForm(v => ({ ...v, daily_wage: e.target.value }))}
                placeholder="e.g. 3000"
              />
            </label>
          </div>
          {formError && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{formError}</p>}
          <div className="mt-5 flex items-center gap-3">
            <button disabled={save.isPending} className="rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-white disabled:opacity-60">
              {save.isPending ? 'Saving...' : editing ? 'Save changes' : 'Add category'}
            </button>
            <button type="button" onClick={closeForm} className="rounded-full border border-slate-200 px-5 py-2.5 text-sm hover:bg-slate-50">
              Cancel
            </button>
          </div>
        </form>
      )}

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          Could not load labor categories. {errMsg(error)} <button onClick={() => refetch()} className="underline">Try again</button>
        </div>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="font-semibold">Casual-worker categories</h2>
            <p className="mt-1 text-sm text-slate-500">Rates are recorded per person, per working day.</p>
          </div>
          {isLoading ? (
            <p className="p-6 text-sm text-slate-500">Loading labor categories...</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">Category</th>
                    <th className="px-5 py-3 font-medium">Daily rate</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {categories.map(category => (
                    <tr key={category.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-4 font-medium text-slate-800">{category.name}</td>
                      <td className="px-5 py-4 tabular-nums">{money(category.daily_wage)}</td>
                      <td className="px-5 py-4">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${category.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                          {category.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => startEdit(category)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs hover:bg-slate-100"
                          >
                            <Pencil size={13} /> Edit
                          </button>
                          <button
                            disabled={toggleActive.isPending}
                            onClick={() => {
                              const action = category.is_active ? 'Deactivate' : 'Reactivate'
                              if (window.confirm(`${action} ${category.name}?`)) toggleActive.mutate(category)
                            }}
                            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs hover:bg-slate-100 disabled:opacity-50"
                          >
                            {category.is_active ? 'Deactivate' : 'Reactivate'}
                          </button>
                          {!category.is_used && (
                            <button
                              disabled={remove.isPending}
                              onClick={() => {
                                if (window.confirm(`Permanently delete ${category.name} from this project?`)) {
                                  remove.mutate(category.id)
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                            >
                              <Trash2 size={13} /> Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {categories.length === 0 && (
                    <tr><td colSpan={4} className="px-5 py-8 text-center text-slate-500">No labor categories for this project yet. Add the first category above.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          {toggleActive.error && <p className="border-t border-red-100 bg-red-50 px-5 py-3 text-sm text-red-700">{errMsg(toggleActive.error)}</p>}
          {remove.error && <p className="border-t border-red-100 bg-red-50 px-5 py-3 text-sm text-red-700">{errMsg(remove.error)}</p>}
        </section>
      )}
    </div>
  )
}
