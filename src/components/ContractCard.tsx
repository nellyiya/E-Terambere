import { DetailItem } from './OverviewUi'
import { rwf } from '../services/costs'
import { dmy } from '../lib/period'

// Compact "Contract value" card: black amount, smaller text, tighter padding.
// Replace the old contract card on the Overview page with this component.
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
  return (
    <section className="card-shadow rounded-3xl border border-slate-200 bg-white px-5 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-600">Contract value</p>
          <p className="tnum mt-1 text-2xl font-bold text-slate-900">{rwf(contract)}</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-brand/10 px-3 py-1 text-xs font-medium text-brand">
          <i className="h-1.5 w-1.5 rounded-full bg-brand" />
          {status}
        </span>
      </div>

      <dl className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3">
        <DetailItem label="Start">{start ? dmy(start) : null}</DetailItem>
        <DetailItem label="Expected end">{end ? dmy(end) : null}</DetailItem>
        <DetailItem label="Planned duration">{days != null ? `${days} days` : null}</DetailItem>
      </dl>
    </section>
  )
}
