import type { ReactNode } from 'react'

export const Detail = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="min-w-0">
    <dt className="text-xs text-slate-500">{label}</dt>
    <dd className="mt-0.5 break-words text-sm text-[#1c2e4e]">{children || '–'}</dd>
  </div>)
export const Card = ({ title, aside, className = '', children }: { title: string; aside?: ReactNode; className?: string; children: ReactNode }) => (
  <section className={`rounded-xl border border-slate-200 bg-white p-5 ${className}`}>
    <div className="mb-4 flex items-baseline justify-between gap-3"><h2 className="text-sm font-semibold text-[#1c2e4e]">{title}</h2>{aside && <span className="text-xs text-slate-400">{aside}</span>}</div>
    {children}
  </section>)
export const Bar = ({ label, v, compact }: { label: string; v: number; compact?: boolean }) => (
  <div>
    {!compact && <div className="mb-1.5 flex items-center justify-between text-sm"><span className="text-slate-600">{label}</span><span className={`tnum font-medium ${v > 100 ? 'text-red-700' : 'text-[#1c2e4e]'}`}>{v}%</span></div>}
    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={label} aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full transition-all duration-500 ${v > 100 ? 'bg-red-500' : 'bg-brand'}`} style={{ width: `${Math.min(100, v)}%` }} />
    </div>
  </div>)
export const num0 = (n: unknown) => Math.max(0, Math.round(Number(n) || 0))
export const Stat = ({ label, value, tone = 'text-[#1c2e4e]' }: { label: string; value: string; tone?: string }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-4">
    <p className="text-xs text-slate-500">{label}</p>
    <p className={`mt-1 break-words text-lg font-semibold tnum ${tone}`}>{value}</p>
  </div>)
