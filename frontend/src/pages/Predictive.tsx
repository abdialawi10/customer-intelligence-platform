import { useState } from 'react'
import { Download } from 'lucide-react'
import { Bar as RBar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { downloadCsv, useApi } from '@/lib/api'
import { fmt } from '@/lib/format'
import { segmentColor, TIER_STYLE } from '@/lib/colors'
import type { ModelEntry, ModelMetrics } from '@/lib/types'
import { ChartTooltip, Kpi, Legend, Note, PageHeader, Table } from '@/components/common'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge, SourceBadge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { InfoTip } from '@/components/ui/tooltip'
import { ErrorState, PageSkeleton } from '@/components/ui/states'
import { CustomerProfile } from '@/components/CustomerProfile'
import { cn } from '@/lib/utils'

interface ModelResp {
  target: string
  design: {
    train: { customers: number; feature_days: number[]; label_days: number[]; positive_rate: number }
    test: { customers: number; feature_days: number[]; label_days: number[]; positive_rate: number }
    scoring: { customers: number; feature_days: number[]; lapsed_customers: number }
    cv: string; threshold_rule: string
  }
  leakage_checks: { check: string; passed: boolean }[]
  models: Record<string, ModelEntry>
  baseline: ModelMetrics & { label: string }
  selected_model: string
  selection_reason: string
  shap_summary: { feature: string; description: string; mean_abs_shap: number; points: { shap: number; value: number }[] }[]
  risk_histogram: { bin_start: number; bin_end: number; customers: number }[]
  tier_summary: { tier: string; customers: number; avg_spend: number; revenue: number }[]
  top_at_risk: { display_id: string; customer_id: string; segment: string; risk_score: number; risk_tier: string; recency_days: number; frequency: number; monetary: number }[]
}

const MODEL_COLORS: Record<string, string> = { logistic_regression: 'var(--chart-2)', random_forest: 'var(--chart-3)', gradient_boosting: 'var(--chart-1)' }

const TIER_PLAYBOOK = [
  { tier: 'High', action: 'Personal reactivation offer within 48 hours (low-difficulty discount via mobile and social), with a 10–20% holdout to measure the saved share.' },
  { tier: 'Medium', action: 'Automated nudge: informational content or a small spend-threshold offer. Re-score weekly; escalate if the score rises.' },
  { tier: 'Low', action: 'No retention spend. Suppress unnecessary offers to protect margin.' },
  { tier: 'Lapsed', action: 'One win-back test with a holdout; stop contacting non-responders after two attempts.' },
]

export default function Predictive() {
  const { data, error, reload } = useApi<ModelResp>('/api/model')
  const [profile, setProfile] = useState<string | null>(null)
  const [cmModel, setCmModel] = useState<string | null>(null)
  if (error && !data) return <ErrorState message={error} onRetry={reload} />
  if (!data) return <PageSkeleton />
  const sel = data.models[data.selected_model]
  const t = sel.test
  const base = data.design.test.positive_rate
  const models = Object.values(data.models)
  const cm = data.models[cmModel ?? data.selected_model]

  return (
    <div>
      <PageHeader
        title="Predictive Analytics"
        eyebrow={<><SourceBadge source="model" /><Badge variant="outline">7-day inactivity propensity</Badge></>}
        description="The 30-day window is too short to observe true churn, so this model predicts something it can support: whether a currently active customer will make no purchase in the next 7 days. It is an early-warning signal for the retention team."
        actions={<Button variant="outline" size="sm" onClick={() => downloadCsv('at_risk')}><Download /> Export at-risk list</Button>}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Selected model" value={<span className="text-base">{sel.label}</span>} sub="Best cross-validated PR-AUC" />
        <Kpi label="ROC-AUC (test)" value={fmt.dec(t.roc_auc)} sub={`Rule baseline ${fmt.dec(data.baseline.roc_auc)}`} />
        <Kpi label="PR-AUC (test)" value={fmt.dec(t.pr_auc)} sub={`Random = ${fmt.dec(base)}`} />
        <Kpi label="Precision @ threshold" value={fmt.pct(t.precision, 0)} sub={`${(t.precision / base).toFixed(1)}× the ${fmt.pct(base, 0)} base rate`} />
        <Kpi label="Recall @ threshold" value={fmt.pct(t.recall, 0)} sub={`threshold ${fmt.dec(t.threshold)}`} />
        <Kpi label="Customers scored" value={fmt.num(data.design.scoring.customers)} sub={`${fmt.num(data.design.scoring.lapsed_customers)} already lapsed`} />
      </div>

      <div className="mt-4">
        <Note tone="warning">
          <strong className="font-medium">How good is this model?</strong> Moderately useful, not highly accurate. On customers it never saw, about {fmt.pct(t.precision, 0)} of
          flagged customers lapsed against a {fmt.pct(base, 0)} base rate, so outreach lists are about {(t.precision / base).toFixed(1)}× more efficient than random targeting.
          It still misses about {fmt.pct(1 - t.recall, 0)} of lapses. The simulated data limits how much behavior is predictable.
        </Note>
      </div>

      <Card className="mt-4">
        <CardHeader title="Validation design" description="How leakage is prevented: separate customers and a later time period for testing." />
        <CardBody>
          <Timeline design={data.design} />
          <ul className="mt-4 grid gap-1.5 text-[13px] sm:grid-cols-2">
            {data.leakage_checks.map((c) => (
              <li key={c.check} className="flex items-start gap-2">
                <span className={cn('mt-0.5 rounded px-1 text-2xs font-semibold', c.passed ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger')}>{c.passed ? 'PASS' : 'FAIL'}</span>
                {c.check}
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader title="Model comparison" description={`All metrics on the held-out test set (${fmt.num(data.design.test.customers)} customers, days 24–30). ${data.selection_reason}`} />
          <CardBody>
            <Table
              caption="Model comparison"
              rows={[...models, { key: 'baseline', label: data.baseline.label, cv_pr_auc: null, test: data.baseline }]}
              rowKey={(r) => r.key}
              columns={[
                { key: 'label', header: 'Model', render: (r) => <span className="flex items-center gap-1.5 whitespace-nowrap font-medium">{r.key !== 'baseline' && <span className="h-2 w-2 rounded-full" style={{ background: MODEL_COLORS[r.key] }} />}{r.label}{r.key === data.selected_model && <Badge variant="primary">Selected</Badge>}</span> },
                { key: 'cv', header: 'CV PR-AUC', align: 'right', render: (r) => fmt.dec(r.cv_pr_auc) },
                { key: 'roc', header: 'ROC-AUC', align: 'right', render: (r) => fmt.dec(r.test.roc_auc) },
                { key: 'pr', header: 'PR-AUC', align: 'right', render: (r) => fmt.dec(r.test.pr_auc) },
                { key: 'acc', header: 'Accuracy', align: 'right', render: (r) => fmt.pct(r.test.accuracy, 0) },
                { key: 'prec', header: 'Precision', align: 'right', render: (r) => fmt.pct(r.test.precision, 0) },
                { key: 'rec', header: 'Recall', align: 'right', render: (r) => fmt.pct(r.test.recall, 0) },
                { key: 'f1', header: 'F1', align: 'right', render: (r) => fmt.dec(r.test.f1) },
                { key: 'brier', header: <span className="inline-flex items-center gap-1">Brier <InfoTip text="Mean squared error of predicted probabilities (lower is better). Measures calibration." /></span>, align: 'right', render: (r) => fmt.dec(r.test.brier, 3) },
              ]}
            />
            <p className="mt-3 text-[12px] text-muted-foreground">
              Accuracy is shown for completeness but is misleading here: predicting "active" for everyone would score {fmt.pct(1 - base, 0)}.
              Thresholds were chosen to maximize F1 on cross-validated training predictions.
            </p>
          </CardBody>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader
            title="Confusion matrix"
            description="Test set, at each model's threshold."
            action={
              <Tabs value={cmModel ?? data.selected_model} onValueChange={setCmModel}>
                <TabsList>{models.map((m) => <TabsTrigger key={m.key} value={m.key}>{m.label.split(' ')[0]}</TabsTrigger>)}</TabsList>
              </Tabs>
            }
          />
          <CardBody><Confusion m={cm.test} /></CardBody>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title="Curves" description="Each curve shows the trade-off across all thresholds on the test set." />
        <CardBody>
          <Tabs defaultValue="pr">
            <TabsList>
              <TabsTrigger value="pr">Precision–recall</TabsTrigger>
              <TabsTrigger value="roc">ROC</TabsTrigger>
              <TabsTrigger value="cal">Calibration</TabsTrigger>
            </TabsList>
            <div className="mt-3"><Legend items={models.map((m) => ({ label: m.label, color: MODEL_COLORS[m.key] }))} /></div>
            <TabsContent value="pr"><Curve models={models} kind="pr" baseline={base} /></TabsContent>
            <TabsContent value="roc"><Curve models={models} kind="roc" /></TabsContent>
            <TabsContent value="cal"><Curve models={models} kind="cal" /></TabsContent>
          </Tabs>
        </CardBody>
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="What drives inactivity risk" description={`SHAP values for the ${sel.label.toLowerCase()} on test customers. Right of zero pushes risk up. Dot shade shows the feature value (light = low, dark = high).`} />
          <CardBody><ShapSummary rows={data.shap_summary.slice(0, 10)} /></CardBody>
        </Card>
        <Card>
          <CardHeader title="Risk distribution" description="Predicted probability of no purchase in the next 7 days, for active customers scored at day 30." />
          <CardBody>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.risk_histogram.map((h) => ({ ...h, label: `${Math.round(h.bin_start * 100)}–${Math.round(h.bin_end * 100)}%` }))} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} interval={0} tick={{ fontSize: 10 }} />
                  <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(v) => fmt.num(v)} />
                  <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} content={<ChartTooltip valueFormatter={(v) => `${fmt.num(v)} customers`} />} />
                  <RBar dataKey="customers" name="Customers" fill="var(--chart-1)" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {['High', 'Medium', 'Low', 'Lapsed'].map((tier) => {
                const s = data.tier_summary.find((x) => x.tier === tier)
                return (
                  <div key={tier} className="rounded-md border p-2.5">
                    <span className={cn('rounded px-1.5 py-0.5 text-2xs font-medium', TIER_STYLE[tier])}>{tier}</span>
                    <div className="tabular mt-1.5 text-base font-semibold">{fmt.num(s?.customers)}</div>
                    <div className="tabular text-[12px] text-muted-foreground">{fmt.usd(s?.avg_spend)} avg spend</div>
                  </div>
                )
              })}
            </div>
            <p className="mt-2 text-[12px] text-muted-foreground">Tiers: High ≥ 30% (about 2× base rate), Medium 15–30%, Low &lt; 15%. Lapsed = no purchase in the last 14 days.</p>
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader title="Highest-risk active customers" description="Select a row to see the factors behind the score." />
          <CardBody>
            <Table
              dense
              caption="Highest-risk customers"
              rows={data.top_at_risk.slice(0, 12)}
              rowKey={(r) => r.customer_id}
              onRowClick={(r) => setProfile(r.customer_id)}
              columns={[
                { key: 'display_id', header: 'Customer', render: (r) => <span className="font-mono text-[12px]">{r.display_id}</span> },
                { key: 'segment', header: 'Segment', render: (r) => <span className="flex items-center gap-1.5 whitespace-nowrap"><span className="h-2 w-2 rounded-full" style={{ background: segmentColor(r.segment) }} />{r.segment}</span> },
                { key: 'risk_score', header: 'Risk', align: 'right', render: (r) => fmt.pct(r.risk_score, 0) },
                { key: 'frequency', header: 'Purchases', align: 'right' },
                { key: 'recency_days', header: 'Days since', align: 'right', render: (r) => fmt.dec(r.recency_days, 1) },
                { key: 'monetary', header: 'Spend', align: 'right', render: (r) => fmt.usd(r.monetary, 2) },
              ]}
            />
          </CardBody>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title="Retention playbook by risk tier" description="What to do with each tier, and how to measure it." />
          <CardBody>
            <ul className="space-y-3">
              {TIER_PLAYBOOK.map((p) => (
                <li key={p.tier} className="flex gap-3 text-[13px] leading-5">
                  <span className={cn('h-fit w-16 shrink-0 rounded px-1.5 py-0.5 text-center text-2xs font-medium', TIER_STYLE[p.tier])}>{p.tier}</span>
                  <span>{p.action}</span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      </div>
      <CustomerProfile customerId={profile} onClose={() => setProfile(null)} />
    </div>
  )
}

function Timeline({ design }: { design: ModelResp['design'] }) {
  const rows = [
    { label: 'Training rows', n: design.train.customers, f: design.train.feature_days, l: design.train.label_days },
    { label: 'Test rows (unseen customers)', n: design.test.customers, f: design.test.feature_days, l: design.test.label_days },
    { label: 'Scoring (live)', n: design.scoring.customers, f: design.scoring.feature_days, l: [30, 36] },
  ]
  const total = 37
  const pos = (d: number) => `${(d / total) * 100}%`
  return (
    <div className="space-y-2.5">
      <div className="relative ml-0 h-4 text-2xs text-muted-foreground sm:ml-48">
        {[0, 7, 14, 21, 29].map((d) => <span key={d} className="absolute -translate-x-1/2" style={{ left: pos(d + 0.5) }}>Day {d + 1}</span>)}
        <span className="absolute -translate-x-1/2" style={{ left: pos(33) }}>Future</span>
      </div>
      {rows.map((r) => (
        <div key={r.label} className="flex flex-col gap-1 sm:flex-row sm:items-center">
          <div className="w-48 shrink-0 text-[12px]"><span className="font-medium">{r.label}</span> <span className="tabular text-muted-foreground">· {fmt.num(r.n)}</span></div>
          <div className="relative h-6 flex-1 rounded bg-muted/60">
            <div className="absolute inset-y-0 rounded-l border-r-2 border-surface" style={{ left: pos(r.f[0]), width: pos(r.f[1] - r.f[0] + 1), background: 'var(--chart-2)' }} title={`Features: days ${r.f[0] + 1}–${r.f[1] + 1}`} />
            <div className="absolute inset-y-0 rounded-r" style={{ left: pos(r.l[0]), width: pos(r.l[1] - r.l[0] + 1), background: r.label.startsWith('Scoring') ? 'var(--chart-muted)' : 'var(--chart-3)' }} title={`Label: days ${r.l[0] + 1}–${r.l[1] + 1}`} />
            <div className="absolute inset-y-0 w-px bg-foreground/30" style={{ left: pos(30) }} />
          </div>
        </div>
      ))}
      <div className="pt-1 sm:ml-48"><Legend items={[{ label: 'Feature window (14 days)', color: 'var(--chart-2)', band: true }, { label: 'Label window (7 days)', color: 'var(--chart-3)', band: true }, { label: 'Prediction (not yet observed)', color: 'var(--chart-muted)', band: true }]} /></div>
    </div>
  )
}

function Confusion({ m }: { m: ModelMetrics }) {
  const { tn, fp, fn, tp } = m.confusion_matrix
  const total = tn + fp + fn + tp
  const cell = (v: number, label: string, good: boolean) => (
    <div className={cn('rounded-md p-3', good ? 'bg-primary-soft' : 'bg-muted')}>
      <div className="text-[12px] text-muted-foreground">{label}</div>
      <div className="tabular text-lg font-semibold">{fmt.num(v)}</div>
      <div className="tabular text-[12px] text-muted-foreground">{fmt.pct(v / total, 1)}</div>
    </div>
  )
  return (
    <div>
      <div className="grid grid-cols-[auto_1fr_1fr] items-center gap-2 text-[12px]">
        <div />
        <div className="text-center font-medium text-muted-foreground">Predicted active</div>
        <div className="text-center font-medium text-muted-foreground">Predicted inactive</div>
        <div className="pr-1 text-right font-medium text-muted-foreground">Actually active</div>
        {cell(tn, 'True negative', true)}
        {cell(fp, 'False alarm', false)}
        <div className="pr-1 text-right font-medium text-muted-foreground">Actually inactive</div>
        {cell(fn, 'Missed lapse', false)}
        {cell(tp, 'Caught lapse', true)}
      </div>
      <p className="mt-3 text-[12px] leading-5 text-muted-foreground">
        False alarms cost a retention offer sent to someone who would have returned anyway. Missed lapses cost the revenue at risk. A cheap offer favors a lower threshold (more recall).
      </p>
    </div>
  )
}

function Curve({ models, kind, baseline }: { models: ModelEntry[]; kind: 'pr' | 'roc' | 'cal'; baseline?: number }) {
  const get = (m: ModelEntry) =>
    kind === 'pr' ? m.pr_curve : kind === 'roc' ? m.roc_curve : m.calibration.map((c) => ({ x: c.predicted, y: c.observed }))
  const axis = kind === 'pr' ? ['Recall', 'Precision'] : kind === 'roc' ? ['False positive rate', 'True positive rate'] : ['Predicted probability', 'Observed inactive rate']
  const maxX = kind === 'cal' ? Math.max(...models.flatMap((m) => m.calibration.map((c) => c.predicted)), 0.5) : 1
  return (
    <div className="mt-2 h-72">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart margin={{ top: 8, right: 16, bottom: 18, left: 4 }}>
          <CartesianGrid />
          <XAxis type="number" dataKey="x" domain={[0, kind === 'cal' ? Math.ceil(maxX * 10) / 10 : 1]} tickLine={false} axisLine={false} tickFormatter={(v) => fmt.pct(v, 0)} label={{ value: axis[0], position: 'insideBottom', offset: -12, fontSize: 11 }} allowDuplicatedCategory={false} />
          <YAxis type="number" domain={[0, kind === 'cal' ? Math.ceil(maxX * 10) / 10 : 1]} tickLine={false} axisLine={false} width={44} tickFormatter={(v) => fmt.pct(v, 0)} />
          <Tooltip cursor={{ stroke: 'var(--chart-axis)', strokeWidth: 1 }} content={<ChartTooltip labelFormatter={(l) => `${axis[0]} ${fmt.pct(Number(l), 0)}`} valueFormatter={(v) => fmt.pct(v, 1)} />} />
          {kind === 'pr' && baseline !== undefined && <ReferenceLine y={baseline} stroke="var(--chart-axis)" strokeDasharray="4 4" label={{ value: `Random (${fmt.pct(baseline, 0)})`, position: 'insideTopRight', fontSize: 11 }} />}
          {kind !== 'pr' && <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke="var(--chart-axis)" strokeDasharray="4 4" ifOverflow="hidden" />}
          {models.map((m) => (
            <Line key={m.key} data={get(m)} dataKey="y" name={m.label} type="monotone" stroke={MODEL_COLORS[m.key]} strokeWidth={2} dot={kind === 'cal' ? { r: 3 } : false} isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

function ShapSummary({ rows }: { rows: ModelResp['shap_summary'] }) {
  const lim = Math.max(...rows.flatMap((r) => r.points.map((p) => Math.abs(p.shap)))) * 1.05
  const W = 560, rowH = 30, left = 170, right = 70
  const plotW = W - left - right
  const x = (v: number) => left + ((v + lim) / (2 * lim)) * plotW
  const shade = (v: number) => `color-mix(in oklab, var(--chart-1) ${Math.round(25 + v * 75)}%, hsl(var(--surface)))`
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${rows.length * rowH + 24}`} className="w-full" role="img" aria-label="SHAP summary plot of the ten most important features">
        <line x1={x(0)} x2={x(0)} y1={0} y2={rows.length * rowH} stroke="var(--chart-axis)" strokeWidth={1} />
        {rows.map((r, i) => {
          const cy = i * rowH + rowH / 2
          return (
            <g key={r.feature}>
              <title>{`${r.description}: mean |SHAP| ${r.mean_abs_shap.toFixed(3)}`}</title>
              <text x={left - 8} y={cy + 4} textAnchor="end" fontSize={11} fill="var(--chart-text)">{r.feature}</text>
              {r.points.map((p, j) => (
                <circle key={j} cx={x(p.shap)} cy={cy + (((j * 7919) % 17) - 8) * 0.9} r={2.4} fill={shade(p.value)} />
              ))}
              <text x={W - right + 8} y={cy + 4} fontSize={11} fill="var(--chart-axis)" className="tabular">{r.mean_abs_shap.toFixed(3)}</text>
            </g>
          )
        })}
        <text x={x(0)} y={rows.length * rowH + 16} textAnchor="middle" fontSize={10} fill="var(--chart-axis)">0 · SHAP value (impact on log-odds of inactivity)</text>
        <text x={W - right + 8} y={rows.length * rowH + 16} fontSize={10} fill="var(--chart-axis)">mean |SHAP|</text>
      </svg>
      <ul className="mt-3 space-y-1 text-[12px] text-muted-foreground">
        {rows.slice(0, 4).map((r) => <li key={r.feature}><span className="font-mono text-foreground">{r.feature}</span>: {r.description}</li>)}
      </ul>
      <p className="mt-2 text-[12px] text-muted-foreground">
        {rows[0]?.feature === 'tenure_days' && 'Membership tenure is the strongest signal in this simulation, which may reflect how the dataset was generated rather than a real-world rule. '}
        SHAP explains the model's predictions; it shows association, not causation.
      </p>
    </div>
  )
}
