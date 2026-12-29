import type { CSSProperties, ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  ClipboardCheck,
  FileText,
  FolderKanban,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { Skeleton, tip } from '../components/ui'
import StatStrip from '../components/StatStrip'
import { api, errMsg } from '../lib/api'
import { getDashboard } from '../services/dashboardApi'
import { getSettings } from '../services/settings'

// Chart colour (SVG needs a real value). Keep in step with the brand colour set in Layout.tsx.
const BRAND = '#1c8578'

const Panel = ({
  title,
  sub,
  icon: I,
  to,
  i,
  className = '',
  children,
}: {
  title: string
  sub: string
  icon: LucideIcon
  to?: string
  i: number
  className?: string
  children: ReactNode
}) => (
  <div
    style={{ '--i': i } as CSSProperties}
    className={`rise card-shadow flex flex-col rounded-3xl border border-slate-200 bg-white p-5 transition duration-300 hover:shadow-lg ${className}`}
  >
    <div className="mb-4 flex shrink-0 flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand">
          <I size={18} />
        </span>

        <div>
          <h2 className="font-semibold">{title}</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
            {sub}
          </p>
        </div>
      </div>

      {to && (
        <Link
          to={to}
          className="shrink-0 whitespace-nowrap rounded-full bg-brand px-4 py-1.5 text-xs font-medium text-white shadow-sm transition hover:opacity-90"
        >
          View details ↗
        </Link>
      )}
    </div>

    {children}
  </div>
)

const mon = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n || 0)))

const Empty = ({ text }: { text: string }) => (
  <div className="grid min-h-[12rem] flex-1 place-items-center">
    <div className="max-w-sm text-center">
      <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-brand/5 text-brand">
        <FileText size={22} />
      </div>
      <p className="text-sm text-slate-500">{text}</p>
    </div>
  </div>
)

const grid = (
  <CartesianGrid
    stroke="#e2e8f0"
    strokeDasharray="3 3"
  />
)

const ORANGE = '#e8852b'

type MonthPoint = { month: string; physical: number; financial: number }

// "2026-03" shows as "Mar 26"
const monthLabel = (s: string) => `${mon[Number(s.slice(5, 7)) - 1]} ${s.slice(2, 4)}`

// Circular progress indicator with the percentage in the middle.
const Ring = ({
  value,
  label,
  sub,
  color,
}: {
  value: number
  label: string
  sub: string
  color?: string
}) => {
  const r = 42
  const c = 2 * Math.PI * r
  const stroke = color ?? BRAND

  return (
    <div className="flex items-center gap-4">
      <div className="relative h-24 w-24 shrink-0">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke="#e2e8f0"
            strokeWidth="9"
          />
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke={stroke}
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c - (c * value) / 100}
            style={{ transition: 'stroke-dashoffset 900ms ease' }}
          />
        </svg>

        <span className="absolute inset-0 grid place-items-center text-lg font-semibold tnum" style={{ color: stroke }}>
          {value}%
        </span>
      </div>

      <div>
        <p className="text-sm font-semibold">{label}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{sub}</p>
      </div>
    </div>
  )
}

export default function Dashboard() {
  const {
    data: d,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['dashboard'],
    queryFn: getDashboard,
  })

  // Same query the layout uses, so it comes from the cache. Only used for the welcome card.
  const { data: me } = useQuery({
    queryKey: ['settings'],
    queryFn: getSettings,
  })

  const { data: history, error: historyError } = useQuery({
    queryKey: ['dashboard', 'progress'],
    queryFn: async () => (await api.get('/dashboard/progress')).data as MonthPoint[],
  })

  if (error)
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        Could not load the dashboard. {errMsg(error)}
        <button onClick={() => refetch()} className="ml-2 underline">
          Try again
        </button>
      </div>
    )

  if (isLoading || !d)
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Skeleton className="h-52" />
          <Skeleton className="h-52 lg:col-span-2" />
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Skeleton className="h-96 lg:col-span-2" />
          <Skeleton className="h-96" />
        </div>
      </div>
    )

  const k = d.kpi

  const months = (history ?? []).map(x => ({ ...x, label: monthLabel(x.month) }))

  const cards: [string, number, string, LucideIcon, string][] = [
    [
      'Total Projects',
      k.projects,
      `${k.active} active · ${k.completed} completed`,
      FolderKanban,
      '/projects',
    ],
    [
      'Total Reports',
      k.reports,
      ``,
      FileText,
      '/reports',
    ],
    [
      'Total Supervisors',
      k.supervisors,
      `${k.activeSupervisors} active`,
      Users,
      '/supervisors',
    ],
    [
      'Awaiting Reviews',
      k.pending,
      k.pending ? 'Reports waiting for you' : 'Nothing waiting',
      ClipboardCheck,
      '/reports?status=Pending',
    ],
  ]

  const name = me?.name ?? 'Admin'
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(w => w[0].toUpperCase())
      .join('') || 'A'

  const today = new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  return (
    <div className="flex flex-col gap-4 lg:h-full">

      {/* TOP ROW: WELCOME + KPI TILES */}
      <div className="grid shrink-0 grid-cols-1 gap-4 lg:grid-cols-3">

        {/* WELCOME CARD */}
        <div
          style={{ '--i': 0 } as CSSProperties}
          className="rise card-shadow flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-5"
        >
          <div className="flex items-center gap-4">
            <span className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-brand text-xl font-semibold text-white ring-4 ring-brand/15">
              {initials}
            </span>

            <div className="min-w-0">
              <p className="truncate text-lg font-semibold">{name}</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Welcome to your dashboard
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <span className="text-xs font-medium text-slate-500">{today}</span>

            <Link
              to={k.pending > 0 ? '/reports?status=Pending' : '/reports'}
              className="rounded-full bg-brand/10 px-3 py-1 text-xs font-medium text-brand transition hover:bg-brand/15"
            >
              {k.pending > 0
                ? `${k.pending} to review`
                : 'All caught up'}
            </Link>
          </div>
        </div>

        {/* STAT STRIP */}
        <StatStrip
          i={1}
          className="lg:col-span-2"
          items={cards.map(([label, value, sub, icon, to]) => ({ label, value, sub, icon, to }))}
        />
      </div>

      {/* CHARTS */}
      <div className="grid grid-cols-1 gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-3">

        {/* CONTRACT TIME AND FINANCIAL PROGRESS BY MONTH */}
        <Panel
          i={2}
          title="Contract time and financial progress"
          sub="Average across your projects at the end of each month"
          icon={ClipboardCheck}
          className="min-h-[20rem] lg:col-span-2 lg:min-h-0"
        >
          {months.length === 0 ? (
            <Empty text={historyError ? errMsg(historyError) : history ? 'No projects yet.' : 'Loading...'} />
          ) : (
            <div className="relative min-h-[12rem] flex-1">
              <div className="absolute inset-0">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={months} margin={{ top: 12, right: 10, left: -10, bottom: 5 }}>
                    {grid}
                    <XAxis
                      dataKey="label"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: '#727886' }}
                      dy={8}
                    />
                    <YAxis
                      fontSize={11}
                      domain={[0, (max: number) => Math.max(100, Math.ceil(max))]}
                      tickFormatter={(v: number) => `${v}%`}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: '#727886' }}
                      width={45}
                    />
                    <Tooltip {...tip} formatter={(v: number, name: string) => [`${v}%`, name]} />
                    <Legend wrapperStyle={{ fontSize: 12, paddingTop: 12 }} />
                    <Line dataKey="physical" name="Contract time progress" stroke={BRAND} strokeWidth={2} dot={{ r: 4, fill: BRAND }} />
                    <Line dataKey="financial" name="Financial progress" stroke={ORANGE} strokeWidth={2} dot={{ r: 4, fill: ORANGE }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </Panel>

        {/* PROGRESS RINGS */}
        <Panel
          i={3}
          title="Progress"
          sub="Average progress across your projects"
          icon={ClipboardCheck}
          className="lg:min-h-0"
        >
          <div className="flex flex-1 flex-col justify-around gap-6">
            <Ring
              value={clamp(k.avg)}
              label="Contract time progress"
              sub="Average time elapsed across projects"
              color={BRAND}
            />
            <Ring
              value={clamp(k.avgFinancial)}
              label="Financial progress"
              sub="Average financial progress across projects"
              color={ORANGE}
            />
            <Ring
              value={clamp(k.avgInvoicing)}
              label="Invoicing progress"
              sub="Average invoiced vs reported work value"
              color="#3b82f6"
            />
          </div>
        </Panel>
      </div>
    </div>
  )
}
