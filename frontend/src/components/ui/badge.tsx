import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-2xs font-medium whitespace-nowrap', {
  variants: {
    variant: {
      default: 'bg-muted text-muted-foreground',
      primary: 'bg-primary-soft text-primary',
      warning: 'bg-warning-soft text-warning',
      danger: 'bg-danger-soft text-danger',
      success: 'bg-success-soft text-success',
      outline: 'border text-muted-foreground',
    },
  },
  defaultVariants: { variant: 'default' },
})

export function Badge({ className, variant, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}

const SOURCE: Record<string, { label: string; variant: 'primary' | 'warning' | 'default' | 'outline'; title: string }> = {
  observed: { label: 'Observed', variant: 'primary', title: 'Computed directly from the (simulated) dataset' },
  derived: { label: 'Derived', variant: 'outline', title: 'Calculated from observed data plus a stated assumption' },
  assumption: { label: 'Assumption', variant: 'warning', title: 'Not in the data; a scenario input you can change' },
  simulated: { label: 'Simulated data', variant: 'default', title: 'The Starbucks dataset itself is simulated' },
  model: { label: 'Model output', variant: 'outline', title: 'Produced by a predictive model' },
}

export function SourceBadge({ source }: { source: keyof typeof SOURCE | string }) {
  const s = SOURCE[source] ?? SOURCE.observed
  return <Badge variant={s.variant} title={s.title}>{s.label}</Badge>
}
