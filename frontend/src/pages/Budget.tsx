import { useEffect, useMemo, useState } from 'react'
import { Download, Play, RotateCcw, Wand2 } from 'lucide-react'
import { Bar as RBar, BarChart, CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ApiError, apiPost, saveBlob, toCsv, useApi } from '@/lib/api'
import { fmt } from '@/lib/format'
import { LEVERS, mediaBudget, optimizeGrid, simulate, type Allocation, type Assumptions, type Lever, type Objective, type SimResult } from '@/lib/budget'
import { ChartTooltip, Kpi, Legend, Note, PageHeader, Table } from '@/components/common'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge, SourceBadge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { InfoTip } from '@/components/ui/tooltip'
import { ErrorState, PageSkeleton } from '@/components/ui/states'
import { cn } from '@/lib/utils'

interface Defaults { values: Assumptions; meta: Record<string, { source: string; note: string }> }
interface OptResp { objective: Objective; status: string; message: string | null; allocation: Allocation; result: SimResult; equal_split?: SimResult; engine?: string }
interface SensRow { parameter: string; base_value: number; swing: number; low: { value: number; net_profit_change: number; recommended_allocation: Allocation }; high: { value: number; net_profit_change: number; recommended_allocation: Allocation } }

type Field = { key: keyof Assumptions; label: string; min: number; max: number; step: number; kind: 'usd' | 'pct' | 'num' | 'usd2' }
const GROUPS: { title: string; fields: Field[] }[] = [
  { title: 'Budget & horizon', fields: [
    { key: 'total_budget', label: 'Total marketing budget', min: 5000, max: 250000, step: 1000, kind: 'usd' },
    { key: 'fixed_campaign_costs', label: 'Fixed campaign costs', min: 0, max: 30000, step: 500, kind: 'usd' },
    { key: 'horizon_months', label: 'Revenue horizon (months)', min: 1, max: 12, step: 1, kind: 'num' },
  ] },
  { title: 'Unit economics', fields: [
    { key: 'average_order_value', label: 'Average order value', min: 3, max: 40, step: 0.25, kind: 'usd2' },
    { key: 'contribution_margin', label: 'Contribution margin', min: 0.05, max: 0.8, step: 0.01, kind: 'pct' },
    { key: 'monthly_retention', label: 'Monthly retention', min: 0.5, max: 0.995, step: 0.005, kind: 'pct' },
  ] },
  { title: 'Acquisition', fields: [
    { key: 'acq_cost_per_reach', label: 'Cost to reach a prospect', min: 0.1, max: 5, step: 0.05, kind: 'usd2' },
    { key: 'acq_conversion_rate', label: 'Prospect conversion rate', min: 0.002, max: 0.1, step: 0.001, kind: 'pct' },
    { key: 'acq_audience', label: 'Reachable prospects', min: 10000, max: 1000000, step: 10000, kind: 'num' },
    { key: 'acq_orders_per_month', label: 'New customer purchases / mo', min: 1, max: 15, step: 0.1, kind: 'num' },
  ] },
  { title: 'Retention', fields: [
    { key: 'ret_cost_per_contact', label: 'Cost per retention contact', min: 0.5, max: 20, step: 0.25, kind: 'usd2' },
    { key: 'ret_save_rate', label: 'Save rate (incremental)', min: 0.01, max: 0.4, step: 0.005, kind: 'pct' },
    { key: 'ret_at_risk_customers', label: 'At-risk customers', min: 500, max: 16000, step: 100, kind: 'num' },
    { key: 'ret_orders_per_month', label: 'At-risk purchases / mo', min: 1, max: 15, step: 0.1, kind: 'num' },
  ] },
  { title: 'Promotions', fields: [
    { key: 'promo_redemption_rate', label: 'Redemption rate', min: 0.05, max: 0.8, step: 0.005, kind: 'pct' },
    { key: 'promo_incrementality', label: 'Incrementality', min: 0, max: 1, step: 0.01, kind: 'pct' },
    { key: 'promo_reward_cost', label: 'Reward cost per redemption', min: 0, max: 15, step: 0.1, kind: 'usd2' },
    { key: 'promo_spend_per_redemption', label: 'Spend per redemption', min: 5, max: 120, step: 0.5, kind: 'usd2' },
    { key: 'promo_delivery_cost', label: 'Delivery cost per offer', min: 0, max: 2, step: 0.05, kind: 'usd2' },
  ] },
]
const LEVER_LABEL: Record<Lever, string> = { acquisition: 'Acquisition', retention: 'Retention', promotions: 'Promotions' }
const LEVER_COLOR: Record<Lever, string> = { acquisition: 'var(--chart-2)', retention: 'var(--chart-1)', promotions: 'var(--chart-3)' }
const PARAM_LABEL: Record<string, string> = Object.fromEntries(GROUPS.flatMap((g) => g.fields.map((f) => [f.key, f.label])))

const show = (kind: Field['kind'], v: number) => (kind === 'pct' ? fmt.pct(v, 1) : kind === 'usd' ? fmt.usd(v) : kind === 'usd2' ? fmt.usd(v, 2) : fmt.num(v, v % 1 ? 1 : 0))

export default function Budget() {
  const { data: defaults, error, reload } = useApi<Defaults>('/api/budget/defaults')
  const [a, setA] = useState<Assumptions | null>(null)
  const [alloc, setAlloc] = useState<Allocation>({ acquisition: 0, retention: 0, promotions: 0 })
  const [objective, setObjective] = useState<Objective>('profit')
  const [opt, setOpt] = useState<OptResp | null>(null)
  const [optBusy, setOptBusy] = useState(false)
  const [optErr, setOptErr] = useState<string | null>(null)
  const [sens, setSens] = useState<{ rows: SensRow[]; base_net_profit: number; engine: string } | null>(null)
  const [sensBusy, setSensBusy] = useState(false)

  useEffect(() => {
    if (defaults && !a) {
      setA(defaults.values)
      const b = mediaBudget(defaults.values)
      setAlloc({ acquisition: Math.round(b * 0.5), retention: Math.round(b * 0.3), promotions: Math.round(b * 0.2) })
    }
  }, [defaults, a])

  const result = useMemo(() => (a ? simulate(alloc, a) : null), [a, alloc])

  if (error && !defaults) return <ErrorState message={error} onRetry={reload} />
  if (!defaults || !a || !result) return <PageSkeleton />

  const budget = mediaBudget(a)
  const over = alloc.acquisition + alloc.retention + alloc.promotions - budget

  const setField = (k: keyof Assumptions, v: number) => {
    const next = { ...a, [k]: v }
    setA(next)
    setOpt(null)
    setSens(null)
    const nb = mediaBudget(next)
    const total = alloc.acquisition + alloc.retention + alloc.promotions
    if (total > nb && total > 0) {
      const s = nb / total
      setAlloc({ acquisition: alloc.acquisition * s, retention: alloc.retention * s, promotions: alloc.promotions * s })
    }
  }

  const setLever = (lever: Lever, v: number) => {
    const others = LEVERS.filter((l) => l !== lever).reduce((s, l) => s + alloc[l], 0)
    setAlloc({ ...alloc, [lever]: Math.min(v, Math.max(budget - others, 0)) })
    setSens(null)
  }

  const runOptimizer = async () => {
    setOptBusy(true)
    setOptErr(null)
    try {
      const r = await apiPost<OptResp>('/api/budget/optimize', { assumptions: a, objective })
      setOpt({ ...r, engine: 'SciPy SLSQP (API)' })
    } catch (e) {
      const local = optimizeGrid(a, objective, 0) ?? optimizeGrid(a, 'profit')
      if (local) {
        setOpt({ objective, status: 'optimal', message: null, allocation: local.allocation, result: local, engine: 'Browser grid search (API unavailable)' })
        // Validation errors (4xx) are worth showing; an unreachable or failing API just means we used the fallback.
        setOptErr(e instanceof ApiError && e.status < 500 ? e.message : null)
      } else setOptErr('Optimization failed')
    } finally {
      setOptBusy(false)
    }
  }

  const runSensitivity = async () => {
    setSensBusy(true)
    try {
      const r = await apiPost<{ rows: SensRow[]; base_net_profit: number }>('/api/budget/sensitivity', { assumptions: a, allocation: alloc, objective })
      setSens({ ...r, engine: 'API' })
    } catch {
      const base = simulate(alloc, a)
      const params = ['average_order_value', 'contribution_margin', 'monthly_retention', 'acq_conversion_rate', 'acq_cost_per_reach', 'ret_save_rate', 'ret_cost_per_contact', 'promo_redemption_rate', 'promo_incrementality', 'promo_spend_per_redemption'] as (keyof Assumptions)[]
      const rows = params.map((p) => {
        const mk = (f: number) => {
          const v = Math.min((a[p] as number) * f, ['average_order_value', 'acq_cost_per_reach', 'ret_cost_per_contact', 'promo_spend_per_redemption'].includes(p) ? Infinity : 0.99)
          const a2 = { ...a, [p]: v }
          const best = optimizeGrid(a2, objective) ?? base
          return { value: v, net_profit_change: simulate(alloc, a2).net_profit - base.net_profit, recommended_allocation: best.allocation }
        }
        const low = mk(0.8), high = mk(1.2)
        return { parameter: p, base_value: a[p] as number, low, high, swing: Math.abs(high.net_profit_change - low.net_profit_change) }
      }).sort((x, y) => y.swing - x.swing)
      setSens({ rows, base_net_profit: base.net_profit, engine: 'browser' })
    } finally {
      setSensBusy(false)
    }
  }

  const exportScenario = () => {
    const rows = [
      ...Object.entries(a).map(([k, v]) => ({ section: 'assumption', item: k, value: v, source: defaults.meta[k]?.source ?? '' })),
      ...LEVERS.map((l) => ({ section: 'allocation', item: l, value: alloc[l], source: 'user' })),
      ...(['incremental_revenue', 'projected_revenue', 'gross_profit', 'net_profit', 'roi', 'break_even_revenue', 'cost_per_incremental_conversion', 'new_customers', 'cac', 'customers_saved'] as (keyof SimResult)[])
        .map((k) => ({ section: 'result', item: k, value: result[k] as number, source: 'simulated' })),
    ]
    saveBlob(new Blob([toCsv(rows)], { type: 'text/csv' }), 'budget_scenario.csv')
  }

  return (
    <div>
      <PageHeader
        title="Marketing Budget Optimization"
        eyebrow={<><Badge variant="warning">Scenario model</Badge><Badge variant="outline">Outputs are projections, not observed results</Badge></>}
        description="Split a budget across acquisition, retention and promotions and see projected revenue, profit and ROI update as you go. Inputs marked Observed come from the data; Assumptions are yours to change. The optimizer finds the allocation that best meets the chosen objective."
        actions={<>
          <Button variant="outline" size="sm" onClick={exportScenario}><Download /> Export scenario</Button>
          <Button variant="ghost" size="sm" onClick={() => { setA(defaults.values); setOpt(null); setSens(null); const b = mediaBudget(defaults.values); setAlloc({ acquisition: Math.round(b * 0.5), retention: Math.round(b * 0.3), promotions: Math.round(b * 0.2) }) }}><RotateCcw /> Reset</Button>
        </>}
      />

      <div className="grid gap-4 xl:grid-cols-[400px_1fr]">
        <Card className="order-2 xl:order-1 xl:sticky xl:top-16 xl:max-h-[calc(100vh-5rem)] xl:overflow-y-auto">
          <CardHeader title="Assumptions" description="Hover the info icon to see where each value comes from." />
          <CardBody className="space-y-5">
            {GROUPS.map((g) => (
              <fieldset key={g.title} className="space-y-3">
                <legend className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">{g.title}</legend>
                {g.fields.map((f) => {
                  const meta = defaults.meta[f.key]
                  const v = a[f.key] as number
                  return (
                    <div key={f.key}>
                      <div className="mb-1 flex items-center gap-2 text-[13px]">
                        <span className="flex min-w-0 flex-1 items-center gap-1">
                          <span className="truncate" title={f.label}>{f.label}</span>
                          {meta && <InfoTip text={meta.note} />}
                        </span>
                        {meta && <SourceBadge source={meta.source} />}
                        <span className="tabular shrink-0 text-right font-medium">{show(f.kind, v)}</span>
                      </div>
                      <Slider label={f.label} min={f.min} max={f.max} step={f.step} value={[Math.min(Math.max(v, f.min), f.max)]} onValueChange={([x]) => setField(f.key, x)} />
                    </div>
                  )
                })}
              </fieldset>
            ))}
          </CardBody>
        </Card>

        <div className="order-1 min-w-0 space-y-4 xl:order-2">
          <Card>
            <CardHeader
              title="Allocation"
              description={`${fmt.usd(budget)} media budget after ${fmt.usd(a.fixed_campaign_costs)} fixed costs.`}
              action={<span className={cn('tabular text-[13px]', over > 0.5 ? 'text-danger' : 'text-muted-foreground')}>{fmt.usd(result.unallocated)} unallocated</span>}
            />
            <CardBody className="space-y-4">
              <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                {LEVERS.map((l) => <div key={l} style={{ width: `${budget ? (alloc[l] / budget) * 100 : 0}%`, background: LEVER_COLOR[l] }} className="border-r-2 border-surface last:border-0" />)}
              </div>
              {LEVERS.map((l) => (
                <div key={l} className="grid grid-cols-[110px_1fr_90px] items-center gap-3">
                  <span className="flex items-center gap-1.5 text-[13px] font-medium"><span className="h-2 w-2 rounded-full" style={{ background: LEVER_COLOR[l] }} />{LEVER_LABEL[l]}</span>
                  <Slider label={`${LEVER_LABEL[l]} spend`} min={0} max={Math.max(budget, 1)} step={Math.max(budget / 200, 1)} value={[alloc[l]]} onValueChange={([x]) => setLever(l, x)} />
                  <span className="tabular text-right text-[13px]">{fmt.usd(alloc[l])}</span>
                </div>
              ))}
            </CardBody>
          </Card>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Projected revenue" value={fmt.compactUsd(result.projected_revenue)} sub={`incl. ${fmt.compactUsd(result.baseline_revenue)} baseline`} />
            <Kpi label="Incremental revenue" value={fmt.compactUsd(result.incremental_revenue)} sub={`over ${a.horizon_months} months`} />
            <Kpi label="Net incremental profit" value={<span className={result.net_profit < 0 ? 'text-danger' : ''}>{fmt.usd(result.net_profit)}</span>} sub={`${fmt.usd(result.gross_profit)} gross profit`} />
            <Kpi label="Marketing ROI" term="roi" value={fmt.pct(result.roi, 0)} sub={`on ${fmt.usd(result.total_spend)} spend`} />
            <Kpi label="Break-even revenue" term="break_even" value={fmt.compactUsd(result.break_even_revenue)} sub={result.incremental_revenue >= (result.break_even_revenue ?? Infinity) ? 'Covered' : 'Not covered'} />
            <Kpi label="Margin of safety" term="safety" value={fmt.pct(result.break_even_margin_of_safety, 0)} sub="before profit hits zero" />
            <Kpi label="Cost per incremental conversion" term="cpic" value={fmt.usd(result.cost_per_incremental_conversion, 2)} sub={`${fmt.num(result.incremental_conversions)} conversions · CAC ${fmt.usd(result.cac)}`} />
            <Kpi label="Retention impact" value={`${fmt.num(result.customers_saved)} saved`} sub={`${fmt.pct(result.at_risk_retained_share, 1)} of at-risk customers`} />
          </div>

          <Card>
            <CardHeader title="By lever" description="Each lever's projected contribution at the current allocation." />
            <CardBody>
              <Table
                caption="Results by lever"
                rows={LEVERS.map((l) => ({ lever: l, ...result.levers[l] }))}
                rowKey={(r) => r.lever}
                columns={[
                  { key: 'lever', header: 'Lever', render: (r) => <span className="flex items-center gap-1.5 font-medium"><span className="h-2 w-2 rounded-full" style={{ background: LEVER_COLOR[r.lever as Lever] }} />{LEVER_LABEL[r.lever as Lever]}</span> },
                  { key: 'spend', header: 'Spend', align: 'right', render: (r) => fmt.usd(r.spend) },
                  { key: 'rev', header: 'Incr. revenue', align: 'right', render: (r) => fmt.usd(r.incremental_revenue) },
                  { key: 'net', header: 'Net profit', align: 'right', render: (r) => <span className={r.net_profit < 0 ? 'text-danger' : ''}>{fmt.usd(r.net_profit)}</span> },
                  { key: 'roi', header: 'ROI', align: 'right', render: (r) => fmt.pct(r.roi, 0) },
                  { key: 'conv', header: 'Outcome', align: 'right', render: (r) => <span>{fmt.num(r.conversions)}<span className="block text-[11px] leading-3 text-muted-foreground">{r.conversion_label}</span></span> },
                  { key: 'cpc', header: 'Cost each', align: 'right', render: (r) => fmt.usd(r.cost_per_conversion, 2) },
                ]}
              />
              <p className="mt-3 text-[12px] text-muted-foreground">
                Promotions break even only if at least <strong className="font-medium text-foreground">{fmt.pct(result.promo_break_even_incrementality, 0)}</strong> of redeemers' offer-window spend is incremental
                (current assumption {fmt.pct(a.promo_incrementality, 0)}). Each new customer is worth {fmt.usd(result.value_per_new_customer)} and each saved customer {fmt.usd(result.value_per_saved_customer)} in revenue over the horizon.
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Optimizer"
              description="Constrained optimization (SciPy SLSQP, multi-start) over the three levers under the current assumptions."
              action={<>
                <Tabs value={objective} onValueChange={(v) => { setObjective(v as Objective); setOpt(null) }}>
                  <TabsList>
                    <TabsTrigger value="profit">Max profit</TabsTrigger>
                    <TabsTrigger value="revenue">Max revenue</TabsTrigger>
                    <TabsTrigger value="retention">Max retention</TabsTrigger>
                  </TabsList>
                </Tabs>
                <Button size="sm" onClick={runOptimizer} disabled={optBusy}><Wand2 /> {optBusy ? 'Optimizing…' : 'Optimize'}</Button>
              </>}
            />
            <CardBody>
              <p className="mb-3 text-[12px] text-muted-foreground">
                {objective === 'profit' && 'Maximizes net profit. Leaves budget unspent if the next dollar would not pay back.'}
                {objective === 'revenue' && 'Maximizes incremental revenue using the full budget, regardless of profit.'}
                {objective === 'retention' && 'Maximizes customers saved while keeping net profit at or above zero.'}
              </p>
              {optErr && <Note tone="warning">{optErr}</Note>}
              {!opt ? (
                <div className="rounded-md border border-dashed px-4 py-6 text-center text-[13px] text-muted-foreground">Run the optimizer to compare its recommendation with your allocation.</div>
              ) : (
                <OptimizerResult opt={opt} current={result} budget={budget} onApply={() => setAlloc(opt.allocation)} />
              )}
            </CardBody>
          </Card>

          <ResponseCurves a={a} alloc={alloc} />

          <Card>
            <CardHeader
              title="Sensitivity analysis"
              description="Each assumption moved 20% down and up, one at a time. Bars show the change in net profit at your current allocation; the table shows whether the optimizer's recommendation would change."
              action={<Button size="sm" variant="outline" onClick={runSensitivity} disabled={sensBusy}><Play /> {sensBusy ? 'Running…' : sens ? 'Re-run' : 'Run analysis'}</Button>}
            />
            <CardBody>
              {!sens ? (
                <div className="rounded-md border border-dashed px-4 py-6 text-center text-[13px] text-muted-foreground">Run the analysis to see which assumptions matter most.</div>
              ) : (
                <Tornado sens={sens} objective={objective} />
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  )
}

function OptimizerResult({ opt, current, budget, onApply }: { opt: OptResp; current: SimResult; budget: number; onApply: () => void }) {
  const r = opt.result
  const rows = [
    { name: 'Your allocation', sim: current },
    { name: 'Optimizer', sim: r },
    ...(opt.equal_split ? [{ name: 'Equal split', sim: opt.equal_split }] : []),
  ]
  return (
    <div className="space-y-4">
      {opt.message && <Note tone="warning">{opt.message}</Note>}
      <div className="grid gap-5 2xl:grid-cols-2">
        <div>
          <div className="mb-2 flex items-center justify-between text-[12px] text-muted-foreground">
            <span>Recommended split of {fmt.usd(budget)}</span>
            <span>{opt.engine}</span>
          </div>
          <ul className="space-y-2">
            {LEVERS.map((l) => (
              <li key={l} className="grid grid-cols-[100px_1fr_80px] items-center gap-2 text-[13px]">
                <span>{LEVER_LABEL[l]}</span>
                <div className="h-2 rounded-full bg-muted"><div className="h-full rounded-full" style={{ width: `${budget ? (opt.allocation[l] / budget) * 100 : 0}%`, background: LEVER_COLOR[l] }} /></div>
                <span className="tabular text-right font-medium">{fmt.usd(opt.allocation[l])}</span>
              </li>
            ))}
            <li className="grid grid-cols-[100px_1fr_80px] gap-2 text-[13px] text-muted-foreground"><span>Unspent</span><span /><span className="tabular text-right">{fmt.usd(r.unallocated)}</span></li>
          </ul>
          <Button className="mt-4" size="sm" variant="outline" onClick={onApply}>Apply to my allocation</Button>
        </div>
        <Table
          dense
          caption="Allocation comparison"
          rows={rows}
          rowKey={(x) => x.name}
          columns={[
            { key: 'name', header: '', render: (x) => <span className="font-medium">{x.name}</span> },
            { key: 'rev', header: 'Incr. revenue', align: 'right', render: (x) => fmt.compactUsd(x.sim.incremental_revenue) },
            { key: 'np', header: 'Net profit', align: 'right', render: (x) => <span className={x.sim.net_profit < 0 ? 'text-danger' : ''}>{fmt.compactUsd(x.sim.net_profit)}</span> },
            { key: 'roi', header: 'ROI', align: 'right', render: (x) => fmt.pct(x.sim.roi, 0) },
            { key: 'saved', header: 'Saved', align: 'right', render: (x) => fmt.num(x.sim.customers_saved) },
          ]}
        />
      </div>
    </div>
  )
}

function ResponseCurves({ a, alloc }: { a: Assumptions; alloc: Allocation }) {
  const budget = mediaBudget(a)
  const pts = useMemo(() => {
    const n = 40
    return Array.from({ length: n + 1 }, (_, i) => {
      const s = (budget * i) / n
      const row: Record<string, number> = { spend: s }
      LEVERS.forEach((l) => {
        const al = { acquisition: 0, retention: 0, promotions: 0, [l]: s }
        row[l] = simulate(al, { ...a, fixed_campaign_costs: 0 }).levers[l].net_profit
      })
      return row
    })
  }, [a, budget])
  return (
    <Card>
      <CardHeader title="Diminishing returns by lever" description="Net profit from each lever on its own as spend increases (fixed costs excluded). The peak of each curve is where the next dollar stops paying back; dots mark your current spend." />
      <CardBody>
        <Legend items={LEVERS.map((l) => ({ label: LEVER_LABEL[l], color: LEVER_COLOR[l] }))} />
        <div className="mt-2 h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={pts} margin={{ top: 8, right: 12, bottom: 16, left: 4 }}>
              <CartesianGrid vertical={false} />
              <XAxis type="number" dataKey="spend" domain={[0, budget]} tickLine={false} axisLine={false} tickFormatter={(v) => fmt.compactUsd(v)} label={{ value: 'Spend on lever', position: 'insideBottom', offset: -10, fontSize: 11 }} />
              <YAxis tickLine={false} axisLine={false} width={56} tickFormatter={(v) => fmt.compactUsd(v)} />
              <ReferenceLine y={0} stroke="var(--chart-axis)" />
              <Tooltip cursor={{ stroke: 'var(--chart-axis)', strokeWidth: 1 }} content={<ChartTooltip labelFormatter={(l) => `Spend ${fmt.usd(Number(l))}`} valueFormatter={(v) => fmt.usd(v)} />} />
              {LEVERS.map((l) => <Line key={l} dataKey={l} name={LEVER_LABEL[l]} stroke={LEVER_COLOR[l]} strokeWidth={2} dot={false} isAnimationActive={false} />)}
              {LEVERS.map((l) => {
                const y = simulate({ acquisition: 0, retention: 0, promotions: 0, [l]: alloc[l] }, { ...a, fixed_campaign_costs: 0 }).levers[l].net_profit
                return <ReferenceDot key={l} x={alloc[l]} y={y} r={5} fill={LEVER_COLOR[l]} stroke="hsl(var(--surface))" strokeWidth={2} />
              })}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </CardBody>
    </Card>
  )
}

function Tornado({ sens, objective }: { sens: { rows: SensRow[]; base_net_profit: number; engine: string }; objective: Objective }) {
  const data = sens.rows.map((r) => ({ name: PARAM_LABEL[r.parameter] ?? r.parameter, low: r.low.net_profit_change, high: r.high.net_profit_change, raw: r }))
  const shift = (x: Allocation, y: Allocation) => Math.max(...LEVERS.map((l) => Math.abs(x[l] - y[l])))
  const base = sens.rows[0] ? sens.rows : []
  return (
    <div className="space-y-4">
      <Legend items={[{ label: '−20% assumption', color: 'var(--chart-6)' }, { label: '+20% assumption', color: 'var(--chart-1)' }]} />
      <div style={{ height: data.length * 30 + 30 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 8 }} barGap={-14}>
            <CartesianGrid horizontal={false} />
            <XAxis type="number" tickLine={false} axisLine={false} tickFormatter={(v) => fmt.compactUsd(v)} />
            <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={180} tick={{ fontSize: 11 }} />
            <ReferenceLine x={0} stroke="var(--chart-axis)" />
            <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} content={<ChartTooltip valueFormatter={(v) => `${v >= 0 ? '+' : ''}${fmt.usd(v)} net profit`} />} />
            <RBar dataKey="low" name="−20%" fill="var(--chart-6)" barSize={14} radius={3} isAnimationActive={false} />
            <RBar dataKey="high" name="+20%" fill="var(--chart-1)" barSize={14} radius={3} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <Table
        dense
        caption="Sensitivity of the recommendation"
        rows={base.slice(0, 6)}
        rowKey={(r) => r.parameter}
        columns={[
          { key: 'p', header: 'Assumption', render: (r: SensRow) => PARAM_LABEL[r.parameter] ?? r.parameter },
          { key: 'swing', header: 'Profit swing', align: 'right', render: (r: SensRow) => fmt.usd(r.swing) },
          { key: 'lo', header: `If −20%, ${objective} plan`, align: 'right', render: (r: SensRow) => <AllocMini a={r.low.recommended_allocation} /> },
          { key: 'hi', header: `If +20%, ${objective} plan`, align: 'right', render: (r: SensRow) => <AllocMini a={r.high.recommended_allocation} /> },
          { key: 'chg', header: 'Plan changes?', align: 'right', render: (r: SensRow) => (shift(r.low.recommended_allocation, r.high.recommended_allocation) > 1000 ? <Badge variant="warning">Yes</Badge> : <Badge>Stable</Badge>) },
        ]}
      />
      <p className="text-[12px] text-muted-foreground">Allocations shown as acquisition / retention / promotions. Computed by the {sens.engine === 'API' ? 'API (SciPy)' : 'browser fallback'}.</p>
    </div>
  )
}

function AllocMini({ a }: { a: Allocation }) {
  return <span className="tabular whitespace-nowrap text-[12px]">{fmt.compactUsd(a.acquisition)} / {fmt.compactUsd(a.retention)} / {fmt.compactUsd(a.promotions)}</span>
}
