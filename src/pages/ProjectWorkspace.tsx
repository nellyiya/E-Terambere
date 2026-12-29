import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { NavLink, useLocation, useNavigate, useParams } from 'react-router-dom'
import { FolderKanban } from 'lucide-react'
import AddProjectDialog from '../components/AddProjectDialog'
import ConfirmDialog from '../components/ConfirmDialog'
import ProjectInvoices from '../components/ProjectInvoices'
import ProjectBoq from '../components/ProjectBoq'
import ProjectOverview from '../components/ProjectOverview'
import ProjectOtherCosts from '../components/ProjectOtherCosts'
import ProjectProgress from '../components/ProjectProgress'
import ProjectReports from '../components/ProjectReports'
import { ProjectEquipment, ProjectLabour, ProjectMaterials } from '../components/ProjectSections'
import ProjectSubcontractors from '../components/ProjectSubcontractors'
import { errMsg } from '../lib/api'
import { deleteProject, getProject, projectChangedKeys } from '../services/projectsApi'
import { dot } from './Projects'
const mgmtTabs: [string, string][] = [['overview', 'Overview'], ['daily-reports', 'Daily Reports'], ['boq', 'BOQ'], ['equipment', 'Equipment'], ['casual-labour', 'Casual Labour'], ['material-costs', 'Material Costs'], ['other-costs', 'Other Costs'], ['subcontractors', 'Subcontractors'], ['invoices', 'Invoices']]
export default function ProjectWorkspace() {
  const { projectId = '', tab = 'overview' } = useParams(), { search, pathname } = useLocation()
  const base = pathname.startsWith('/project-management') ? `/project-management/${projectId}` : `/projects/${projectId}`
  const qc = useQueryClient(), nav = useNavigate(), [editing, setEditing] = useState(false), [deleting, setDeleting] = useState(false)
  const { data: p, isLoading, error, refetch } = useQuery({ queryKey: ['project', projectId], queryFn: () => getProject(projectId) })
  const backTo = pathname.startsWith('/project-management') ? '/project-management' : '/projects'
  const del = useMutation({ mutationFn: () => deleteProject(projectId), onSuccess: () => { qc.removeQueries({ queryKey: ['project', projectId] }); projectChangedKeys.forEach(k => qc.invalidateQueries({ queryKey: [k] })); nav(backTo) } })
  if (isLoading) return <p className="text-sm text-slate-500">Loading project…</p>
  if (error || !p) return <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">{errMsg(error ?? new Error('not found'))} <button onClick={() => refetch()} className="underline">Try again</button></div>
  const isMgmt = pathname.startsWith('/project-management')
  const tabs = isMgmt ? mgmtTabs : [['progress', 'Progress'] as [string, string]]
  const body = ({ 'daily-reports': isMgmt ? <ProjectReports id={p.id} /> : undefined, boq: isMgmt ? <ProjectBoq id={p.id} /> : undefined, equipment: isMgmt ? <ProjectEquipment id={p.id} /> : undefined, 'casual-labour': isMgmt ? <ProjectLabour id={p.id} /> : undefined, 'material-costs': isMgmt ? <ProjectMaterials id={p.id} /> : undefined,
    'other-costs': isMgmt ? <ProjectOtherCosts id={p.id} /> : undefined, subcontractors: isMgmt ? <ProjectSubcontractors id={p.id} /> : undefined, invoices: isMgmt ? <ProjectInvoices id={p.id} /> : undefined, progress: <ProjectProgress id={p.id} /> }[tab] ?? <ProjectOverview p={p} base={base} search={search} />)
  return (<div className="space-y-6">
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-slate-100 text-brand"><FolderKanban size={20} /></span>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold capitalize leading-snug">{p.name.toLowerCase()}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-500">
              <span className="inline-flex items-center gap-1.5 text-slate-600"><i className={`h-2 w-2 rounded-full ${dot[p.status] ?? 'bg-slate-400'}`} />{p.status}</span>
              <span aria-hidden>·</span><span className="capitalize">{(p.location ?? '').toLowerCase() || '–'}</span>
              <span aria-hidden>·</span><span>{p.id}</span>
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setEditing(true)} className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-sm transition hover:border-brand hover:text-brand">Edit project</button>
          <button onClick={() => { del.reset(); setDeleting(true) }} className="rounded-md border border-red-200 bg-white px-3.5 py-1.5 text-sm text-red-700 transition hover:bg-red-50">Delete project</button>
        </div>
      </div>
      {tabs.length > 0 && <div className="mt-5 flex gap-6 overflow-x-auto overflow-y-hidden border-b border-slate-200">{tabs.map(([s, l]) => <NavLink key={s} to={`${base}/${s}${search}`} className={({ isActive }) => `-mb-px whitespace-nowrap border-b-2 pb-3 text-sm transition ${isActive ? 'border-brand font-medium text-brand' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>{l}</NavLink>)}</div>}
    </div>
    {body}
    {editing && <AddProjectDialog project={p} onClose={() => setEditing(false)} />}
    {deleting && <ConfirmDialog danger title={`Delete ${p.name}?`} confirmLabel="Yes, delete project" busy={del.isPending} error={del.error ? errMsg(del.error) : undefined} onConfirm={() => del.mutate()} onCancel={() => setDeleting(false)}>This removes the project and cannot be undone. Projects that already have reports can't be deleted.</ConfirmDialog>}</div>)
}