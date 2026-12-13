import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowRight, Coins, Percent, Receipt, TrendingUp, Wallet, PieChart } from 'lucide-react'
import { costOfSales, grossMargin, grossProfit, share, type CostTotals } from '../lib/finance'
import { api } from '../lib/api'
import { dmy } from '../lib/period'
import { rwf } from '../services/costs'
import { periodReady, type Period, type PeriodKey } from '../services/managementApi'
import { MiniBar, Metric, Panel } from './OverviewUi'

const ROWS: [keyof CostTotals, string, string][] = [
  ['equipment', 'Equipment', 'equipment'],
  ['labour', 'Casual Labour', 'casual-labour'],
  ['materials', 'Material Costs', 'material-costs'],
  ['other', 'Other Costs', 'other-costs'],
  ['subcontractors', 'Subcontractors (recorded costs)', 'subcontractors'],
]

const PERIODS: [PeriodKey, string][] = [
  ['all', 'All time'],
  ['this_week', 'This week'],
  ['this_month', 'This month'],
  ['last_month', 'Last month'],
  ['last_2_months', 'Last 2 months'],
  ['custom', 'Custom dates'],
]

type Category = 'all' | keyof CostTotals

const field =
  'rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20'

interface FinanceData {
  costs: CostTotals
  earned: number
  period: { key: PeriodKey; from: string | null; to: string | null }
}

// Same endpoint as before; the date range is optional (no dates = all time).
const loadFinance = async (id: string, p: Period): Promise<FinanceData> => {
  const { data } = await api.get(`/finance/projects/${id}`, {
    params: {
      period: p.key,
      date_from: p.key === 'custom' ? p.from : undefined,
      date_to: p.key === 'custom' ? p.to : undefined,
    },
  })
  const costs: CostTotals = { equipment: 0, labour: 0, materials: 0, other: 0, subcontractors: 0 }
  for (const r of data.breakdown as { category: string; amount: number }[]) {
    if (r.category in costs) costs[r.category as keyof CostTotals] = Number(r.amount) || 0
  }
  return { costs, earned: Number(data.earned) || 0, period: data.period }
}

export default function ProjectFinancials({
  id,
  contract,
  base,
  search,
}: {
  id: string
  contract: number
  base: string
  search: string
}) {
  const [period, setPeriod] = useState<Period>({ key: 'all', from: '', to: '' })
  const [category, setCategory] = useState<Category>('all')

  const ready = periodReady(period)
  const { data, isLoading, error } = useQuery({
    queryKey: ['finance', 'overview', id, period.key, period.from, period.to],
    queryFn: () => loadFinance(id, period),
    enabled: ready,
    placeholderData: keepPreviousData,
  })

  const filtered = period.key !== 'all' || category !== 'all'
  const reset = () => {
    setPeriod({ key: 'all', from: '', to: '' })
    setCategory('all')
  }

  const catLabel = ROWS.find(r => r[0] === category)?.[1].replace(' (recorded costs)', '')
  const rangeText = !ready
    ? 'Choose both a start date and an end date'
    : data?.period.from && data.period.to
      ? `${dmy(data.period.from)} to ${dmy(data.period.to)}`
      : 'All dates'

  const filterBar = (
    <div className="card-shadow rounded-3xl border border-slate-200 bg-white px-5 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Period" className="flex max-w-full gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1">
          {PERIODS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={period.key === k}
              onClick={() => setPeriod({ ...period, key: k })}
              className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition ${period.key === k ? 'bg-white font-medium text-brand shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {period.key === 'custom' && (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <input type="date" aria-label="From date" value={period.from} max={period.to || undefined}
              onChange={e => setPeriod({ ...period, from: e.target.value })} className={field} />
            <span>to</span>
            <input type="date" aria-label="To date" value={period.to} min={period.from || undefined}
              onChange={e => setPeriod({ ...period, to: e.target.value })} className={field} />
          </div>
        )}

        <select
          aria-label="Cost category"
          value={category}
          onChange={e => setCategory(e.target.value as Category)}
          className={`${field} sm:ml-auto`}
        >
          <option value="all">All cost categories</option>
          {ROWS.map(([k, label]) => <option key={k} value={k}>{label.replace(' (recorded costs)', '')}</option>)}
        </select>

        {filtered && (
          <button type="button" onClick={reset} className="text-sm font-medium text-brand hover:underline">
            Reset
          </button>
        )}
      </div>

      {(filtered || !ready) && (
        <p className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <i className="h-1.5 w-1.5 rounded-full bg-brand" />
          <span>Showing <span className="font-medium text-[#1c2e4e]">{rangeText}</span>{category !== 'all' ? <> &middot; <span className="font-medium text-[#1c2e4e]">{catLabel}</span> only</> : null}</span>
        </p>
      )}
    </div>
  )

  if (isLoading)
    return <Panel title="Financial overview" icon={PieChart}><p className="text-sm text-slate-500">Loading...</p></Panel>

  if (error)
    return <div className="space-y-4">{filterBar}<Panel title="Financial overview" icon={PieChart}><p className="text-sm text-red-700">Could not load cost totals.</p></Panel></div>

  if (!data)
    return <div className="space-y-4">{filterBar}<Panel title="Financial overview" icon={PieChart}><p className="text-sm text-slate-500">{ready ? 'Cost totals are not connected yet.' : 'Pick the dates to see the totals.'}</p></Panel></div>

  const rows = category === 'all' ? ROWS : ROWS.filter(r => r[0] === category)
  const cost = category === 'all' ? costOfSales(data.costs) : data.costs[category]
  // Turnover has no cost category, so profit and margin only make sense for all categories.
  const showProfit = category === 'all'
  const turnover = data.earned
  const profit = grossProfit(turnover, cost)
  const margin = grossMargin(turnover, profit)
  const tone = profit < 0 ? 'text-red-700' : 'text-emerald-700'

  return (
    <div className="space-y-4">
      {filterBar}

      <div className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${showProfit ? 'lg:grid-cols-3 2xl:grid-cols-5' : ''}`}>
        <Metric tint={0} icon={Wallet} label="Contract value" value={rwf(contract)} />
        <Metric tint={1} icon={Receipt} label={showProfit ? 'Total cost of sales' : `${catLabel} cost`} value={rwf(cost)} />
        {showProfit && <Metric tint={2} icon={TrendingUp} label="Turnover (Revenue Earned)" value={rwf(turnover)} />}
        {showProfit && <Metric tint={3} icon={Coins} label={profit < 0 ? 'Gross loss' : 'Gross profit'} value={rwf(Math.abs(profit))} tone={tone} />}
        {showProfit && <Metric tint={4} icon={Percent} label="Gross profit margin" value={`${margin.toFixed(1)}%`} tone={tone} />}
      </div>

      <Panel title="Cost breakdown" icon={Receipt} aside="Share of total cost of sales">
        <table className="w-full">
          <tbody>
            {rows.map(([k, label, tab]) => (
              <tr key={k} className="border-b border-slate-100 last:border-0">
                <td className="py-3 pr-3 text-sm text-slate-700">{label}</td>
                <td className="tnum py-3 pr-3 text-right text-sm font-semibold text-slate-900">
                  {rwf(data.costs[k])}
                </td>
                <td className="hidden w-56 py-3 pr-3 sm:table-cell">
                  <MiniBar label={label} v={Math.round(share(data.costs[k], cost))} />
                </td>
                <td className="w-8 py-3 text-right">
                  <Link
                    to={`${base}/${tab}${search}`}
                    aria-label={`Open ${label}`}
                    className="text-slate-400 hover:text-brand"
                  >
                    <ArrowRight size={16} />
                  </Link>
                </td>
              </tr>
            ))}
            {showProfit && (
              <tr>
                <td className="pt-3 text-sm font-semibold text-[#1c2e4e]">Total cost of sales</td>
                <td className="tnum pt-3 text-right text-sm font-semibold text-[#1c2e4e]">
                  {rwf(cost)}
                </td>
                <td className="hidden sm:table-cell" />
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </Panel>
    </div>
  )
}
