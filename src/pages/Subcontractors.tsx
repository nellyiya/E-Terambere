import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import ProjectSubcontractors from '../components/ProjectSubcontractors'
import { listProjects } from '../services/projectsApi'
import { errMsg } from '../lib/api'

export default function Subcontractors() {
  const [project, setProject] = useState('all')

  const q = useQuery({
    queryKey: ['projects', 'all-for-subcontractors'],
    queryFn: async () => {
      const first = await listProjects({ search: '', status: '', page: 1, pageSize: 12 })
      const rows = [...first.rows]
      const pages = Math.ceil(first.total / 12)

      for (let page = 2; page <= pages; page++) {
        const next = await listProjects({ search: '', status: '', page, pageSize: 12 })
        rows.push(...next.rows)
      }

      return rows
    },
  })

  if (q.isLoading) return <p className="text-sm text-slate-500">Loading projects...</p>
  if (q.error) return <p className="text-sm text-red-700">{errMsg(q.error)}</p>

  const projects = q.data ?? []
  const shown = project === 'all' ? projects : projects.filter(p => p.id === project)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Subcontractors</h1>
        <p className="mt-1 text-sm text-slate-500">Manage each subcontractor and their cost records separately by project.</p>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <label className="text-sm font-medium text-slate-600" htmlFor="subcontractor-project">Project</label>
        <select
          id="subcontractor-project"
          value={project}
          onChange={e => setProject(e.target.value)}
          className="min-w-64 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
        >
          <option value="all">All Projects</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <span className="text-xs text-slate-500">{shown.length} project(s)</span>
      </div>

      {shown.length ? shown.map(p => (
        <section key={p.id} className="space-y-3">
          <div className="border-l-4 border-brand pl-3">
            <h2 className="font-semibold">{p.name}</h2>
            <p className="text-xs text-slate-500">{p.id} · {p.location}</p>
          </div>
          <ProjectSubcontractors id={p.id} />
        </section>
      )) : (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          No projects found.
        </div>
      )}
    </div>
  )
}