import { Bar as RBar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useApi } from '@/lib/api'
import { fmt } from '@/lib/format'
import { segmentColor, TIER_STYLE } from '@/lib/colors'
import type { CustomerRow } from '@/lib/types'
import { Sheet } from './ui/sheet'
import { Badge } from './ui/badge'
import { ChartTooltip, Table } from './common'
import { ErrorState, Skeleton } from './ui/states'
import { cn } from '@/lib/utils'

interface Detail {
  customer: CustomerRow & { risk_reasons: { feature: string; shap: number; value: number; description: string }[] }
  daily: { day: number; transactions: number; spend: number }[]
  offers: { offer_code: string; offer_label: string; offer_type: string; received_hour: number; outcome: string; reward_cost: number; window_spend: number }[]
  segment: { segment: string; description: string; strategy: string; avg_spend: number; avg_frequency: number } | null
}

const OUTCOME_VARIANT: Record<string, 'success' | 'warning' | 'default' | 'danger'> = {
  'Influenced completion': 'success',
  'Purchased after viewing': 'success',
  'Completed without viewing': 'warning',
  'Viewed, not completed': 'default',
  'Viewed, no purchase': 'default',
  'Not viewed': 'default',
}

export function CustomerProfile({ customerId, onClose }: { customerId: string | null; onClose: () => void }) {
  const { data, error, loading, reload } = useApi<Detail>(customerId ? `/api/customers/${customerId}` : null)
  const c = data?.customer
  const days = Array.from({ length: 30 }, (_, d) => ({ day: d + 1, spend: data?.daily.find((x) => x.day === d)?.spend ?? 0 }))
  return (
    <Sheet
      open={!!customerId}
      onOpenChange={(o) => !o && onClose()}
      title={c ? `Customer ${c.display_id}` : 'Customer profile'}
      description={c ? `${c.gender}${c.age ? `, ${c.age}` : ''}${c.income ? ` · ${fmt.usd(c.income)} income` : ''} · member since ${c.member_since}` : undefined}
    >
      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading || !c ? (
        <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-40" /><Skeleton className="h-40" /></div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[12px] font-medium">
              <span className="h-2 w-2 rounded-full" style={{ background: segmentColor(c.segment) }} />
              {c.segment}
            </span>
            <span className={cn('rounded px-2 py-0.5 text-[12px] font-medium', TIER_STYLE[c.risk_tier])}>
              {c.risk_tier} risk{c.risk_score != null ? ` · ${fmt.pct(c.risk_score, 0)}` : ''}
            </span>
          </div>
          <dl className="grid grid-cols-3 gap-x-4 gap-y-3 text-[13px]">
            {[
              ['30-day spend', fmt.usd(c.monetary, 2)], ['Purchases', fmt.num(c.frequency)], ['Avg ticket', fmt.usd(c.avg_ticket, 2)],
              ['Days since last', fmt.dec(c.recency_days, 1)], ['Offers viewed', `${c.offers_viewed} / ${c.offers_received}`],
              ['Rewards earned', fmt.usd(c.reward_cost)], ['Influenced completions', fmt.num(c.influenced_completions)],
              ['Unviewed completions', fmt.num(c.unviewed_completions)], ['12-mo value (est.)', fmt.usd(c.clv_estimate)],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-[12px] text-muted-foreground">{k}</dt>
                <dd className="tabular font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <section>
            <h4 className="mb-2 text-[13px] font-semibold">Daily spend</h4>
            <div className="h-32">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={days} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="day" tickLine={false} axisLine={false} interval={4} />
                  <YAxis tickLine={false} axisLine={false} width={36} tickFormatter={(v) => `$${v}`} />
                  <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} content={<ChartTooltip labelFormatter={(l) => `Day ${l}`} valueFormatter={(v) => fmt.usd(v, 2)} />} />
                  <RBar dataKey="spend" name="Spend" fill={segmentColor(c.segment)} radius={[3, 3, 0, 0]} maxBarSize={10} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
          {c.risk_reasons.length > 0 && (
            <section>
              <h4 className="mb-1 text-[13px] font-semibold">Why the model flags this customer</h4>
              <p className="mb-2 text-[12px] text-muted-foreground">Top factors pushing predicted inactivity up (SHAP contributions, log-odds).</p>
              <ul className="space-y-1.5 text-[13px]">
                {c.risk_reasons.map((r) => (
                  <li key={r.feature} className="flex items-start justify-between gap-3 rounded-md bg-muted/60 px-2.5 py-1.5">
                    <span>{r.description} <span className="text-muted-foreground">= {fmt.num(r.value, 2)}</span></span>
                    <span className="tabular shrink-0 font-medium text-danger">+{r.shap.toFixed(3)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {data.segment && (
            <section className="rounded-md border p-3">
              <h4 className="text-[13px] font-semibold">Recommended approach for {data.segment.segment}</h4>
              <p className="mt-1 text-[13px] leading-5 text-muted-foreground">{data.segment.strategy}</p>
            </section>
          )}
          <section>
            <h4 className="mb-2 text-[13px] font-semibold">Offer history</h4>
            <Table
              dense
              caption="Offers received by this customer"
              rows={data.offers}
              rowKey={(r, i) => `${r.offer_code}-${i}`}
              columns={[
                { key: 'day', header: 'Day', render: (r) => Math.floor(r.received_hour / 24) + 1 },
                { key: 'offer_label', header: 'Offer', render: (r) => <span><span className="font-mono text-[12px] text-muted-foreground">{r.offer_code}</span> {r.offer_label}</span> },
                { key: 'outcome', header: 'Outcome', render: (r) => <Badge variant={OUTCOME_VARIANT[r.outcome] ?? 'default'}>{r.outcome}</Badge> },
                { key: 'reward_cost', header: 'Reward', align: 'right', render: (r) => fmt.usd(r.reward_cost) },
              ]}
            />
          </section>
        </div>
      )}
    </Sheet>
  )
}
