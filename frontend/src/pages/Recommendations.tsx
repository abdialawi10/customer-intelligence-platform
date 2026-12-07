import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Download, Search } from 'lucide-react'
import { downloadCsv, useApi } from '@/lib/api'
import type { Recommendation } from '@/lib/types'
import { PageHeader, Note } from '@/components/common'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/states'
import { useDebounced } from '@/lib/hooks'
import { cn } from '@/lib/utils'

interface RecResp { recommendations: Recommendation[]; roadmap: Record<string, { title: string; items: string[] }> }

const IMPACT: Record<string, { label: string; variant: 'primary' | 'warning' | 'outline' | 'default'; help: string }> = {
  observed_upper_bound: { label: 'Observed upper bound', variant: 'primary', help: 'Computed from the data; real results will be lower.' },
  scenario: { label: 'Scenario estimate', variant: 'warning', help: 'Depends on stated assumptions; validate with a test.' },
  requires_test: { label: 'Needs a test to size', variant: 'outline', help: 'Direction supported by data; size unknown until tested.' },
  enabler: { label: 'Enabler', variant: 'default', help: 'Makes other impacts measurable rather than creating revenue directly.' },
}
const PRIORITY_VARIANT: Record<string, 'danger' | 'warning' | 'default'> = { High: 'danger', Medium: 'warning', Low: 'default' }

export default function Recommendations() {
  const { data, error, reload } = useApi<RecResp>('/api/recommendations')
  const [category, setCategory] = useState('all')
  const [priority, setPriority] = useState('all')
  const [q, setQ] = useState('')
  const dq = useDebounced(q, 150)
  const { hash } = useLocation()

  useEffect(() => {
    if (!data || !hash) return
    const el = document.getElementById(hash.slice(1))
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      el.focus({ preventScroll: true })
    }
  }, [data, hash])

  const recs = useMemo(() => {
    const s = dq.trim().toLowerCase()
    return (data?.recommendations ?? []).filter((r) =>
      (category === 'all' || r.category === category) &&
      (priority === 'all' || r.priority === priority) &&
      (!s || [r.title, r.problem, r.action, ...r.supporting_data, ...r.kpis].join(' ').toLowerCase().includes(s)))
  }, [data, category, priority, dq])

  if (error && !data) return <ErrorState message={error} onRetry={reload} />
  if (!data) return <PageSkeleton />

  const categories = [...new Set(data.recommendations.map((r) => r.category))]
  const byId = Object.fromEntries(data.recommendations.map((r) => [r.id, r]))

  return (
    <div>
      <PageHeader
        title="Strategic Recommendations"
        eyebrow={<Badge variant="outline">{data.recommendations.length} recommendations · generated from the analysis</Badge>}
        description="Each recommendation states the problem, the evidence behind it, the action, and how the impact estimate was derived. None of these impacts has been achieved; they are estimates to validate with controlled tests."
        actions={<Button variant="outline" size="sm" onClick={() => downloadCsv('recommendations', undefined, data.recommendations.map((r) => ({ ...r, supporting_data: r.supporting_data.join(' | '), kpis: r.kpis.join(' | ') })))}><Download /> Export CSV</Button>}
      />

      <Card className="mb-4">
        <CardHeader title="30 / 60 / 90-day roadmap" description="Fix leakage and set up measurement first, so later budget moves are based on measured results." />
        <CardBody>
          <ol className="grid gap-3 md:grid-cols-3">
            {Object.entries(data.roadmap).map(([phase, p], i) => (
              <li key={phase} className="rounded-md border p-3">
                <div className="mb-2 flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-[12px] font-semibold text-primary-foreground">{i + 1}</span>
                  <span className="text-[13px] font-semibold">{p.title}</span>
                </div>
                <ul className="space-y-1.5">
                  {p.items.map((id) => byId[id] && (
                    <li key={id}>
                      <a href={`#${id}`} className="flex items-start gap-2 rounded text-[13px] hover:text-primary hover:underline">
                        <span className={cn('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', byId[id].priority === 'High' ? 'bg-danger' : 'bg-warning')} aria-hidden />
                        {byId[id].title}
                      </a>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </CardBody>
      </Card>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="relative">
          <span className="sr-only">Search recommendations</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search recommendations"
            className="h-9 w-64 rounded-md border bg-surface pl-8 pr-3 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </label>
        <Select label="Category" value={category} onValueChange={setCategory} options={[{ value: 'all', label: 'All categories' }, ...categories.map((c) => ({ value: c, label: c }))]} />
        <Select label="Priority" value={priority} onValueChange={setPriority} options={[{ value: 'all', label: 'All priorities' }, { value: 'High', label: 'High' }, { value: 'Medium', label: 'Medium' }, { value: 'Low', label: 'Low' }]} />
        <span className="ml-auto text-[12px] text-muted-foreground" aria-live="polite">{recs.length} shown</span>
      </div>

      {!recs.length ? <EmptyState title="No recommendations match" message="Clear the search or filters." /> : (
        <div className="space-y-3">
          {recs.map((r) => <RecCard key={r.id} r={r} active={hash === `#${r.id}`} />)}
        </div>
      )}

      <div className="mt-4">
        <Note>
          Impact labels: <strong className="font-medium text-foreground">Observed upper bound</strong> is computed from the data and assumes full effect;
          <strong className="font-medium text-foreground"> Scenario estimate</strong> depends on assumptions you can change on the Budget page;
          <strong className="font-medium text-foreground"> Needs a test</strong> means the direction is supported but the size is unknown.
        </Note>
      </div>
    </div>
  )
}

function RecCard({ r, active }: { r: Recommendation; active: boolean }) {
  const impact = IMPACT[r.impact_type] ?? IMPACT.requires_test
  return (
    <Card id={r.id} tabIndex={-1} className={cn('scroll-mt-20 outline-none transition-shadow', active && 'ring-2 ring-primary/50')}>
      <CardBody className="p-5">
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <Badge variant={PRIORITY_VARIANT[r.priority] ?? 'default'}>{r.priority} priority</Badge>
          <Badge variant="outline">{r.category}</Badge>
          <Badge variant="outline">Days {r.phase === 30 ? '1–30' : r.phase === 60 ? '31–60' : '61–90'}</Badge>
          <Badge variant="outline">{r.difficulty} effort</Badge>
        </div>
        <h2 className="text-[15px] font-semibold">{r.title}</h2>
        <div className="mt-3 grid gap-4 lg:grid-cols-3">
          <section>
            <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Problem</h3>
            <p className="text-[13px] leading-5">{r.problem}</p>
            <h3 className="mb-1 mt-3 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Evidence</h3>
            <ul className="list-disc space-y-0.5 pl-4 text-[13px] leading-5">{r.supporting_data.map((s, i) => <li key={i}>{s}</li>)}</ul>
          </section>
          <section>
            <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Action</h3>
            <p className="text-[13px] leading-5">{r.action}</p>
            <h3 className="mb-1 mt-3 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">KPIs to track</h3>
            <div className="flex flex-wrap gap-1">{r.kpis.map((k) => <Badge key={k} variant="default">{k}</Badge>)}</div>
          </section>
          <section className="rounded-md bg-muted/50 p-3">
            <div className="mb-1 flex items-center justify-between gap-2">
              <h3 className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Estimated impact</h3>
              <Badge variant={impact.variant} title={impact.help}>{impact.label}</Badge>
            </div>
            <p className="text-[14px] font-medium leading-5">{r.estimated_impact}</p>
            <p className="mt-2 text-[12px] leading-5 text-muted-foreground">{r.impact_basis}</p>
          </section>
        </div>
      </CardBody>
    </Card>
  )
}
