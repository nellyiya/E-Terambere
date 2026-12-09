import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { costOfSales, grossMargin, grossProfit, share, type CostTotals } from '../lib/finance'
import { rwf } from '../services/costs'
import { useProjectFinance } from '../services/projectFinance'
import { Bar, Card, Stat } from './ui/Card'

const ROWS: [keyof CostTotals, string, string][] = [
  ['equipment', 'Equipment', 'equipment'],
  ['labour', 'Casual Labour', 'casual-labour'],
  ['materials', 'Material Costs', 'material-costs'],
  ['other', 'Other Costs', 'other-costs'],
  ['subcontractors', 'Subcontractors (recorded costs)', 'subcontractors'],
]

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
  const { data, isLoading, error } = useProjectFinance(id)

  if (isLoading)
    return <Card title="Financial overview"><p className="text-sm text-slate-500">Loading...</p></Card>

  if (error)
    return <Card title="Financial overview"><p className="text-sm text-red-700">Could not load cost totals.</p></Card>

  if (!data)
    return <Card title="Financial overview"><p className="text-sm text-slate-500">Cost totals are not connected yet.</p></Card>

  const cost = costOfSales(data.costs)
  const turnover = data.earned
  const profit = grossProfit(turnover, cost)
  const margin = grossMargin(turnover, profit)
  const tone = profit < 0 ? 'text-red-700' : 'text-emerald-700'

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Contract value" value={rwf(contract)} />
        <Stat label="Total cost of sales" value={rwf(cost)} />
        <Stat label="Turnover (Revenue Earned)" value={rwf(turnover)} />
        <Stat
          label={profit < 0 ? 'Gross loss' : 'Gross profit'}
          value={rwf(Math.abs(profit))}
          tone={tone}
        />
        <Stat
          label="Gross profit margin"
          value={`${margin.toFixed(1)}%`}
          tone={tone}
        />
      </div>

      <Card title="Cost breakdown" aside="Share of total cost of sales">
        <table className="w-full">
          <tbody>
            {ROWS.map(([k, label, tab]) => (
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
