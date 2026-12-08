import { useQuery } from '@tanstack/react-query'
import { dmy } from '../lib/period'
import { rwf } from '../services/costs'
import { dateText, listSites, type Project } from '../services/projectsApi'
import { dot } from '../pages/Projects'
import ProjectFinancials from './ProjectFinancials'
import { Bar, Card, Detail, num0 } from './ui/Card'

export default function ProjectOverview({ p, base, search }: { p: Project; base: string; search: string }) {
  const sites = useQuery({ queryKey: ['sites', p.id], queryFn: () => listSites(p.id) })
  return (<div className="space-y-4">
    {/* SUMMARY: contract value + timeline */}
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs text-slate-500">Contract value</p>
          <p className="mt-1 break-words text-xl font-semibold tnum text-[#1c2e4e]">{rwf(p.contractValue)}</p>
        </div>
        <span className="inline-flex items-center gap-2 text-sm text-slate-600"><i className={`h-2 w-2 rounded-full ${dot[p.status] ?? 'bg-slate-400'}`} />{p.status}</span>
      </div>

      <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="flex flex-wrap justify-between gap-4 text-xs text-slate-500">
          <span>Start <span className="tnum ml-1 text-sm text-[#1c2e4e]">{dateText(p.startDate)}</span></span>
          <span>Expected end <span className="tnum ml-1 text-sm text-[#1c2e4e]">{dateText(p.endDate)}</span></span>
          {p.durationDays ? <span>Planned duration <span className="tnum ml-1 text-sm text-[#1c2e4e]">{p.durationDays} days</span></span> : null}
        </div>
      </div>
    </section>

    {/* FINANCIAL SUMMARY + COST BREAKDOWN */}
    <ProjectFinancials id={p.id} contract={Number(p.contractValue) || 0} base={base} search={search} />

    {/* PROGRESS + DETAILS */}
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Card title="Progress">
        <div className="space-y-5">
          <Bar label="Physical Progress" v={num0(p.progress)} />
          <Bar label="Financial Progress" v={num0(p.financialProgress)} />
        </div>
      </Card>
      <Card title="Details" className="lg:col-span-2">
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
          <Detail label="Project type">{p.projectType}</Detail>
          <Detail label="Client">{p.client}</Detail>
          <Detail label="Consultant">{p.consultant}</Detail>
          <Detail label="Location"><span className="capitalize">{(p.location ?? '').toLowerCase()}</span></Detail>
          <div className="sm:col-span-2">
            <Detail label="Supervisors"><span className="capitalize">{p.supervisors.length ? p.supervisors.map(s => s.name.toLowerCase()).join(', ') : ''}</span></Detail>
          </div>
        </dl>
      </Card>
    </div>

    {/* SITES */}
    {sites.data && <Card title="Sites" aside={`${sites.data.length}`}>
      {sites.data.length === 0 ? <p className="text-sm text-slate-500">No sites yet.</p>
        : <ul className="divide-y divide-slate-100">{sites.data.map(s => (
            <li key={s.name} className="flex items-center justify-between gap-4 py-2.5 text-sm first:pt-0 last:pb-0">
              <span className="text-[#1c2e4e]">{s.name}</span>
              <span className="text-xs text-slate-500">{s.reports} report{s.reports === 1 ? '' : 's'}{s.last_report ? ` · last ${dmy(s.last_report)}` : ''}</span>
            </li>))}</ul>}
    </Card>}
  </div>)
}
