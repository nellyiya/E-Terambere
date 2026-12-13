import { useQuery } from '@tanstack/react-query'
import { Activity, Building2, Gauge, MapPin } from 'lucide-react'
import { dmy } from '../lib/period'
import { rwf } from '../services/costs'
import { dateText, listSites, type Project } from '../services/projectsApi'
import { badge, dot } from '../pages/Projects'
import ProjectFinancials from './ProjectFinancials'
import { num0 } from './ui/Card'
import { DetailItem, IconCircle, Panel, ProgressRow } from './OverviewUi'

const pct1 = (n: number) => Number((n ?? 0).toFixed(1))

export default function ProjectOverview({ p, base, search }: { p: Project; base: string; search: string }) {
  const sites = useQuery({ queryKey: ['sites', p.id], queryFn: () => listSites(p.id) })
  return (<div className="space-y-6">
    {/* SUMMARY: contract value + timeline */}
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-600">Contract value</p>
          <p className="tnum mt-1 break-words text-3xl font-bold text-brand">{rwf(p.contractValue)}</p>
        </div>
        <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${badge[p.status] ?? 'bg-slate-100 text-slate-600'}`}>
          <i className={`h-1.5 w-1.5 rounded-full ${dot[p.status] ?? 'bg-slate-400'}`} />{p.status}
        </span>
      </div>

      <div className="mt-5 grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-3">
        <div><p className="text-xs text-slate-500">Start</p><p className="tnum mt-1 text-sm font-semibold text-slate-900">{dateText(p.startDate)}</p></div>
        <div><p className="text-xs text-slate-500">Expected end</p><p className="tnum mt-1 text-sm font-semibold text-slate-900">{dateText(p.endDate)}</p></div>
        {p.durationDays ? <div><p className="text-xs text-slate-500">Planned duration</p><p className="tnum mt-1 text-sm font-semibold text-slate-900">{p.durationDays} days</p></div> : null}
      </div>
    </Panel>

    {/* FINANCIAL SUMMARY + COST BREAKDOWN */}
    <ProjectFinancials id={p.id} contract={Number(p.contractValue) || 0} base={base} search={search} />

    {/* PROGRESS + DETAILS */}
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <Panel title="Progress" icon={Gauge}>
        <div className="space-y-5">
          <ProgressRow label="Physical Progress" v={pct1(num0(p.progress))} />
          <ProgressRow label="Financial Progress" v={pct1(num0(p.financialProgress))} />
        </div>
      </Panel>
      <Panel title="Details" icon={Building2} className="lg:col-span-2">
        <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          <DetailItem label="Project type">{p.projectType}</DetailItem>
          <DetailItem label="Client">{p.client}</DetailItem>
          <DetailItem label="Consultant">{p.consultant}</DetailItem>
          <DetailItem label="Location"><span className="capitalize">{(p.location ?? '').toLowerCase()}</span></DetailItem>
          <div className="sm:col-span-2">
            <DetailItem label="Supervisors"><span className="capitalize">{p.supervisors.length ? p.supervisors.map(s => s.name.toLowerCase()).join(', ') : ''}</span></DetailItem>
          </div>
        </dl>
      </Panel>
    </div>

    {/* SITES */}
    {sites.data && <Panel title="Sites" icon={MapPin} aside={`${sites.data.length}`}>
      {sites.data.length === 0 ? <p className="text-sm text-slate-500">No sites yet.</p>
        : <ul className="divide-y divide-slate-100">{sites.data.map(s => (
            <li key={s.name} className="flex items-center justify-between gap-4 py-3 text-sm first:pt-0 last:pb-0">
              <span className="flex min-w-0 items-center gap-3"><IconCircle icon={Activity} size="sm" /><span className="truncate font-medium text-slate-900">{s.name}</span></span>
              <span className="shrink-0 text-xs text-slate-500">{s.reports} report{s.reports === 1 ? '' : 's'}{s.last_report ? ` · last ${dmy(s.last_report)}` : ''}</span>
            </li>))}</ul>}
    </Panel>}
  </div>)
}
