import { useMemo, useState } from 'react'
import { ArrowDownUp, Download } from 'lucide-react'
import { Bar as RBar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { downloadCsv, useApi, useSnapshotMode } from '@/lib/api'
import { fmt } from '@/lib/format'
import { OFFER_TYPE_COLOR, SEGMENT_ORDER, segmentColor } from '@/lib/colors'
import { ChartTooltip, Kpi, Legend, Note, PageHeader, Table } from '@/components/common'
import { useMeta } from '@/lib/filters'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { InfoTip } from '@/components/ui/tooltip'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/states'
import { cn } from '@/lib/utils'

interface OfferRow {
  offer_code: string; offer_label: string; offer_type: string; reward: number; difficulty: number; duration_days: number
  received: number; view_rate: number; completion_rate: number | null; conversion_rate: number; conversions: number; completions: number
  unviewed_completion_share: number | null; reward_cost: number; cost_per_conversion: number | null; converted_window_spend: number
  break_even_incrementality: number | null; channels?: string[]
}
interface Funnel {
  received: number; view_rate: number; completion_rate: number | null; conversion_rate: number; conversions: number; completions: number
  unviewed_completion_share: number | null; reward_cost: number; unviewed_reward_cost: number; cost_per_conversion: number | null
  break_even_incrementality: number | null; purchase_rate_viewed: number; purchase_rate_not_viewed: number
  avg_window_spend_viewed: number; avg_window_spend_not_viewed: number
}
interface PromoResp {
  totals: Funnel
  by_offer: (OfferRow & Funnel)[]
  by_type: (Funnel & { offer_type: string })[]
  by_channel: (Funnel & { channel: string; included: boolean })[]
  by_demographic: Record<'gender' | 'age_band' | 'income_band', { group: string; offer_type: string; received: number; view_rate: number; conversion_rate: number }[]>
  by_segment_offer: { segment: string; offer_code: string; offer_label: string; offer_type: string; received: number; view_rate: number; conversion_rate: number; unviewed_completion_share: number | null; break_even_incrementality: number | null }[]
  best_offer_by_segment: { segment: string; highest_conversion_offer: string; highest_conversion_rate: number; most_efficient_offer: string | null; most_efficient_break_even: number | null }[]
  assumed_margin: number
  definitions: Record<string, string>
  causal_caveat: string
  filtered_by_offer: OfferRow[]
  is_filtered: boolean
}

const TYPE_LABEL: Record<string, string> = { bogo: 'BOGO', discount: 'Discount', informational: 'Informational' }
const TYPES = ['bogo', 'discount', 'informational']
type SortKey = 'offer_code' | 'received' | 'view_rate' | 'conversion_rate' | 'unviewed_completion_share' | 'cost_per_conversion' | 'break_even_incrementality'

export default function Promotions() {
  const [f, setF] = useState({ segment: 'all', gender: 'all', age_band: 'all', income_band: 'all' })
  const { data, error, loading, reload } = useApi<PromoResp>('/api/promotions', f)
  const { data: meta } = useMeta()
  const snapshot = useSnapshotMode()
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'conversion_rate', desc: true })
  const [demo, setDemo] = useState<'gender' | 'age_band' | 'income_band'>('age_band')

  const offers = useMemo(() => data?.filtered_by_offer ?? [], [data])
  const totals = useMemo(() => {
    if (!offers.length) return null
    const s = (k: keyof OfferRow) => offers.reduce((t, r) => t + ((r[k] as number) || 0), 0)
    const received = s('received'), conversions = s('conversions'), completions = s('completions'), reward = s('reward_cost')
    const viewed = offers.reduce((t, r) => t + r.view_rate * r.received, 0)
    const unviewed = offers.reduce((t, r) => t + (r.unviewed_completion_share ?? 0) * r.completions, 0)
    const spend = offers.filter((r) => r.offer_type !== 'informational').reduce((t, r) => t + (r.converted_window_spend || 0), 0)
    return {
      received, conversions, reward,
      view_rate: received ? viewed / received : 0,
      conversion_rate: received ? conversions / received : 0,
      unviewed_share: completions ? unviewed / completions : null,
      cost_per_conversion: conversions ? reward / conversions : null,
      break_even: spend && data ? reward / (spend * data.assumed_margin) : null,
    }
  }, [offers, data])

  const sorted = useMemo(() => {
    const rows = [...offers]
    rows.sort((a, b) => {
      const x = a[sort.key], y = b[sort.key]
      if (x === null || x === undefined) return 1
      if (y === null || y === undefined) return -1
      const c = typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number)
      return sort.desc ? -c : c
    })
    return rows
  }, [offers, sort])

  if (error && !data) return <ErrorState message={error} onRetry={reload} />
  if (!data) return <PageSkeleton />

  const opt = (label: string, vals: string[] = []) => [{ value: 'all', label: `All ${label}` }, ...vals.map((v) => ({ value: v, label: v }))]
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v })
  const isFiltered = Object.values(f).some((v) => v !== 'all')
  const header = (key: SortKey, label: React.ReactNode, term?: string) => (
    <span className="inline-flex items-center gap-1">
      <button type="button" onClick={() => setSort({ key, desc: sort.key === key ? !sort.desc : key !== 'offer_code' })}
        className="inline-flex items-center gap-1 hover:text-foreground" aria-label={`Sort by ${typeof label === 'string' ? label : key}`}
        aria-pressed={sort.key === key}>
        {label}<ArrowDownUp className={cn('h-3 w-3', sort.key === key ? 'opacity-100' : 'opacity-30')} />
      </button>
      {term && <InfoTip term={term} />}
    </span>
  )

  const allTag = isFiltered ? <Badge variant="outline" title="Filters apply to the KPIs and offer table only">All customers</Badge> : undefined
  const social = data.by_channel.filter((c) => c.channel === 'social')
  const socialIn = social.find((c) => c.included), socialOut = social.find((c) => !c.included)

  return (
    <div>
      <PageHeader
        title="Promotional Campaign Intelligence"
        eyebrow={<><Badge variant="outline">10 offers · 76,277 offers sent · 30 days</Badge><Badge variant="warning">Observational, not causal</Badge></>}
        description="How each offer performed from send to view to redemption, which audiences respond, and where reward spend goes to customers who never saw the offer. An offer counts as converted only if it was viewed before it was completed."
        actions={<Button variant="outline" size="sm" onClick={() => downloadCsv('offers', undefined, offers as never)}><Download /> Export offers</Button>}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border bg-surface p-3">
        <Select label="Segment" value={f.segment} onValueChange={set('segment')} options={opt('segments', meta?.filters.segment)} disabled={snapshot} />
        <Select label="Gender" value={f.gender} onValueChange={set('gender')} options={opt('genders', meta?.filters.gender)} disabled={snapshot} />
        <Select label="Age" value={f.age_band} onValueChange={set('age_band')} options={opt('ages', meta?.filters.age_band)} disabled={snapshot} />
        <Select label="Income" value={f.income_band} onValueChange={set('income_band')} options={opt('incomes', meta?.filters.income_band)} disabled={snapshot} />
        {isFiltered && <Button variant="ghost" size="sm" onClick={() => setF({ segment: 'all', gender: 'all', age_band: 'all', income_band: 'all' })}>Clear</Button>}
        <span className="ml-auto text-[12px] text-muted-foreground" aria-live="polite">{loading ? 'Updating…' : isFiltered ? 'KPIs and offer table reflect the filters' : 'All customers'}</span>
      </div>

      {!totals ? <EmptyState title="No offers match these filters" message="Try a broader audience." /> : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Kpi label="Offers received" value={fmt.num(totals.received)} source="observed" />
          <Kpi label="View rate" value={fmt.pct(totals.view_rate, 1)} sub="viewed within validity" />
          <Kpi label="Influenced conversion" term="promo" value={fmt.pct(totals.conversion_rate, 1)} sub={`${fmt.num(totals.conversions)} conversions`} />
          <Kpi label="Completed without viewing" term="unviewed" value={fmt.pct(totals.unviewed_share, 1)} sub="of completions" />
          <Kpi label="Reward cost per conversion" value={fmt.usd(totals.cost_per_conversion, 2)} sub={`${fmt.usd(totals.reward)} rewards paid`} />
          <Kpi label="Break-even incrementality" term="break_even_incr" value={fmt.pct(totals.break_even, 0)} sub={`at ${fmt.pct(data.assumed_margin, 0)} assumed margin`} />
        </div>
      )}

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Funnel by offer type" action={allTag} description="Share of offers sent that were viewed, completed, and converted after a view. Informational offers have no completion step." />
          <CardBody>
            <Legend items={[{ label: 'Viewed', color: 'var(--chart-2)' }, { label: 'Completed', color: 'var(--chart-muted)' }, { label: 'Converted after view', color: 'var(--chart-1)' }]} />
            <div className="mt-2 h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.by_type.map((t) => ({ name: TYPE_LABEL[t.offer_type], viewed: t.view_rate, completed: t.completion_rate, converted: t.conversion_rate }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2} barCategoryGap="22%">
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="name" tickLine={false} axisLine={false} />
                  <YAxis tickLine={false} axisLine={false} width={40} tickFormatter={(v) => fmt.pct(v, 0)} domain={[0, 1]} />
                  <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} content={<ChartTooltip valueFormatter={(v) => fmt.pct(v, 1)} />} />
                  <RBar dataKey="viewed" name="Viewed" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                  <RBar dataKey="completed" name="Completed" fill="var(--chart-muted)" radius={[4, 4, 0, 0]} />
                  <RBar dataKey="converted" name="Converted after view" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-[12px] text-muted-foreground">
              Discounts complete more often than they convert because many are redeemed without being opened:
              {' '}{fmt.pct(data.by_type.find((t) => t.offer_type === 'discount')?.unviewed_completion_share, 0)} of discount completions had no prior view.
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Channel: offers sent with vs without social" action={allTag} description="Each offer is sent through a fixed channel mix, so this compares offers rather than a controlled channel test." />
          <CardBody>
            {socialIn && socialOut && (
              <Table
                caption="Social channel comparison"
                rows={[{ name: 'Includes social', ...socialIn }, { name: 'No social', ...socialOut }]}
                rowKey={(r) => r.name}
                columns={[
                  { key: 'name', header: '', render: (r) => <span className="font-medium">{r.name}</span> },
                  { key: 'received', header: 'Sent', align: 'right', render: (r) => fmt.num(r.received) },
                  { key: 'view', header: 'View rate', align: 'right', render: (r) => fmt.pct(r.view_rate, 1) },
                  { key: 'conv', header: 'Conversion', align: 'right', render: (r) => fmt.pct(r.conversion_rate, 1) },
                  { key: 'unv', header: 'Unviewed compl.', align: 'right', render: (r) => fmt.pct(r.unviewed_completion_share, 1) },
                ]}
              />
            )}
            {socialIn && socialOut && (
              <Note>
                Offers that include social are viewed {fmt.pct(socialIn.view_rate, 0)} of the time versus {fmt.pct(socialOut.view_rate, 0)} without it,
                and convert at {fmt.pct(socialIn.conversion_rate, 0)} versus {fmt.pct(socialOut.conversion_rate, 0)}. Offers without social also differ in
                type and difficulty, so treat this as a strong lead for a channel test, not proof.
              </Note>
            )}
            <div className="mt-3 grid grid-cols-2 gap-3 text-[13px]">
              <div className="rounded-md border p-3">
                <div className="text-[12px] text-muted-foreground">Purchase rate in window · viewed</div>
                <div className="tabular text-lg font-semibold">{fmt.pct(data.totals.purchase_rate_viewed, 1)}</div>
                <div className="text-[12px] text-muted-foreground">avg {fmt.usd(data.totals.avg_window_spend_viewed, 2)} spend</div>
              </div>
              <div className="rounded-md border p-3">
                <div className="text-[12px] text-muted-foreground">Purchase rate in window · not viewed</div>
                <div className="tabular text-lg font-semibold">{fmt.pct(data.totals.purchase_rate_not_viewed, 1)}</div>
                <div className="text-[12px] text-muted-foreground">avg {fmt.usd(data.totals.avg_window_spend_not_viewed, 2)} spend</div>
              </div>
            </div>
            <p className="mt-2 text-[12px] text-muted-foreground">Viewers are more engaged customers to begin with, so this gap overstates the offer's effect.</p>
          </CardBody>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title="Offer performance" description={isFiltered ? 'Filtered audience. Click a column to sort.' : 'All customers. Click a column to sort.'} />
        <CardBody>
          <Table
            caption="Performance by offer"
            rows={sorted}
            rowKey={(r) => r.offer_code}
            columns={[
              { key: 'offer', header: header('offer_code', 'Offer'), render: (r: OfferRow) => (
                <span className="flex items-center gap-2"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: OFFER_TYPE_COLOR[r.offer_type] }} />
                  <span><span className="font-medium">{r.offer_code}</span> <span className="text-muted-foreground">{r.offer_label}</span></span></span>) },
              { key: 'received', header: header('received', 'Sent'), align: 'right', render: (r: OfferRow) => fmt.num(r.received) },
              { key: 'view', header: header('view_rate', 'Viewed'), align: 'right', render: (r: OfferRow) => fmt.pct(r.view_rate, 1) },
              { key: 'conv', header: header('conversion_rate', 'Converted', 'promo'), align: 'right', render: (r: OfferRow) => <ConvCell v={r.conversion_rate} /> },
              { key: 'unv', header: header('unviewed_completion_share', 'Unviewed compl.', 'unviewed'), align: 'right', render: (r: OfferRow) => r.offer_type === 'informational' ? <span className="text-muted-foreground">n/a</span> : <span className={(r.unviewed_completion_share ?? 0) > 0.4 ? 'text-danger' : ''}>{fmt.pct(r.unviewed_completion_share, 0)}</span> },
              { key: 'cpc', header: header('cost_per_conversion', 'Reward / conv.'), align: 'right', render: (r: OfferRow) => r.offer_type === 'informational' ? <span className="text-muted-foreground">$0</span> : fmt.usd(r.cost_per_conversion, 2) },
              { key: 'be', header: header('break_even_incrementality', 'Break-even incr.', 'break_even_incr'), align: 'right', render: (r: OfferRow) => r.break_even_incrementality == null ? <span className="text-muted-foreground">n/a</span> : <span className={r.break_even_incrementality > 0.6 ? 'text-danger' : r.break_even_incrementality < 0.4 ? 'text-success' : ''}>{fmt.pct(r.break_even_incrementality, 0)}</span> },
            ]}
          />
          <p className="mt-3 text-[12px] text-muted-foreground">
            Break-even incrementality: the share of converted customers' offer-window spend that must be caused by the offer for the reward to pay back.
            Green under 40% is easier to justify; red over 60% is unlikely to pay back. Informational offers pay no reward.
          </p>
        </CardBody>
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader title="Conversion by segment and offer" action={allTag} description="Influenced conversion rate. Darker cells convert better. Hover for details." />
          <CardBody>
            <Heatmap rows={data.by_segment_offer} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Best offer per segment" action={allTag} description="Highest influenced conversion, and the reward offer with the lowest break-even incrementality." />
          <CardBody>
            <Table
              dense
              caption="Best offer per segment"
              rows={SEGMENT_ORDER.flatMap((s) => data.best_offer_by_segment.filter((b) => b.segment === s))}
              rowKey={(r) => r.segment}
              columns={[
                { key: 'seg', header: 'Segment', render: (r) => <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: segmentColor(r.segment) }} />{r.segment}</span> },
                { key: 'hc', header: 'Converts best', align: 'right', render: (r) => <span>{r.highest_conversion_offer} <span className="text-muted-foreground">{fmt.pct(r.highest_conversion_rate, 0)}</span></span> },
                { key: 'me', header: 'Most efficient', align: 'right', render: (r) => r.most_efficient_offer ? <span>{r.most_efficient_offer} <span className="text-muted-foreground">{fmt.pct(r.most_efficient_break_even, 0)}</span></span> : '–' },
              ]}
            />
          </CardBody>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader
          title="Response by demographic"
          description="Influenced conversion rate by offer type. Demographics are shown to tailor offers, not to target or exclude protected groups."
          action={<>{allTag}<Tabs value={demo} onValueChange={(v) => setDemo(v as typeof demo)}><TabsList>
            <TabsTrigger value="age_band">Age</TabsTrigger><TabsTrigger value="income_band">Income</TabsTrigger><TabsTrigger value="gender">Gender</TabsTrigger>
          </TabsList></Tabs></>}
        />
        <CardBody>
          <DemoChart rows={data.by_demographic[demo]} />
        </CardBody>
      </Card>

      <div className="mt-4 grid items-start gap-4 md:grid-cols-2">
        <Note tone="warning"><strong className="font-medium">Causal caveat.</strong> {data.causal_caveat}</Note>
        <Note>
          <strong className="font-medium text-foreground">Definitions.</strong>{' '}
          {Object.entries(data.definitions).map(([k, v]) => <span key={k} className="block"><span className="font-medium text-foreground">{k.replace(/_/g, ' ')}:</span> {v}</span>)}
        </Note>
      </div>
    </div>
  )
}

function ConvCell({ v }: { v: number }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="hidden h-1.5 w-14 rounded-full bg-muted sm:block" aria-hidden><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(v / 0.7, 1) * 100}%` }} /></span>
      {fmt.pct(v, 1)}
    </span>
  )
}

function Heatmap({ rows }: { rows: PromoResp['by_segment_offer'] }) {
  const codes = [...new Set(rows.map((r) => r.offer_code))].sort()
  const segs = SEGMENT_ORDER.filter((s) => rows.some((r) => r.segment === s))
  const max = Math.max(...rows.map((r) => r.conversion_rate), 0.01)
  const [hover, setHover] = useState<PromoResp['by_segment_offer'][number] | null>(null)
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full border-separate text-[12px]" style={{ borderSpacing: 2 }}>
          <caption className="sr-only">Influenced conversion rate by segment and offer</caption>
          <thead>
            <tr>
              <th scope="col" className="w-32" />
              {codes.map((c) => <th key={c} scope="col" className="px-1 pb-1 text-center font-medium text-muted-foreground">{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {segs.map((s) => (
              <tr key={s}>
                <th scope="row" className="whitespace-nowrap pr-2 text-left font-normal">{s}</th>
                {codes.map((c) => {
                  const r = rows.find((x) => x.segment === s && x.offer_code === c)
                  const t = r ? r.conversion_rate / max : 0
                  return (
                    <td key={c} tabIndex={0} onMouseEnter={() => setHover(r ?? null)} onFocus={() => setHover(r ?? null)} onMouseLeave={() => setHover(null)}
                      className="tabular h-9 min-w-[42px] rounded text-center outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      style={{ background: r ? `color-mix(in srgb, var(--chart-1) ${Math.round(8 + t * 82)}%, hsl(var(--surface)))` : undefined, color: t > 0.55 ? 'white' : undefined }}
                      aria-label={r ? `${s}, ${r.offer_label}: ${fmt.pct(r.conversion_rate, 1)} conversion` : 'No data'}>
                      {r ? Math.round(r.conversion_rate * 100) : '–'}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 min-h-[36px] text-[12px] text-muted-foreground" aria-live="polite">
        {hover ? (
          <span><span className="font-medium text-foreground">{hover.segment} · {hover.offer_label}</span>: {fmt.num(hover.received)} sent, {fmt.pct(hover.view_rate, 0)} viewed, {fmt.pct(hover.conversion_rate, 1)} converted
            {hover.unviewed_completion_share != null && <>, {fmt.pct(hover.unviewed_completion_share, 0)} of completions unviewed</>}
            {hover.break_even_incrementality != null && <>, break-even incrementality {fmt.pct(hover.break_even_incrementality, 0)}</>}.</span>
        ) : 'Values are conversion rates in percent. Offer codes: B = BOGO, D = discount, I = informational.'}
      </div>
    </div>
  )
}

function DemoChart({ rows }: { rows: { group: string; offer_type: string; received: number; conversion_rate: number }[] }) {
  const groups = [...new Set(rows.map((r) => r.group))]
  const data = groups.map((g) => {
    const o: Record<string, string | number> = { group: g }
    TYPES.forEach((t) => { const r = rows.find((x) => x.group === g && x.offer_type === t); if (r) { o[t] = r.conversion_rate; o[`${t}_n`] = r.received } })
    return o
  })
  return (
    <>
      <Legend items={TYPES.map((t) => ({ label: TYPE_LABEL[t], color: OFFER_TYPE_COLOR[t] }))} />
      <div className="mt-2 h-64">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2} barCategoryGap="20%">
            <CartesianGrid vertical={false} />
            <XAxis dataKey="group" tickLine={false} axisLine={false} interval={0} tick={{ fontSize: 11 }} />
            <YAxis tickLine={false} axisLine={false} width={40} tickFormatter={(v) => fmt.pct(v, 0)} />
            <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} content={<ChartTooltip valueFormatter={(v) => fmt.pct(v, 1)} />} />
            {TYPES.map((t) => (
              <RBar key={t} dataKey={t} name={TYPE_LABEL[t]} fill={OFFER_TYPE_COLOR[t]} radius={[4, 4, 0, 0]}>
                {data.map((_, i) => <Cell key={i} fill={OFFER_TYPE_COLOR[t]} />)}
              </RBar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  )
}
