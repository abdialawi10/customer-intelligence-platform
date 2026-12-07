// Segment colors follow the entity, never its rank. Order validated with the
// dataviz palette checker (adjacent CVD separation, both themes).
export const SEGMENT_ORDER = [
  'High-Value Loyal',
  'Potential Loyalists',
  'Offer-Driven',
  'New Members',
  'Inactive',
  'At-Risk',
  'Occasional',
] as const

const SEGMENT_VAR: Record<string, string> = {
  'High-Value Loyal': 'var(--chart-1)',
  'Potential Loyalists': 'var(--chart-2)',
  'Offer-Driven': 'var(--chart-3)',
  'New Members': 'var(--chart-4)',
  Inactive: 'var(--chart-5)',
  'At-Risk': 'var(--chart-6)',
  Occasional: 'var(--chart-muted)',
}

export const segmentColor = (s: string | null | undefined) => (s && SEGMENT_VAR[s]) || 'var(--chart-muted)'

export const sortSegments = <T extends { segment: string }>(rows: T[]) =>
  [...rows].sort((a, b) => SEGMENT_ORDER.indexOf(a.segment as never) - SEGMENT_ORDER.indexOf(b.segment as never))

export const OFFER_TYPE_COLOR: Record<string, string> = {
  bogo: 'var(--chart-1)',
  discount: 'var(--chart-2)',
  informational: 'var(--chart-3)',
}

export const TIER_STYLE: Record<string, string> = {
  High: 'bg-danger-soft text-danger',
  Medium: 'bg-warning-soft text-warning',
  Low: 'bg-success-soft text-success',
  Lapsed: 'bg-muted text-muted-foreground',
}
