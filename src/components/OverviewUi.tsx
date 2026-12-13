import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

// Dashboard-style building blocks, used only by the project Overview page.
const GRADIENT = 'linear-gradient(145deg, #2fae9d 0%, #1c8578 52%, #0f4a43 100%)'

export const IconCircle = ({ icon: Icon, size = 'md' }: { icon: LucideIcon; size?: 'sm' | 'md' }) => (
  <span
    style={{ background: GRADIENT }}
    className={`grid shrink-0 place-items-center rounded-full text-white shadow-md shadow-brand/30 ring-2 ring-white ${size === 'sm' ? 'h-9 w-9' : 'h-11 w-11'}`}
  >
    <Icon size={size === 'sm' ? 16 : 19} />
  </span>
)

export function Panel({ title, aside, icon, className = '', children }: {
  title?: string; aside?: ReactNode; icon?: LucideIcon; className?: string; children: ReactNode
}) {
  return (
    <section className={`card-shadow rounded-3xl border border-slate-200 bg-white p-6 ${className}`}>
      {title && (
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {icon && <IconCircle icon={icon} />}
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          </div>
          {aside != null && <span className="text-right text-xs text-slate-500">{aside}</span>}
        </div>
      )}
      {children}
    </section>
  )
}

export function Metric({ icon, label, value, tone }: { icon: LucideIcon; label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2.5">
        <IconCircle icon={icon} size="sm" />
        <p className="text-xs font-semibold text-slate-600">{label}</p>
      </div>
      <p className={`tnum mt-2.5 break-words text-xl font-bold ${tone ?? 'text-brand'}`}>{value}</p>
    </div>
  )
}

export function ProgressRow({ label, v }: { label: string; v: number }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-sm">
        <span>{label}</span>
        <span className={`tnum font-semibold ${v > 100 ? 'text-red-700' : ''}`}>{v}%</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={label} aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full rounded-full transition-all duration-700 ${v > 100 ? 'bg-red-600' : 'bg-brand'}`} style={{ width: `${Math.min(100, v)}%` }} />
      </div>
    </div>
  )
}

export function MiniBar({ label, v }: { label: string; v: number }) {
  return (
    <div className="flex items-center gap-3">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={label} aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-brand transition-all duration-700" style={{ width: `${Math.min(100, v)}%` }} />
      </div>
      <span className="tnum w-10 text-right text-xs text-slate-500">{v}%</span>
    </div>
  )
}

export function DetailItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-1 break-words text-sm font-medium text-slate-900">{children || <span className="text-slate-400">-</span>}</dd>
    </div>
  )
}
