import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Download } from 'lucide-react'
import { Bar as RBar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { downloadCsv, useApi } from '@/lib/api'
import { useDebounced } from '@/lib/hooks'
import { fmt } from '@/lib/format'
import { segmentColor, sortSegments } from '@/lib/colors'
import type { OverviewResp } from '@/lib/types'
import { FilterBar } from '@/components/Filters'
import { DEFAULT_FILTERS, isDefault, type FilterState } from '@/lib/filters'
import { Bar, ChartTooltip, Kpi, Note, PageHeader } from '@/components/common'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge, SourceBadge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/tooltip'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/states'

const IMPACT_LABEL: Record<string, string> = {
  observed_upper_bound: 'Observed upper bound',
  scenario: 'Scenario estimate',
  requires_test: 'Needs a test',
  enabler: 'Enabler',
}

export default function Overview() {
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS)
  const debounced = useDebounced(filters, 250)
  const params = isDefault(debounced) ? undefined : { ...debounced }
  const { data, error, loading, reload } = useApi<OverviewResp>('/api/overview', params)
  const filtered = !isDefault(debounced)

  return (
    <div>
      <PageHeader
        title="Executive Overview"
        eyebrow={<><SourceBadge source="simulated" /><Badge variant="outline">30-day test window</Badge></>}
        description="How the rewards program performed over the 30-day window: revenue, customer behavior, promotion response and risk. Filter the period or the customer group to compare."
        actions={
          <Button variant="outline" size="sm" onClick={() => downloadCsv('customers', params && { gender: params.gender, age_band: params.age_band, income_band: params.income_band, segment: params.segment })}>
            <Download /> Export customers
          </Button>
        }
      />
      <FilterBar value={filters} onChange={setFilters} />

      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data ? (
        <PageSkeleton />
      ) : data.kpis.members === 0 ? (
        <Card><EmptyState title="No customers match these filters" message="Try widening the age, income or join-year selection." /></Card>
      ) : (
        <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          <KpiGrid data={data} filtered={filtered} />
          <div className="mt-4 grid gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader
                title="Daily revenue"
                description="Revenue rises after each offer wave, so read the trend alongside the send schedule below."
              />
              <CardBody className="pt-1">
                <TrendCharts daily={data.daily} />
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Revenue by segment" description="Share of revenue vs share of customers in the selection." />
              <CardBody>
                <SegmentMix rows={data.segment_mix} />
              </CardBody>
            </Card>
          </div>
          <div className="mt-4 grid gap-4 xl:grid-cols-3">
            <Card>
              <CardHeader title="Executive insights" description="Generated from the filtered numbers above." />
              <CardBody>
                <ul className="space-y-3">
                  {data.insights.map((s, i) => (
                    <li key={i} className="flex gap-2.5 text-[13px] leading-5">
                      <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
            <Card className="xl:col-span-2">
              <CardHeader
                title="Recommended actions"
                description="Highest-priority recommendations from the analysis. Each links to its evidence."
                action={<Button variant="link" size="sm" asChild><Link to="/recommendations">All recommendations <ArrowRight /></Link></Button>}
              />
              <CardBody>
                <div className="grid gap-3 md:grid-cols-3">
                  {data.recommended_actions.map((r) => (
                    <Link key={r.id} to={`/recommendations#${r.id}`} className="group flex flex-col rounded-md border p-3 transition-colors hover:border-primary/40 hover:bg-accent">
                      <div className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">{r.category}</div>
                      <div className="mt-1 text-[13px] font-semibold leading-5">{r.title}</div>
                      <p className="mt-1.5 line-clamp-3 text-[12px] leading-5 text-muted-foreground">{r.action}</p>
                      <div className="mt-auto pt-3">
                        <div className="text-[12px] font-medium">{r.estimated_impact}</div>
                        <Badge variant="outline" className="mt-1">{IMPACT_LABEL[r.impact_type] ?? r.impact_type}</Badge>
                      </div>
                    </Link>
                  ))}
                </div>
              </CardBody>
            </Card>
          </div>
          <div className="mt-4">
            <Note>{data.data_note}</Note>
          </div>
        </div>
      )}
    </div>
  )
}

function KpiGrid({ data, filtered }: { data: OverviewResp; filtered: boolean }) {
  const k = data.kpis
  const b = data.benchmark
  const vs = (a: number | null, base: number | null | undefined) => (filtered && a != null && base ? a / base - 1 : undefined)
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Kpi label="Observed revenue" term="revenue" value={fmt.compactUsd(k.revenue)} sub={`${fmt.usd(k.revenue_per_day)} / day`} />
      <Kpi label="Customers" term="members" value={fmt.num(k.members)} sub={`${fmt.num(k.purchasing_customers)} purchased`} />
      <Kpi label="Avg transaction value" term="aov" value={fmt.usd(k.aov, 2)} delta={vs(k.aov, b?.aov)} deltaLabel={filtered ? 'vs all members' : undefined} sub={!filtered ? `${fmt.num(k.transactions)} transactions` : undefined} />
      <Kpi label="Repeat purchase rate" term="repeat" value={fmt.pct(k.repeat_purchase_rate)} delta={vs(k.repeat_purchase_rate, b?.repeat_purchase_rate)} deltaLabel={filtered ? 'vs all' : undefined} />
      <Kpi label="Period retention" term="retention" value={fmt.pct(k.retention_rate)} sub="1st half → 2nd half" />
      <Kpi label="Revenue growth" term="growth" value={fmt.signedPct(k.revenue_growth)} sub="2nd vs 1st half, daily avg" />
      <Kpi label="Promo conversion" term="promo" value={fmt.pct(k.promo_conversion_rate)} sub={`${fmt.num(k.promo_offers_received)} offers`} />
      <Kpi label="12-month CLV" term="clv" value={fmt.usd(k.clv_estimate)} source="derived" />
      <Kpi label="Reward cost share" term="reward_share" value={fmt.pct(k.reward_cost_share)} sub={`${fmt.compactUsd(k.reward_cost)} in rewards`} />
      <Kpi label="High risk / lapsed" term="risk" value={fmt.num(k.at_risk_count)} sub={`avg risk ${fmt.pct(k.avg_risk_score, 0)}`} source="model" />
      <Kpi label="Acquisition cost" term="cac" value="Not in data" muted sub={<Link className="text-primary hover:underline" to="/budget">Model in simulator</Link>} />
      <Kpi label="Marketing ROI" term="romi" value="Not measurable" muted sub="No control group" />
    </div>
  )
}

function TrendCharts({ daily }: { daily: OverviewResp['daily'] }) {
  const rows = daily.map((d) => ({ ...d, label: d.day + 1 }))
  const step = rows.length > 15 ? 5 : rows.length > 7 ? 2 : 1
  const ticks = rows.map((r) => r.label).filter((l, i) => i === 0 || l % step === 0)
  if (!rows.length) return <EmptyState title="No transactions in this period" />
  return (
    <div>
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} syncId="trend">
            <CartesianGrid vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} ticks={ticks} interval={0} />
            <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={(v) => fmt.compactUsd(v)} />
            <Tooltip cursor={{ stroke: 'var(--chart-axis)', strokeWidth: 1 }} content={<ChartTooltip labelFormatter={(l) => `Day ${l}`} valueFormatter={(v, n) => (n === 'Revenue' ? fmt.usd(v) : fmt.num(v))} />} />
            <Line type="monotone" dataKey="revenue" name="Revenue" stroke="var(--chart-1)" strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: 'hsl(var(--surface))' }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex items-center gap-1 text-[12px] font-medium text-muted-foreground">
        Offers sent per day <InfoTip text="Offers were delivered in six waves (days 1, 8, 15, 18, 22 and 25). Shown separately rather than on a second axis." />
      </div>
      <div className="h-20">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 4, right: 8, bottom: 0, left: 0 }} syncId="trend">
            <XAxis dataKey="label" hide />
            <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={(v) => fmt.num(v / 1000, 0) + 'k'} tickCount={2} />
            <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} content={<ChartTooltip labelFormatter={(l) => `Day ${l}`} valueFormatter={(v) => fmt.num(v)} />} />
            <RBar dataKey="offers_received" name="Offers sent" fill="var(--chart-2)" radius={[3, 3, 0, 0]} maxBarSize={14} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

function SegmentMix({ rows }: { rows: OverviewResp['segment_mix'] }) {
  const totalRev = rows.reduce((s, r) => s + r.revenue, 0) || 1
  const totalCust = rows.reduce((s, r) => s + r.customers, 0) || 1
  return (
    <ul className="space-y-3.5">
      {sortSegments(rows).map((r) => (
        <li key={r.segment}>
          <div className="mb-1 flex items-center justify-between gap-2 text-[13px]">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: segmentColor(r.segment) }} />
              {r.segment}
            </span>
            <span className="tabular text-muted-foreground">
              <span className="font-medium text-foreground">{fmt.pct(r.revenue / totalRev, 0)}</span> rev · {fmt.pct(r.customers / totalCust, 0)} cust
            </span>
          </div>
          <Bar value={r.revenue / totalRev} max={1} color={segmentColor(r.segment)} />
        </li>
      ))}
    </ul>
  )
}
