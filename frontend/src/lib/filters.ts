import { useApi } from './api'
import type { Meta } from './types'

export interface FilterState {
  day_start: number
  day_end: number
  gender: string
  age_band: string
  income_band: string
  segment: string
  cohort_year: string
}

export const DEFAULT_FILTERS: FilterState = { day_start: 0, day_end: 29, gender: 'all', age_band: 'all', income_band: 'all', segment: 'all', cohort_year: 'all' }

export function isDefault(f: Partial<FilterState>) {
  return Object.entries(f).every(([k, v]) => DEFAULT_FILTERS[k as keyof FilterState] === v)
}

export function useMeta() {
  return useApi<Meta>('/api/meta')
}
