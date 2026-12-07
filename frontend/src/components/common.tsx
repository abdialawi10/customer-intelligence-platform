import * as React from 'react'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { InfoTip } from './ui/tooltip'
import { SourceBadge } from './ui/badge'

export function PageHeader({ title, description, actions, eyebrow }: {
  title: string
  description?: React.ReactNode
  actions?: React.ReactNode
  eyebrow?: React.ReactNode
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 max-w-3xl">
        {eyebrow && <div className="mb-1 flex flex-wrap items-center gap-1.5">{eyebrow}</div>}
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-[13px] leading-5 text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Kpi({ label, value, term, sub, delta, deltaLabel, source, muted, className }: {
  label: string
  value: React.ReactNode
  term?: string
  sub?: React.ReactNode
  delta?: number | null
  deltaLabel?: string
  source?: string
  muted?: boolean
  className?: string
}) {
  const up = (delta ?? 0) >= 0
  return (
    <div className={cn('flex min-h-[92px] flex-col justify-between rounded-lg border bg-surface px-4 py-3', className)}>
      <div className="flex items-start gap-1 text-[12px] font-medium leading-4 text-muted-foreground">
        <span className="min-w-0">{label}</span>
        {term && <InfoTip term={term} />}
      </div>
      <div className={cn('tabular mt-1 text-[22px] font-semibold leading-7 tracking-tight', muted && 'text-base font-medium text-muted-foreground')}>{value}</div>
      <div className="mt-0.5 flex min-h-[18px] items-end gap-1.5 text-[12px] text-muted-foreground">
        {delta !== undefined && delta !== null && (
          <span className={cn('tabular inline-flex items-center font-medium', up ? 'text-success' : 'text-danger')}>
            {up ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
            {(Math.abs(delta) * 100).toFixed(1)}%
          </span>
        )}
        {deltaLabel && <span>{deltaLabel}</span>}
        {sub && <span className="min-w-0 leading-4">{sub}</span>}
        {source && <span className="ml-auto shrink-0"><SourceBadge source={source} /></span>}
      </div>
    </div>
  )
}

export function ChartTooltip({ active, payload, label, labelFormatter, valueFormatter }: {
  active?: boolean
  payload?: { name?: string; value?: number | string; color?: string; dataKey?: string; payload?: Record<string, unknown> }[]
  label?: string | number
  labelFormatter?: (l: string | number, p?: Record<string, unknown>) => React.ReactNode
  valueFormatter?: (v: number, name?: string) => React.ReactNode
}) {
  if (!active || !payload?.length) return null
  return (
    <div className="min-w-[150px] rounded-md border bg-surface px-3 py-2 text-xs shadow-md">
      {label !== undefined && <div className="mb-1 font-medium">{labelFormatter ? labelFormatter(label, payload[0]?.payload) : label}</div>}
      <div className="space-y-0.5">
        {payload.map((p, i) => (
          <div key={i} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
              {p.name}
            </span>
            <span className="tabular font-medium">{valueFormatter && typeof p.value === 'number' ? valueFormatter(p.value, p.name) : p.value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean; band?: boolean }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          {i.band ? (
            <span className="h-2.5 w-3.5 rounded-sm" style={{ background: i.color }} />
          ) : i.dashed ? (
            <span className="h-0 w-3.5 border-t-2 border-dashed" style={{ borderColor: i.color }} />
          ) : (
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: i.color }} />
          )}
          {i.label}
        </span>
      ))}
    </div>
  )
}

export interface Column<T> { key: string; header: React.ReactNode; align?: 'left' | 'right'; render?: (row: T) => React.ReactNode; className?: string }

export function Table<T>({ columns, rows, rowKey, onRowClick, dense, caption }: {
  columns: Column<T>[]
  rows: T[]
  rowKey: (row: T, i: number) => string
  onRowClick?: (row: T) => void
  dense?: boolean
  caption?: string
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b text-left text-[12px] text-muted-foreground">
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cn('whitespace-nowrap px-3 py-2 font-medium first:pl-0 last:pr-0', c.align === 'right' && 'text-right', c.className)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={rowKey(r, i)}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              onKeyDown={onRowClick ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onRowClick(r)) : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              className={cn('border-b last:border-0', onRowClick && 'cursor-pointer hover:bg-accent focus-visible:bg-accent focus-visible:ring-0 focus-visible:ring-offset-0')}
            >
              {columns.map((c) => (
                <td key={c.key} className={cn('px-3 first:pl-0 last:pr-0', dense ? 'py-1.5' : 'py-2.5', c.align === 'right' && 'tabular text-right', c.className)}>
                  {c.render ? c.render(r) : ((r as Record<string, unknown>)[c.key] as React.ReactNode)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Note({ children, tone = 'default' }: { children: React.ReactNode; tone?: 'default' | 'warning' }) {
  return (
    <div className={cn('rounded-md border px-3 py-2 text-[12px] leading-5', tone === 'warning' ? 'border-warning/30 bg-warning-soft text-foreground' : 'bg-muted/60 text-muted-foreground')}>
      {children}
    </div>
  )
}

export function Bar({ value, max = 1, color = 'var(--chart-1)' }: { value: number; max?: number; color?: string }) {
  const w = Math.max(0, Math.min(1, max ? value / max : 0)) * 100
  return (
    <div className="h-1.5 w-full rounded-full bg-muted" aria-hidden>
      <div className="h-full rounded-full" style={{ width: `${w}%`, background: color }} />
    </div>
  )
}
