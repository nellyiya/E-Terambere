import { rwf } from '../services/costs'
import { dmy } from '../lib/period'

// Extra-compact "Contract value" card: black amount, small text, minimal height.
export default function ContractCard({
  contract,
  start,
  end,
  days,
  status = 'Active',
}: {
  contract: number
  start: string | null
  end: string | null
  days: number | null
  status?: string
}) {
  const item = (label: string, value: string | null) => (
    <div className="min-w-0">
      <dt className="text-[11px] leading-none text-slate-500">{label}</dt>
      <dd className="mt-1 text-sm font-medium leading-none text-slate-900">{value || <span className="text-slate-400">-</span>}</dd>
    </div>
  )

  return (
    <section className="card-shadow rounded-2xl border border-slate-200 bg-white px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-baseline gap-2">
          <p className="text-xs font-medium text-slate-600">Contract value</p>
          <p className="tnum text-xl font-bold leading-tight text-slate-900">{rwf(contract)}</p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand/10 px-2.5 py-0.5 text-xs font-medium text-brand">
          <i className="h-1.5 w-1.5 rounded-full bg-brand" />
          {status}
        </span>
      </div>

      <dl className="mt-2 grid grid-cols-3 gap-3 border-t border-slate-100 pt-2">
        {item('Start', start ? dmy(start) : null)}
        {item('Expected end', end ? dmy(end) : null)}
        {item('Planned duration', days != null ? `${days} days` : null)}
      </dl>
    </section>
  )
}
