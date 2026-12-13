import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { costOfSales, grossMargin, grossProfit, share, type CostTotals } from '../lib/finance'
import { api } from '../lib/api'
import { dmy } from '../lib/period'
import { rwf } from '../services/costs'
import { periodReady, type Period, type PeriodKey } from '../services/managementApi'
import { Bar, Card, Stat } from './ui/Card'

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
  'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20'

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

  const filterBar = (
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <label className="text-xs text-slate-500">
        <span className="mb-1 block">Period</span>
        <select
          aria-label="Period"
          value={period.key}
          onChange={e => setPeriod({ ...period, key: e.target.value as PeriodKey })}
          className={field}
        >
          {PERIODS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </label>

      {period.key === 'custom' && (
        <>
          <label className="text-xs text-slate-500">
            <span className="mb-1 block">From</span>
            <input type="date" aria-label="From date" value={period.from} max={period.to || undefined}
              onChange={e => setPeriod({ ...period, from: e.target.value })} className={field} />
          </label>
          <label className="text-xs text-slate-500">
            <span className="mb-1 block">To</span>
            <input type="date" aria-label="To date" value={period.to} min={period.from || undefined}
              onChange={e => setPeriod({ ...period, to: e.target.value })} className={field} />
          </label>
        </>
      )}

      <label className="text-xs text-slate-500">
        <span className="mb-1 block">Cost category</span>
        <select
          aria-label="Cost category"
          value={category}
          onChange={e => setCategory(e.target.value as Category)}
          className={field}
        >
          <option value="all">All categories</option>
          {ROWS.map(([k, label]) => <option key={k} value={k}>{label.replace(' (recorded costs)', '')}</option>)}
        </select>
      </label>

      {filtered && (
        <button onClick={reset} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 hover:bg-slate-50">
          Reset
        </button>
      )}

      <p className="ml-auto text-xs text-slate-500">
        {!ready
          ? 'Choose both a start date and an end date.'
          : data?.period.from && data.period.to
            ? `Showing ${dmy(data.period.from)} to ${dmy(data.period.to)}`
            : 'Showing all dates'}
        {category !== 'all' ? ` - ${ROWS.find(r => r[0] === category)?.[1].replace(' (recorded costs)', '')} only` : ''}
      </p>
    </div>
  )

  if (isLoading)
    return <Card title="Financial overview"><p className="text-sm text-slate-500">Loading...</p></Card>

  if (error)
    return <div className="space-y-4">{filterBar}<Card title="Financial overview"><p className="text-sm text-red-700">Could not load cost totals.</p></Card></div>

  if (!data)
    return <div className="space-y-4">{filterBar}<Card title="Financial overview"><p className="text-sm text-slate-500">{ready ? 'Cost totals are not connected yet.' : 'Pick the dates to see the totals.'}</p></Card></div>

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

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Contract value" value={rwf(contract)} />
        <Stat label={category === 'all' ? 'Total cost of sales' : 'Cost of sales (selected)'} value={rwf(cost)} />
        <Stat label="Turnover (Revenue Earned)" value={category === 'all' ? rwf(turnover) : '-'} />
        <Stat
          label={showProfit && profit < 0 ? 'Gross loss' : 'Gross profit'}
          value={showProfit ? rwf(Math.abs(profit)) : '-'}
          tone={showProfit ? tone : undefined}
        />
        <Stat
          label="Gross profit margin"
          value={showProfit ? `${margin.toFixed(1)}%` : '-'}
          tone={showProfit ? tone : undefined}
        />
      </div>

      <Card title="Cost breakdown" aside="Share of total cost of sales">
        <table className="w-full">
          <tbody>
            {rows.map(([k, label, tab]) => (
              <tr key={k} className="border-b border-slate-50 last:border-0">
                <td className="py-2.5 pr-3 text-sm text-slate-600">{label}</td>
                <td className="tnum py-2.5 pr-3 text-right text-sm font-medium text-[#1c2e4e]">
                  {rwf(data.costs[k])}
                </td>
                <td className="hidden w-44 py-2.5 pr-3 sm:table-cell">
                  <Bar label={label} v={Math.round(share(data.costs[k], cost))} compact />
                </td>
                <td className="w-8 py-2.5 text-right">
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
            <tr>
              <td className="pt-3 text-sm font-semibold text-[#1c2e4e]">Total cost of sales</td>
              <td className="tnum pt-3 text-right text-sm font-semibold text-[#1c2e4e]">
                {rwf(cost)}
              </td>
              <td className="hidden sm:table-cell" />
              <td />
            </tr>
          </tbody>
        </table>
      </Card>
    </div>
  )
}
