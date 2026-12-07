import { RotateCcw } from 'lucide-react'
import { Select } from './ui/select'
import { Slider } from './ui/slider'
import { Button } from './ui/button'
import { useSnapshotMode } from '@/lib/api'
import { DEFAULT_FILTERS, isDefault, useMeta, type FilterState } from '@/lib/filters'

const opts = (label: string, values: (string | number)[] = []) => [
  { value: 'all', label: `All` },
  ...values.map((v) => ({ value: String(v), label: String(v) })),
].map((o) => ({ ...o, label: o.value === 'all' ? `All ${label}` : o.label }))

export function FilterBar({ value, onChange, show = ['days', 'gender', 'age_band', 'income_band', 'segment', 'cohort_year'] }: {
  value: FilterState
  onChange: (f: FilterState) => void
  show?: string[]
}) {
  const { data: meta } = useMeta()
  const snapshot = useSnapshotMode()
  const set = (k: keyof FilterState) => (v: string) => onChange({ ...value, [k]: v })
  const f = meta?.filters
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2 rounded-lg border bg-surface px-3 py-2.5">
      {show.includes('days') && (
        <div className="flex min-w-[240px] flex-1 items-center gap-3 pr-2 sm:max-w-sm">
          <span className="whitespace-nowrap text-[13px] text-muted-foreground">
            Days <span className="tabular font-medium text-foreground">{value.day_start + 1}–{value.day_end + 1}</span>
          </span>
          <Slider
            label="Day range"
            min={0}
            max={29}
            step={1}
            minStepsBetweenThumbs={1}
            value={[value.day_start, value.day_end]}
            onValueChange={([a, b]) => onChange({ ...value, day_start: a, day_end: b })}
            disabled={snapshot}
          />
        </div>
      )}
      {show.includes('gender') && <Select label="Gender" value={value.gender} onValueChange={set('gender')} options={opts('', f?.gender).map((o) => (o.value === 'all' ? { ...o, label: 'All' } : o))} disabled={snapshot} />}
      {show.includes('age_band') && <Select label="Age" value={value.age_band} onValueChange={set('age_band')} options={opts('', f?.age_band).map((o) => (o.value === 'all' ? { ...o, label: 'All' } : o))} disabled={snapshot} />}
      {show.includes('income_band') && <Select label="Income" value={value.income_band} onValueChange={set('income_band')} options={opts('', f?.income_band).map((o) => (o.value === 'all' ? { ...o, label: 'All' } : o))} disabled={snapshot} />}
      {show.includes('segment') && <Select label="Segment" value={value.segment} onValueChange={set('segment')} options={opts('', f?.segment).map((o) => (o.value === 'all' ? { ...o, label: 'All' } : o))} disabled={snapshot} />}
      {show.includes('cohort_year') && <Select label="Joined" value={value.cohort_year} onValueChange={set('cohort_year')} options={opts('', f?.cohort_year).map((o) => (o.value === 'all' ? { ...o, label: 'Any year' } : o))} disabled={snapshot} />}
      <Button variant="ghost" size="sm" onClick={() => onChange(DEFAULT_FILTERS)} disabled={isDefault(value)} className="ml-auto">
        <RotateCcw /> Reset
      </Button>
    </div>
  )
}
