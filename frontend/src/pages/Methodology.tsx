import { useState } from 'react'
import { CheckCircle2, ExternalLink, XCircle } from 'lucide-react'
import { useApi } from '@/lib/api'
import { fmt } from '@/lib/format'
import { GLOSSARY } from '@/lib/glossary'
import { Note, PageHeader, Table } from '@/components/common'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge, SourceBadge } from '@/components/ui/badge'
import { Select } from '@/components/ui/select'
import { ErrorState, PageSkeleton } from '@/components/ui/states'

interface MethResp {
  meta: { built_at: string; raw_counts: Record<string, number>; study: { days: number; assumed_start: string }; pipeline_seconds: number }
  cleaning_log: { table: string; issue: string; action: string; rows_affected: number; detail: string }[]
  data_quality: { table: string; rows: number; description: string; columns: { name: string; dtype: string; nulls: number; description: string; example: string }[] }[]
  model_design: {
    train: { customers: number; feature_days: number[]; label_days: number[]; positive_rate: number }
    test: { customers: number; feature_days: number[]; label_days: number[]; positive_rate: number }
    scoring: { customers: number; feature_days: number[]; lapsed_customers: number }
    cv: string; threshold_rule: string
  }
  leakage_checks: { check: string; passed: boolean; detail?: string }[]
  model_summary: { model: string; cv_pr_auc: number; roc_auc: number; pr_auc: number; precision: number; recall: number; f1: number; accuracy: number }[]
  selected_model: string
  segmentation: {
    method: string; chosen_k: number; k_rationale: string; stability_ari: number[]; naming_rules: string
    k_selection: { k: number; silhouette: number; inertia: number; min_cluster_share: number }[]
    clv_assumptions: Record<string, string | number>
  }
  forecast: {
    dataset: string; disclaimer: string; final_method: string; final_method_reason: string; interval_method: string; horizon_rationale: string
    cleaning: { raw_rows: number; clean_rows: number; revenue_definition: string }
    comparison: { method: string; label: string; mae: number; rmse: number; mape: number; bias: number; interval_coverage_80: number | null }[]
  }
  budget_assumptions: { values: Record<string, number>; meta: Record<string, { source: string; note: string }> }
}

const SECTIONS = [
  ['sources', 'Data sources'], ['cleaning', 'Cleaning'], ['dictionary', 'Data dictionary'], ['model', 'Predictive model'],
  ['segmentation', 'Segmentation & CLV'], ['forecast', 'Forecasting'], ['budget', 'Budget model'], ['formulas', 'Formulas'],
  ['limitations', 'Limitations'], ['ethics', 'Ethics & privacy'],
] as const

export default function Methodology() {
  const { data, error, reload } = useApi<MethResp>('/api/methodology')
  const [table, setTable] = useState('customer_features')
  if (error && !data) return <ErrorState message={error} onRetry={reload} />
  if (!data) return <PageSkeleton />

  const d = data
  const dict = d.data_quality.find((t) => t.table === table) ?? d.data_quality[0]
  const ari = d.segmentation.stability_ari
  const selected = d.model_summary.find((m) => m.model.toLowerCase().replace(/ /g, '_') === d.selected_model) ?? d.model_summary[0]
  const lift = selected ? selected.pr_auc / d.model_design.test.positive_rate : null
  const chosenK = d.segmentation.k_selection.find((k) => k.k === Number(d.segmentation.chosen_k))

  return (
    <div className="lg:grid lg:grid-cols-[180px_1fr] lg:gap-6">
      <nav aria-label="On this page" className="hidden lg:block">
        <ul className="sticky top-20 space-y-1 text-[13px]">
          {SECTIONS.map(([id, label]) => <li key={id}><a href={`#${id}`} className="block rounded px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground">{label}</a></li>)}
        </ul>
      </nav>
      <div className="min-w-0 space-y-4">
        <PageHeader
          title="Methodology & Transparency"
          eyebrow={<Badge variant="outline">Pipeline built {new Date(d.meta.built_at).toLocaleString()}</Badge>}
          description="Where the data comes from, how it was cleaned, how every model was built and validated, which numbers are assumptions, and what this analysis cannot tell you."
        />

        <Section id="sources" title="Data sources">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-md border p-4">
              <div className="mb-1 flex items-center gap-2"><span className="text-[14px] font-semibold">Starbucks Rewards app (simulated)</span><SourceBadge source="simulated" /></div>
              <p className="text-[13px] leading-5 text-muted-foreground">
                Public dataset released for the Udacity Data Scientist Nanodegree capstone. It <strong className="font-medium text-foreground">simulates</strong> customer behavior on a rewards app over {d.meta.study.days} days:
                {' '}{fmt.num(d.meta.raw_counts.portfolio)} offer templates, {fmt.num(d.meta.raw_counts.profile)} customer profiles and {fmt.num(d.meta.raw_counts.transcript)} events.
                It contains one product and no store, item, cost or acquisition data. It is not real Starbucks customer data.
              </p>
              <p className="mt-2 text-[12px] text-muted-foreground">Days are numbered 1–30 throughout the app. Any calendar label assumes a start of {d.meta.study.assumed_start} for display only.</p>
            </div>
            <div className="rounded-md border p-4">
              <div className="mb-1 flex items-center gap-2"><span className="text-[14px] font-semibold">UCI Online Retail II</span><SourceBadge source="observed" /></div>
              <p className="text-[13px] leading-5 text-muted-foreground">{d.forecast.dataset}. {d.forecast.disclaimer} Used only on the Revenue Forecasting page and never joined to the Starbucks data.</p>
              <a className="mt-2 inline-flex items-center gap-1 text-[12px] text-primary hover:underline" href="https://archive.ics.uci.edu/dataset/502/online+retail+ii" target="_blank" rel="noreferrer">UCI repository <ExternalLink className="h-3 w-3" /></a>
            </div>
          </div>
          <Note>This is an independent portfolio case study. It is not affiliated with, endorsed by, or built with data from Starbucks Corporation.</Note>
        </Section>

        <Section id="cleaning" title="Cleaning log" description="Every transformation applied to the raw files, with the number of rows affected. Nothing was silently dropped.">
          <Table
            dense caption="Cleaning log" rows={d.cleaning_log} rowKey={(r, i) => `${r.table}-${i}`}
            columns={[
              { key: 'table', header: 'Source', render: (r) => <code className="text-[12px]">{r.table}</code> },
              { key: 'issue', header: 'Issue' },
              { key: 'action', header: 'Action', render: (r) => <span>{r.action}{r.detail && <span className="block text-[12px] text-muted-foreground">{r.detail}</span>}</span> },
              { key: 'rows', header: 'Rows', align: 'right', render: (r) => fmt.num(r.rows_affected) },
            ]}
          />
          <p className="text-[12px] text-muted-foreground">Online Retail II: {fmt.num(d.forecast.cleaning.raw_rows)} raw rows → {fmt.num(d.forecast.cleaning.clean_rows)} clean rows. {d.forecast.cleaning.revenue_definition} Rows without a customer ID are kept because revenue does not need one.</p>
        </Section>

        <Section id="dictionary" title="Data dictionary" description="Tables in the SQLite database that powers the API."
          action={<Select label="Table" value={dict.table} onValueChange={setTable} options={d.data_quality.map((t) => ({ value: t.table, label: t.table }))} />}>
          <p className="text-[13px]"><code className="text-[12px]">{dict.table}</code> · {fmt.num(dict.rows)} rows. <span className="text-muted-foreground">{dict.description}</span></p>
          <Table
            dense caption={`Columns of ${dict.table}`} rows={dict.columns} rowKey={(r) => r.name}
            columns={[
              { key: 'name', header: 'Column', render: (r) => <code className="text-[12px]">{r.name}</code> },
              { key: 'dtype', header: 'Type', render: (r) => <span className="text-muted-foreground">{r.dtype}</span> },
              { key: 'description', header: 'Description' },
              { key: 'nulls', header: 'Nulls', align: 'right', render: (r) => r.nulls ? <span className="text-warning">{fmt.num(r.nulls)}</span> : '0' },
              { key: 'example', header: 'Example', render: (r) => <span className="block max-w-[160px] truncate text-muted-foreground" title={r.example}>{tidy(r.example)}</span> },
            ]}
          />
        </Section>

        <Section id="model" title="Predictive model: 7-day inactivity" description="The data covers 30 days, too short to observe churn, so the model predicts whether an active customer makes no purchase in the next 7 days.">
          <div className="grid gap-3 md:grid-cols-3">
            {(['train', 'test'] as const).map((k) => {
              const s = d.model_design[k]
              return (
                <div key={k} className="rounded-md border p-3 text-[13px]">
                  <div className="font-semibold capitalize">{k}</div>
                  <div className="text-muted-foreground">Features: days {s.feature_days[0] + 1}–{s.feature_days[1] + 1}</div>
                  <div className="text-muted-foreground">Label: days {s.label_days[0] + 1}–{s.label_days[1] + 1}</div>
                  <div className="tabular mt-1">{fmt.num(s.customers)} customers · {fmt.pct(s.positive_rate, 1)} inactive</div>
                </div>
              )
            })}
            <div className="rounded-md border p-3 text-[13px]">
              <div className="font-semibold">Scoring</div>
              <div className="text-muted-foreground">Features: days {d.model_design.scoring.feature_days[0] + 1}–{d.model_design.scoring.feature_days[1] + 1}</div>
              <div className="text-muted-foreground">Predicts the week after the data ends</div>
              <div className="tabular mt-1">{fmt.num(d.model_design.scoring.customers)} scored · {fmt.num(d.model_design.scoring.lapsed_customers)} already lapsed</div>
            </div>
          </div>
          <ul className="space-y-1.5 text-[13px]">
            {d.leakage_checks.map((c) => (
              <li key={c.check} className="flex items-start gap-2">
                {c.passed ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-label="Passed" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-label="Failed" />}
                <span>{c.check}{c.detail && <span className="block text-[12px] text-muted-foreground">{c.detail}</span>}</span>
              </li>
            ))}
          </ul>
          <Table
            dense caption="Model comparison on the held-out test set" rows={d.model_summary} rowKey={(r) => r.model}
            columns={[
              { key: 'model', header: 'Model', render: (r) => <span className="font-medium">{r.model}{r === selected && <Badge variant="primary" className="ml-2">Selected</Badge>}</span> },
              { key: 'cv', header: 'CV PR-AUC', align: 'right', render: (r) => fmt.dec(r.cv_pr_auc, 3) },
              { key: 'pr', header: 'Test PR-AUC', align: 'right', render: (r) => fmt.dec(r.pr_auc, 3) },
              { key: 'roc', header: 'ROC-AUC', align: 'right', render: (r) => fmt.dec(r.roc_auc, 3) },
              { key: 'p', header: 'Precision', align: 'right', render: (r) => fmt.pct(r.precision, 1) },
              { key: 'r', header: 'Recall', align: 'right', render: (r) => fmt.pct(r.recall, 1) },
              { key: 'f1', header: 'F1', align: 'right', render: (r) => fmt.dec(r.f1, 3) },
            ]}
          />
          <p className="text-[12px] text-muted-foreground">{d.model_design.cv}. {d.model_design.threshold_rule}. PR-AUC is the primary metric because only about one in seven customers is a positive; accuracy is misleading at this class balance.</p>
        </Section>

        <Section id="segmentation" title="Segmentation & customer lifetime value">
          <p className="text-[13px] leading-5">{d.segmentation.method}</p>
          <div className="grid gap-4 lg:grid-cols-2">
            <Table
              dense caption="Choosing k" rows={d.segmentation.k_selection} rowKey={(r) => String(r.k)}
              columns={[
                { key: 'k', header: 'k', render: (r) => <span className={r.k === Number(d.segmentation.chosen_k) ? 'font-semibold text-primary' : ''}>{r.k}</span> },
                { key: 's', header: 'Silhouette', align: 'right', render: (r) => fmt.dec(r.silhouette, 3) },
                { key: 'i', header: 'Inertia', align: 'right', render: (r) => fmt.num(r.inertia) },
                { key: 'm', header: 'Smallest cluster', align: 'right', render: (r) => fmt.pct(r.min_cluster_share, 1) },
              ]}
            />
            <div className="space-y-2 text-[13px] leading-5">
              <p>{d.segmentation.k_rationale}</p>
              <p className="text-muted-foreground">Stability: adjusted Rand index across {ari.length} bootstrap refits ranged {fmt.dec(Math.min(...ari), 2)}–{fmt.dec(Math.max(...ari), 2)} (1 = identical clusters).</p>
              <pre className="whitespace-pre-wrap rounded-md bg-muted/60 p-3 font-mono text-[11px] leading-4">{d.segmentation.naming_rules}</pre>
            </div>
          </div>
          <Note>
            <strong className="font-medium text-foreground">CLV assumptions.</strong> {d.segmentation.clv_assumptions.horizon_months}-month horizon, {fmt.pct(Number(d.segmentation.clv_assumptions.contribution_margin), 0)} contribution margin (assumption),
            {' '}{fmt.pct(Number(d.segmentation.clv_assumptions.monthly_discount_rate), 0)} monthly discount rate (assumption). Retention: {String(d.segmentation.clv_assumptions.retention)} {String(d.segmentation.clv_assumptions.caveat)}
          </Note>
        </Section>

        <Section id="forecast" title="Revenue forecasting" description="Weekly revenue for the UK online retailer. Methods were compared on the last 13 weeks before any final fit.">
          <Table
            dense caption="Forecast method comparison on the 13-week holdout" rows={d.forecast.comparison} rowKey={(r) => r.method}
            columns={[
              { key: 'label', header: 'Method', render: (r) => <span className="font-medium">{r.label}{r.method === d.forecast.final_method && <Badge variant="primary" className="ml-2">Selected</Badge>}</span> },
              { key: 'mape', header: 'MAPE', align: 'right', render: (r) => fmt.pct(r.mape, 1) },
              { key: 'mae', header: 'MAE', align: 'right', render: (r) => fmt.gbp(r.mae) },
              { key: 'rmse', header: 'RMSE', align: 'right', render: (r) => fmt.gbp(r.rmse) },
              { key: 'bias', header: 'Bias', align: 'right', render: (r) => fmt.signedPct(r.bias, 1) },
            ]}
          />
          <p className="text-[12px] text-muted-foreground">{d.forecast.final_method_reason} Intervals: {d.forecast.interval_method}. {d.forecast.horizon_rationale} Simple seasonal baselines beat the statistical models because the holdout covers the Q4 peak, which only the same-week-last-year methods anticipate.</p>
        </Section>

        <Section id="budget" title="Budget model assumptions" description="Every input to the budget simulator and where it came from. Change any of them on the Budget Optimization page.">
          <Table
            dense caption="Budget assumptions" rows={Object.entries(d.budget_assumptions.values).map(([k, v]) => ({ k, v, ...d.budget_assumptions.meta[k] }))} rowKey={(r) => r.k}
            columns={[
              { key: 'k', header: 'Input', render: (r) => <code className="text-[12px]">{r.k}</code> },
              { key: 'v', header: 'Default', align: 'right', render: (r) => fmt.num(r.v, r.v % 1 ? (r.v < 1 ? 3 : 2) : 0) },
              { key: 's', header: 'Source', render: (r) => r.source ? <SourceBadge source={r.source} /> : null },
              { key: 'n', header: 'Basis', render: (r) => <span className="text-muted-foreground">{r.note}</span> },
            ]}
          />
          <p className="text-[12px] text-muted-foreground">
            Each lever reaches its audience with diminishing returns: reach = audience × (1 − e^(−spend ÷ (audience × unit cost))). Acquisition converts reached prospects; retention saves a share of contacted at-risk customers;
            promotions pay a reward per redemption and earn only the incremental share of redeemers' spend. The optimizer uses SciPy SLSQP from several starting points with the spend constraint, and a profit floor for the retention objective.
          </p>
        </Section>

        <Section id="formulas" title="Metric formulas" description="Implemented in backend/core/metrics.py and backend/core/budget.py and covered by unit tests.">
          <dl className="grid gap-x-6 gap-y-3 md:grid-cols-2">
            {Object.values(GLOSSARY).map((g) => (
              <div key={g.label}>
                <dt className="text-[13px] font-medium">{g.label}</dt>
                <dd className="font-mono text-[12px] text-primary">{g.formula}</dd>
                <dd className="text-[12px] text-muted-foreground">{g.plain}</dd>
              </div>
            ))}
          </dl>
        </Section>

        <Section id="limitations" title="Limitations">
          <ul className="list-disc space-y-1.5 pl-5 text-[13px] leading-5">
            <li>The Starbucks data is <strong className="font-medium">simulated</strong> and covers {d.meta.study.days} days. Findings describe the simulation, not real customers or real company performance.</li>
            <li>There is no randomized control group, so no offer effect, ROMI or CAC can be measured. Promotion comparisons are observational and include self-selection.</li>
            <li>Churn cannot be observed in 30 days. The model predicts 7-day inactivity and is modest: test PR-AUC {selected ? fmt.dec(selected.pr_auc, 2) : '–'} against a {fmt.pct(d.model_design.test.positive_rate, 1)} base rate{lift ? ` (about ${lift.toFixed(1)}× better than random)` : ''}.</li>
            <li>Segments are a useful simplification of a continuum: silhouette at k={d.segmentation.chosen_k} is {chosenK ? fmt.dec(chosenK.silhouette, 2) : 'low'}.</li>
            <li>CLV uses retention measured inside a 30-day window and assumed margin and discount rate, so it leans optimistic.</li>
            <li>Revenue growth within the window follows offer send waves rather than an underlying trend.</li>
            <li>Budget outputs are scenario projections driven by assumptions, several of which (prospect conversion, save rate, incrementality) are not in any dataset.</li>
            <li>The forecasting case study uses a different business (UK gift retailer, GBP) and a 13-week holdout; interval coverage estimates rest on few points.</li>
          </ul>
        </Section>

        <Section id="ethics" title="Ethics & privacy">
          <ul className="list-disc space-y-1.5 pl-5 text-[13px] leading-5">
            <li>The Starbucks profiles are synthetic and identified only by random hashes; the app shows shortened display IDs. The retail data contains no personal information beyond anonymous customer numbers, which are not used.</li>
            <li>The inactivity model includes age, income and gender alongside behavioral features because they are available in the dataset. A production version should test whether dropping them costs accuracy and compare error rates across groups before use.</li>
            <li>Demographic cuts on the Promotions page describe response patterns to tailor creative and offers, not to exclude groups.</li>
            <li>Risk scores are meant to prioritize helpful outreach, not to withhold offers or price-discriminate. Any production use would need fairness checks across demographic groups and consent for marketing contact.</li>
            <li>No credentials or personal data are stored in the repository. Raw data is downloaded by a script from its public source.</li>
          </ul>
        </Section>
      </div>
    </div>
  )
}

const tidy = (v: string) => (/^-?\d+\.\d{5,}$/.test(v) ? String(Number(Number(v).toPrecision(4))) : v)

function Section({ id, title, description, action, children }: { id: string; title: string; description?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card id={id} className="scroll-mt-20">
      <CardHeader title={title} description={description} action={action} />
      <CardBody className="space-y-3">{children}</CardBody>
    </Card>
  )
}
