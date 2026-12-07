import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, Search } from 'lucide-react'
import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts'
import { downloadCsv, useApi, useSnapshotMode } from '@/lib/api'
import { useDebounced } from '@/lib/hooks'
import { fmt } from '@/lib/format'
import { segmentColor, sortSegments, TIER_STYLE } from '@/lib/colors'
import type { CustomerRow, Segment } from '@/lib/types'
import { Bar, Note, PageHeader, Table } from '@/components/common'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge, SourceBadge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { InfoTip } from '@/components/ui/tooltip'
import { EmptyState, ErrorState, PageSkeleton, Skeleton } from '@/components/ui/states'
import { CustomerProfile } from '@/components/CustomerProfile'
import { cn } from '@/lib/utils'

interface SegResp {
  method: string; k_selection: { k: number; silhouette: number; min_cluster_share: number }[]; chosen_k: number; k_rationale: string
  stability_ari: number[]; clv_assumptions: { caveat: string }; segments: Segment[]
  scatter: { customer_id: string; display_id: string; segment: string; frequency: number; monetary: number; recency_days: number }[]
}

export default function Customers() {
  const { data, error, reload } = useApi<SegResp>('/api/segments')
  const [focus, setFocus] = useState<string>('High-Value Loyal')
  const [profile, setProfile] = useState<string | null>(null)

  if (error && !data) return <ErrorState message={error} onRetry={reload} />
  if (!data) return <PageSkeleton />
  const segs = sortSegments(data.segments)
  const sel = segs.find((s) => s.segment === focus) ?? segs[0]

  return (
    <div>
      <PageHeader
        title="Customer Intelligence"
        eyebrow={<><SourceBadge source="simulated" /><Badge variant="outline">K-Means · k = {data.chosen_k}</Badge></>}
        description="Customers grouped by recency, frequency and spend (RFM), how they respond to offers, and how long they have been members. Select a segment to see why it matters and how to market to it."
        actions={<Button variant="outline" size="sm" onClick={() => downloadCsv('segments', undefined, segs as never)}><Download /> Export segments</Button>}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        {segs.map((s) => (
          <button
            key={s.segment}
            onClick={() => setFocus(s.segment)}
            aria-pressed={focus === s.segment}
            className={cn(
              'rounded-lg border bg-surface p-3.5 text-left transition-colors hover:border-primary/40',
              focus === s.segment && 'border-primary ring-1 ring-primary',
            )}
          >
            <div className="flex items-center gap-1.5 text-[13px] font-semibold">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: segmentColor(s.segment) }} />
              {s.segment}
            </div>
            <div className="tabular mt-2 text-lg font-semibold">{fmt.pct(s.revenue_share, 0)} <span className="text-[12px] font-normal text-muted-foreground">of revenue</span></div>
            <div className="tabular text-[12px] text-muted-foreground">{fmt.num(s.customers)} customers · {fmt.pct(s.customer_share, 0)}</div>
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader
            title="Frequency vs. spend"
            description={`Each dot is a customer (deterministic sample of ${data.scatter.length.toLocaleString()}). The selected segment is highlighted; others are gray so overlapping groups stay readable.`}
          />
          <CardBody className="pt-1">
            <SegmentScatter points={data.scatter} focus={sel.segment} />
          </CardBody>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title={sel.segment} description={sel.description} />
          <CardBody className="space-y-4">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
              {[
                ['Customers', fmt.num(sel.customers)],
                ['Revenue contribution', `${fmt.compactUsd(sel.revenue)} (${fmt.pct(sel.revenue_share, 0)})`],
                ['Avg 30-day spend', fmt.usd(sel.avg_spend)],
                ['Purchases / 30 days', fmt.dec(sel.avg_frequency, 1)],
                ['Avg ticket', fmt.usd(sel.avg_ticket, 2)],
                ['Median days since last', fmt.dec(sel.median_recency_days, 1)],
                ['Offer influence rate', fmt.pct(sel.influence_rate, 0)],
                ['Mean inactivity risk', fmt.pct(sel.mean_risk_score, 0)],
              ].map(([k, v]) => (
                <div key={k}><dt className="text-[12px] text-muted-foreground">{k}</dt><dd className="tabular font-medium">{v}</dd></div>
              ))}
              <div>
                <dt className="flex items-center gap-1 text-[12px] text-muted-foreground">12-mo value (est.) <InfoTip term="clv" /></dt>
                <dd className="tabular font-medium">{fmt.usd(sel.clv_estimate)}</dd>
              </div>
              <div><dt className="text-[12px] text-muted-foreground">Median tenure</dt><dd className="tabular font-medium">{fmt.num(sel.median_tenure_days)} days</dd></div>
            </dl>
            <div>
              <h4 className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Why it matters</h4>
              <p className="mt-1 text-[13px] leading-5">{sel.why_it_matters}</p>
            </div>
            <div className="rounded-md bg-primary-soft p-3">
              <h4 className="text-[12px] font-semibold uppercase tracking-wide text-primary">Recommended strategy</h4>
              <p className="mt-1 text-[13px] leading-5">{sel.strategy}</p>
            </div>
          </CardBody>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title="Segment comparison" description="Promotional responsiveness and value side by side. Bars are scaled to the highest segment in each column." />
        <CardBody>
          <SegmentTable segs={segs} />
          <div className="mt-3"><Note>{data.clv_assumptions.caveat} Silhouette scores are low for every k ({data.k_selection.map((k) => `k=${k.k}: ${k.silhouette.toFixed(2)}`).join(', ')}), meaning segments overlap; {data.k_rationale.split('. ')[1]}</Note></div>
        </CardBody>
      </Card>

      <CustomerExplorer onOpen={setProfile} />
      <CustomerProfile customerId={profile} onClose={() => setProfile(null)} />
    </div>
  )
}

function SegmentScatter({ points, focus }: { points: SegResp['scatter']; focus: string }) {
  const bg = points.filter((p) => p.segment !== focus && p.monetary > 0)
  const fg = points.filter((p) => p.segment === focus && p.monetary > 0)
  return (
    <div className="h-80" role="img" aria-label={`Scatter of purchase frequency against 30-day spend with ${focus} highlighted`}>
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 8, right: 12, bottom: 16, left: 4 }}>
          <CartesianGrid />
          <XAxis type="number" dataKey="frequency" name="Purchases" tickLine={false} axisLine={false} label={{ value: 'Purchases in 30 days', position: 'insideBottom', offset: -10, fontSize: 11 }} />
          <YAxis type="number" dataKey="monetary" name="Spend" scale="log" domain={[1, 'auto']} allowDataOverflow tickLine={false} axisLine={false} width={48} tickFormatter={(v) => `$${v}`} ticks={[1, 10, 100, 1000]} />
          <ZAxis range={[18, 18]} />
          <Tooltip
            cursor={false}
            content={({ active, payload }) => {
              const p = active && payload?.[0]?.payload
              if (!p) return null
              return (
                <div className="rounded-md border bg-surface px-3 py-2 text-xs shadow-md">
                  <div className="font-medium">Customer {p.display_id}</div>
                  <div className="text-muted-foreground">{p.segment}</div>
                  <div className="tabular mt-1">{p.frequency} purchases · {fmt.usd(p.monetary, 2)} · {fmt.dec(p.recency_days, 1)} days since last</div>
                </div>
              )
            }}
          />
          <Scatter data={bg} fill="var(--chart-muted)" fillOpacity={0.45} isAnimationActive={false} />
          <Scatter data={fg} fill={segmentColor(focus)} fillOpacity={0.85} isAnimationActive={false} />
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  )
}

function SegmentTable({ segs }: { segs: Segment[] }) {
  const max = (k: keyof Segment) => Math.max(...segs.map((s) => Number(s[k]) || 0))
  const cell = (s: Segment, k: keyof Segment, f: (v: number) => string) => (
    <div className="min-w-[90px]">
      <div className="tabular text-right">{f(Number(s[k]))}</div>
      <Bar value={Number(s[k]) || 0} max={max(k)} color={segmentColor(s.segment)} />
    </div>
  )
  return (
    <Table
      caption="Segment comparison"
      rows={segs}
      rowKey={(r) => r.segment}
      columns={[
        { key: 'segment', header: 'Segment', render: (s: Segment) => <span className="flex items-center gap-1.5 whitespace-nowrap font-medium"><span className="h-2 w-2 rounded-full" style={{ background: segmentColor(s.segment) }} />{s.segment}</span> },
        { key: 'customers', header: 'Customers', align: 'right', render: (s: Segment) => fmt.num(s.customers) },
        { key: 'revenue_share', header: 'Revenue share', align: 'right', render: (s: Segment) => cell(s, 'revenue_share', (v) => fmt.pct(v, 0)) },
        { key: 'avg_spend', header: 'Avg spend', align: 'right', render: (s: Segment) => cell(s, 'avg_spend', (v) => fmt.usd(v)) },
        { key: 'avg_frequency', header: 'Purchases', align: 'right', render: (s: Segment) => cell(s, 'avg_frequency', (v) => v.toFixed(1)) },
        { key: 'influence_rate', header: <span className="inline-flex items-center gap-1">Offer influence <InfoTip text="Share of BOGO/discount offers received that were viewed and then completed." /></span>, align: 'right', render: (s: Segment) => cell(s, 'influence_rate', (v) => fmt.pct(v, 0)) },
        { key: 'unviewed_completion_share', header: <span className="inline-flex items-center gap-1">Unviewed completions <InfoTip term="unviewed" /></span>, align: 'right', render: (s: Segment) => fmt.pct(s.unviewed_completion_share, 0) },
        { key: 'clv_estimate', header: '12-mo value', align: 'right', render: (s: Segment) => cell(s, 'clv_estimate', (v) => fmt.usd(v)) },
        { key: 'mean_risk_score', header: 'Mean risk', align: 'right', render: (s: Segment) => fmt.pct(s.mean_risk_score, 0) },
      ]}
    />
  )
}

function CustomerExplorer({ onOpen }: { onOpen: (id: string) => void }) {
  const [search, setSearch] = useState('')
  const [segment, setSegment] = useState('all')
  const [tier, setTier] = useState('all')
  const [sort, setSort] = useState('monetary')
  const [page, setPage] = useState(1)
  const q = useDebounced(search, 300)
  const snapshot = useSnapshotMode()
  const params = useMemo(() => {
    const p = { search: q, segment, risk_tier: tier, sort, page, page_size: 15 }
    return q || segment !== 'all' || tier !== 'all' || sort !== 'monetary' || page !== 1 ? p : undefined
  }, [q, segment, tier, sort, page])
  const { data, error, loading, reload } = useApi<{ total: number; rows: CustomerRow[]; page_size: number }>('/api/customers', params)
  const pages = data ? Math.max(1, Math.ceil(data.total / (data.page_size || 15))) : 1
  const reset = (fn: (v: string) => void) => (v: string) => { fn(v); setPage(1) }

  return (
    <Card className="mt-4">
      <CardHeader
        title="Customer profile explorer"
        description="Search by customer ID, filter by segment or risk, and open any customer for their full profile."
        action={<Button variant="outline" size="sm" onClick={() => downloadCsv('customers', { segment, risk_tier: tier })}><Download /> Export CSV</Button>}
      />
      <CardBody>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <label className="relative flex-1 sm:max-w-xs">
            <span className="sr-only">Search customers</span>
            <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1) }}
              placeholder="Search customer ID (e.g. 0610b486)"
              disabled={snapshot}
              className="h-8 w-full rounded-md border border-input bg-surface pl-8 pr-2 text-[13px] placeholder:text-muted-foreground disabled:opacity-50"
            />
          </label>
          <Select label="Segment" value={segment} onValueChange={reset(setSegment)} disabled={snapshot}
            options={[{ value: 'all', label: 'All' }, ...['High-Value Loyal', 'Potential Loyalists', 'Offer-Driven', 'New Members', 'At-Risk', 'Inactive'].map((s) => ({ value: s, label: s }))]} />
          <Select label="Risk" value={tier} onValueChange={reset(setTier)} disabled={snapshot}
            options={[{ value: 'all', label: 'All' }, ...['High', 'Medium', 'Low', 'Lapsed'].map((s) => ({ value: s, label: s }))]} />
          <Select label="Sort" value={sort} onValueChange={reset(setSort)} disabled={snapshot}
            options={[{ value: 'monetary', label: 'Spend' }, { value: 'risk', label: 'Risk score' }, { value: 'frequency', label: 'Purchases' }, { value: 'recency', label: 'Most recent' }, { value: 'clv', label: '12-mo value' }, { value: 'tenure', label: 'Tenure' }]} />
        </div>
        {error && !data ? (
          <ErrorState message={error} onRetry={reload} />
        ) : !data ? (
          <Skeleton className="h-96" />
        ) : data.rows.length === 0 ? (
          <EmptyState title="No customers found" message="Check the ID or clear the filters." />
        ) : (
          <div className={loading ? 'opacity-60' : ''}>
            <Table
              caption="Customers"
              rows={data.rows}
              rowKey={(r) => r.customer_id}
              onRowClick={(r) => onOpen(r.customer_id)}
              columns={[
                { key: 'display_id', header: 'Customer', render: (r: CustomerRow) => <span className="font-mono text-[12px]">{r.display_id}</span> },
                { key: 'segment', header: 'Segment', render: (r: CustomerRow) => <span className="flex items-center gap-1.5 whitespace-nowrap"><span className="h-2 w-2 rounded-full" style={{ background: segmentColor(r.segment) }} />{r.segment}</span> },
                { key: 'demo', header: 'Profile', className: 'hidden md:table-cell', render: (r: CustomerRow) => <span className="whitespace-nowrap text-muted-foreground">{r.gender === 'Unknown' ? 'No demographics' : `${r.gender}, ${r.age}`}</span> },
                { key: 'monetary', header: 'Spend', align: 'right', render: (r: CustomerRow) => fmt.usd(r.monetary, 2) },
                { key: 'frequency', header: 'Purchases', align: 'right' },
                { key: 'recency_days', header: 'Days since', align: 'right', className: 'hidden sm:table-cell', render: (r: CustomerRow) => fmt.dec(r.recency_days, 1) },
                { key: 'clv_estimate', header: '12-mo value', align: 'right', className: 'hidden lg:table-cell', render: (r: CustomerRow) => fmt.usd(r.clv_estimate) },
                { key: 'risk', header: 'Risk', align: 'right', render: (r: CustomerRow) => <span className={cn('whitespace-nowrap rounded px-1.5 py-0.5 text-2xs font-medium', TIER_STYLE[r.risk_tier])}>{r.risk_tier}{r.risk_score != null ? ` ${fmt.pct(r.risk_score, 0)}` : ''}</span> },
              ]}
            />
            <div className="mt-3 flex items-center justify-between text-[12px] text-muted-foreground">
              <span className="tabular">{fmt.num(data.total)} customers · page {page} of {fmt.num(pages)}</span>
              <div className="flex gap-1">
                <Button variant="outline" size="xs" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1 || snapshot} aria-label="Previous page"><ChevronLeft /></Button>
                <Button variant="outline" size="xs" onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={page >= pages || snapshot} aria-label="Next page"><ChevronRight /></Button>
              </div>
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  )
}
