import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { Area, Bar as RBar, BarChart, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { downloadCsv, useApi } from '@/lib/api'
import { fmt } from '@/lib/format'
import { ChartTooltip, Kpi, Legend, Note, PageHeader, Table } from '@/components/common'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ErrorState, PageSkeleton } from '@/components/ui/states'
import { cn } from '@/lib/utils'

interface FcResp {
  dataset: string; disclaimer: string; currency: string
  cleaning: { raw_rows: number; clean_rows: number; revenue_definition: string }
  weekly: { week: string; revenue: number }[]
  holdout: { start: string; end: string; weeks: number; train_weeks: number; predictions: Record<string, number[]>; weeks_index: string[] }
  comparison: { method: string; label: string; mae: number; rmse: number; mape: number; bias: number; interval_coverage_80: number | null }[]
  best_holdout_method: string; final_method: string; final_method_reason: string; interval_method: string
  forecast: { week: string; expected: number; lower80: number; upper80: number; lower95: number; upper95: number; same_week_last_year: number | null }[]
  scenarios: { conservative: { label: string; total: number }; expected: { label: string; total: number }; optimistic: { label: string; total: number }; same_period_last_year: number }
  horizon_weeks: number; horizon_rationale: string
  monthly: { month: string; revenue: number }[]
  yoy_growth: { current_12m: number; prior_12m: number; growth: number; periods: string }
  seasonal_index: { month: number; index: number }[]
  day_of_week: { day: string; revenue: number }[]
}

type Scenario = 'conservative' | 'expected' | 'optimistic'
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const shortDate = (s: string) => new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' })

export default function Forecast() {
  const { data, error, reload } = useApi<FcResp>('/api/forecast')
  const [scenario, setScenario] = useState<Scenario>('expected')
  const [method, setMethod] = useState<string | null>(null)
  const [range, setRange] = useState<'all' | '1y'>('1y')

  const chart = useMemo(() => {
    if (!data) return []
    const hist = data.weekly.map((w) => ({ week: w.week, actual: w.revenue }))
    const last = hist[hist.length - 1]
    const fc = data.forecast.map((f) => ({
      week: f.week,
      forecast: f[scenario === 'expected' ? 'expected' : scenario === 'conservative' ? 'lower80' : 'upper80'],
      band80: [f.lower80, f.upper80] as [number, number],
      band95: [f.lower95, f.upper95] as [number, number],
      lastYear: f.same_week_last_year,
    }))
    const joined = [...hist.slice(0, -1), { ...last, forecast: last.actual, band80: [last.actual, last.actual] as [number, number], band95: [last.actual, last.actual] as [number, number] }, ...fc]
    return range === '1y' ? joined.slice(-64) : joined
  }, [data, scenario, range])

  if (error && !data) return <ErrorState message={error} onRetry={reload} />
  if (!data) return <PageSkeleton />
  const best = data.comparison[0]
  const finalRow = data.comparison.find((c) => c.method === data.final_method)!
  const sc = data.scenarios
  const chosen = sc[scenario].total
  const vsLy = chosen / sc.same_period_last_year - 1
  const m = method ?? data.final_method
  const holdout = data.holdout.weeks_index.map((w, i) => ({
    week: w,
    actual: data.weekly.find((x) => x.week === w)?.revenue,
    predicted: data.holdout.predictions[m][i],
  }))
  const monthly = data.monthly.map((x) => ({ ...x, m: Number(x.month.slice(5)) }))
  const byMonth = MONTHS.map((name, i) => ({
    name,
    y2010: monthly.find((x) => x.month === `2010-${String(i + 1).padStart(2, '0')}`)?.revenue,
    y2011: monthly.find((x) => x.month === `2011-${String(i + 1).padStart(2, '0')}`)?.revenue,
  }))

  return (
    <div>
      <PageHeader
        title="Revenue Forecasting"
        eyebrow={<><Badge variant="warning">Separate case study</Badge><Badge variant="outline">UCI Online Retail II · GBP</Badge></>}
        description="The Starbucks data covers only 30 days, which cannot support a revenue forecast. This page demonstrates the forecasting workflow on two years of real transactions from a UK online gift retailer. The two datasets are never combined."
        actions={<Button variant="outline" size="sm" onClick={() => downloadCsv('forecast', undefined, data.forecast)}><Download /> Export forecast</Button>}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label={`Next ${data.horizon_weeks} weeks · ${scenario}`} value={fmt.compactGbp(chosen)} delta={vsLy} deltaLabel="vs same weeks last year" />
        <Kpi label="Range (80% interval)" value={<span className="text-lg">{fmt.compactGbp(sc.conservative.total)} – {fmt.compactGbp(sc.optimistic.total)}</span>} sub={data.interval_method.split(' (')[0] + ' interval'} />
        <Kpi label="Forecast error (holdout MAPE)" value={fmt.pct(finalRow.mape, 1)} sub={`${finalRow.label.split(' (')[0]}`} />
        <Kpi label="Trailing 12-month growth" value={fmt.signedPct(data.yoy_growth.growth)} sub={data.yoy_growth.periods} />
      </div>

      <Card className="mt-4">
        <CardHeader
          title="Weekly revenue and forecast"
          description={`${data.final_method_reason} ${data.horizon_rationale}`}
          action={
            <div className="flex flex-wrap gap-2">
              <Tabs value={scenario} onValueChange={(v) => setScenario(v as Scenario)}>
                <TabsList>
                  <TabsTrigger value="conservative">Conservative</TabsTrigger>
                  <TabsTrigger value="expected">Expected</TabsTrigger>
                  <TabsTrigger value="optimistic">Optimistic</TabsTrigger>
                </TabsList>
              </Tabs>
              <Tabs value={range} onValueChange={(v) => setRange(v as 'all' | '1y')}>
                <TabsList><TabsTrigger value="1y">Last year</TabsTrigger><TabsTrigger value="all">All</TabsTrigger></TabsList>
              </Tabs>
            </div>
          }
        />
        <CardBody>
          <Legend items={[
            { label: 'Actual', color: 'var(--chart-2)' },
            { label: `Forecast (${scenario})`, color: 'var(--chart-1)' },
            { label: '80% interval', color: 'var(--chart-band)', band: true },
            { label: '95% interval', color: 'var(--chart-band-2)', band: true },
          ]} />
          <div className="mt-2 h-80">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chart} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="week" tickLine={false} axisLine={false} tickFormatter={shortDate} minTickGap={40} />
                <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={(v) => fmt.compactGbp(v)} />
                <Tooltip
                  cursor={{ stroke: 'var(--chart-axis)', strokeWidth: 1 }}
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null
                    const p = payload[0].payload
                    return (
                      <div className="min-w-[180px] rounded-md border bg-surface px-3 py-2 text-xs shadow-md">
                        <div className="mb-1 font-medium">Week of {shortDate(String(label))}</div>
                        {p.actual !== undefined && <Row k="Actual" v={fmt.gbp(p.actual)} />}
                        {p.forecast !== undefined && p.actual === undefined && <>
                          <Row k="Forecast" v={fmt.gbp(p.forecast)} />
                          <Row k="80% interval" v={`${fmt.compactGbp(p.band80[0])} – ${fmt.compactGbp(p.band80[1])}`} />
                          {p.lastYear != null && <Row k="Same week LY" v={fmt.gbp(p.lastYear)} />}
                        </>}
                      </div>
                    )
                  }}
                />
                <Area dataKey="band95" stroke="none" fill="var(--chart-band-2)" isAnimationActive={false} />
                <Area dataKey="band80" stroke="none" fill="var(--chart-band)" isAnimationActive={false} />
                <Line dataKey="actual" stroke="var(--chart-2)" strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line dataKey="forecast" stroke="var(--chart-1)" strokeWidth={2} dot={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {(['conservative', 'expected', 'optimistic'] as Scenario[]).map((k) => (
              <button key={k} onClick={() => setScenario(k)} className={cn('rounded-md border p-3 text-left', scenario === k && 'border-primary ring-1 ring-primary')} aria-pressed={scenario === k}>
                <div className="text-[12px] text-muted-foreground">{sc[k].label}</div>
                <div className="tabular text-base font-semibold">{fmt.gbp(sc[k].total)}</div>
                <div className="tabular text-[12px] text-muted-foreground">{fmt.signedPct(sc[k].total / sc.same_period_last_year - 1)} vs last year ({fmt.compactGbp(sc.same_period_last_year)})</div>
              </button>
            ))}
          </div>
          <p className="mt-3 text-[12px] text-muted-foreground">The week of 26 Dec forecasts zero: the retailer closed over Christmas in both prior years.</p>
        </CardBody>
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader title="Method comparison on the holdout" description={`Trained on ${data.holdout.train_weeks} weeks, tested on ${data.holdout.weeks} unseen weeks (${shortDate(data.holdout.start)} – ${shortDate(data.holdout.end)}), which include the pre-holiday peak.`} />
          <CardBody>
            <Table
              caption="Forecast method comparison"
              rows={data.comparison}
              rowKey={(r) => r.method}
              onRowClick={(r) => setMethod(r.method)}
              columns={[
                { key: 'label', header: 'Method', render: (r) => <span className="flex flex-wrap items-center gap-1.5 font-medium">{r.label}{r.method === data.final_method && <Badge variant="primary">Used</Badge>}</span> },
                { key: 'mape', header: 'MAPE', align: 'right', render: (r) => fmt.pct(r.mape, 1) },
                { key: 'mae', header: 'MAE', align: 'right', render: (r) => fmt.compactGbp(r.mae) },
                { key: 'rmse', header: 'RMSE', align: 'right', render: (r) => fmt.compactGbp(r.rmse) },
                { key: 'bias', header: 'Bias', align: 'right', render: (r) => fmt.signedPct(r.bias, 0) },
                { key: 'cov', header: '80% PI coverage', align: 'right', render: (r) => (r.interval_coverage_80 == null ? '—' : fmt.pct(r.interval_coverage_80, 0)) },
              ]}
            />
            <Note>
              With only two years of history, simple seasonal baselines beat ARIMA and exponential smoothing, which cannot learn yearly seasonality from one prior cycle.
              Holt-Winters with a 52-week season needs 104+ training weeks and was not fit. Intervals are {data.interval_method}; 13 holdout weeks is a small sample for interval estimation.
            </Note>
          </CardBody>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader
            title="Backtest: actual vs predicted"
            action={<Select label="Method" value={m} onValueChange={setMethod} options={data.comparison.map((c) => ({ value: c.method, label: c.label.split(' (')[0] }))} className="max-w-[230px]" />}
          />
          <CardBody>
            <Legend items={[{ label: 'Actual', color: 'var(--chart-2)' }, { label: 'Predicted', color: 'var(--chart-3)' }]} />
            <div className="mt-2 h-60">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={holdout} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="week" tickLine={false} axisLine={false} tickFormatter={shortDate} minTickGap={30} />
                  <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={(v) => fmt.compactGbp(v)} domain={[0, 'auto']} />
                  <Tooltip cursor={{ stroke: 'var(--chart-axis)', strokeWidth: 1 }} content={<ChartTooltip labelFormatter={(l) => `Week of ${shortDate(String(l))}`} valueFormatter={(v) => fmt.gbp(v)} />} />
                  <Line dataKey="actual" name="Actual" stroke="var(--chart-2)" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
                  <Line dataKey="predicted" name="Predicted" stroke="var(--chart-3)" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-[12px] text-muted-foreground">Best holdout method: {best.label} ({fmt.pct(best.mape, 1)} MAPE).</p>
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Seasonality: monthly revenue by year" description="Strong Q4 peak (Sep–Nov) in both years: gift purchasing ahead of the holidays." />
          <CardBody>
            <Legend items={[{ label: '2010', color: 'var(--chart-2)' }, { label: '2011', color: 'var(--chart-1)' }]} />
            <div className="mt-2 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={byMonth} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="name" tickLine={false} axisLine={false} />
                  <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={(v) => fmt.compactGbp(v)} />
                  <Tooltip cursor={{ stroke: 'var(--chart-axis)', strokeWidth: 1 }} content={<ChartTooltip valueFormatter={(v) => fmt.gbp(v)} />} />
                  <Line dataKey="y2010" name="2010" stroke="var(--chart-2)" strokeWidth={2} dot={{ r: 2.5 }} isAnimationActive={false} connectNulls />
                  <Line dataKey="y2011" name="2011" stroke="var(--chart-1)" strokeWidth={2} dot={{ r: 2.5 }} isAnimationActive={false} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Seasonal index by month" description="Average month ÷ average of all months (1.0 = typical). Used to plan inventory and campaign timing." />
          <CardBody>
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.seasonal_index.map((s) => ({ name: MONTHS[s.month - 1], index: s.index }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="name" tickLine={false} axisLine={false} />
                  <YAxis tickLine={false} axisLine={false} width={36} domain={[0, 'auto']} />
                  <ReferenceLine y={1} stroke="var(--chart-axis)" />
                  <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} content={<ChartTooltip valueFormatter={(v) => v.toFixed(2)} />} />
                  <RBar dataKey="index" name="Seasonal index" fill="var(--chart-1)" radius={[3, 3, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardBody>
        </Card>
      </div>
      <div className="mt-4"><Note>{data.dataset}. {data.cleaning.revenue_definition} {fmt.num(data.cleaning.raw_rows)} raw rows → {fmt.num(data.cleaning.clean_rows)} after cleaning. The retailer records almost no Saturday sales (under 0.1% of revenue), which weekly aggregation absorbs.</Note></div>
    </div>
  )
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between gap-4"><span className="text-muted-foreground">{k}</span><span className="tabular font-medium">{v}</span></div>
}
