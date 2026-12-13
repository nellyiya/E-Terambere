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

// Flat (no gradient) icon: soft brand-tinted rounded square.
export const IconChip = ({ icon: Icon, size = 'md' }: { icon: LucideIcon; size?: 'xs' | 'sm' | 'md' }) => (
  <span className={`grid shrink-0 place-items-center bg-brand/10 text-brand ${size === 'xs' ? 'h-8 w-8 rounded-lg' : size === 'sm' ? 'h-9 w-9 rounded-xl' : 'h-11 w-11 rounded-2xl'}`}>
    <Icon size={size === 'xs' ? 15 : size === 'sm' ? 17 : 20} />
  </span>
)

export function Panel({ title, aside, icon, flat = false, className = '', children }: {
  title?: string; aside?: ReactNode; icon?: LucideIcon; flat?: boolean; className?: string; children: ReactNode
}) {
  return (
    <section className={`card-shadow rounded-3xl border border-slate-200 bg-white p-6 ${className}`}>
      {title && (
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {icon && (flat ? <IconChip icon={icon} /> : <IconCircle icon={icon} />)}
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          </div>
          {aside != null && <span className="text-right text-xs text-slate-500">{aside}</span>}
        </div>
      )}
      {children}
    </section>
  )
}

// Soft tints of the brand teal, one per card (like the pastel stat cards in the reference design).
const TINTS = [
  'linear-gradient(135deg, #eaf7f4 0%, #d4efe8 100%)',
  'linear-gradient(135deg, #eef8f1 0%, #d8f0df 100%)',
  'linear-gradient(135deg, #e7f4f6 0%, #cfe9ee 100%)',
  'linear-gradient(135deg, #e9f6ee 0%, #cbeed8 100%)',
  'linear-gradient(135deg, #edf6f4 0%, #d6e9e5 100%)',
]

export function Metric({ icon, label, value, tone, tint = 0 }: { icon: LucideIcon; label: string; value: string; tone?: string; tint?: number }) {
  // "2,457,627,119 RWF" -> big number + small unit
  const m = value.match(/^(.*?)\s*(RWF|%)$/)
  const num = m ? m[1] : value
  const unit = m ? m[2] : ''
  return (
    <div
      style={{ background: TINTS[tint % TINTS.length] }}
      className="card-shadow relative min-w-0 overflow-hidden rounded-3xl border border-white/70 p-4 transition duration-300 hover:-translate-y-0.5 hover:shadow-lg"
    >
      <span className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-white/50" />
      <span className="pointer-events-none absolute -bottom-10 right-4 h-16 w-16 rounded-full bg-white/30" />
      <div className="relative">
        <div className="flex items-center gap-2.5">
          <IconCircle icon={icon} size="sm" />
          <p className="text-xs font-medium leading-tight text-slate-600">{label}</p>
        </div>
        <p className={`tnum mt-3 flex flex-wrap items-baseline gap-1.5 text-lg font-bold ${tone ?? 'text-slate-900'}`}>
          <span>{num}</span>
          {unit && <span className="text-xs font-medium text-slate-500">{unit}</span>}
        </p>
      </div>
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
