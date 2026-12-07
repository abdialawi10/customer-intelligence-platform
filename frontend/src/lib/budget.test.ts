import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { optimizeGrid, saturatingReach, simulate, type Allocation, type Assumptions } from './budget'

interface Case { assumptions: Assumptions; allocation: Allocation; result: Record<string, unknown> }
const cases: Case[] = JSON.parse(readFileSync(resolve(__dirname, '../../../tests/fixtures/budget_parity.json'), 'utf8'))

function compare(ts: unknown, py: unknown, path: string) {
  if (py === null || py === undefined) {
    expect(ts ?? null, path).toBeNull()
  } else if (typeof py === 'number') {
    expect(ts as number, path).toBeCloseTo(py, 6)
  } else if (typeof py === 'object') {
    for (const [k, v] of Object.entries(py as Record<string, unknown>)) compare((ts as Record<string, unknown>)[k], v, `${path}.${k}`)
  } else {
    expect(ts, path).toEqual(py)
  }
}

describe('budget simulator parity with Python', () => {
  cases.forEach((c, i) => {
    it(`case ${i} matches backend/core/budget.py`, () => {
      compare(simulate(c.allocation, c.assumptions), c.result, 'result')
    })
  })
})

describe('budget simulator properties', () => {
  const a = cases[0].assumptions
  it('reach saturates at the audience size', () => {
    expect(saturatingReach(1e12, 500, 2)).toBeCloseTo(500)
    expect(saturatingReach(0, 500, 2)).toBe(0)
  })
  it('browser fallback optimizer stays within budget and beats an equal split on profit', () => {
    const best = optimizeGrid(a, 'profit')!
    const budget = a.total_budget - a.fixed_campaign_costs
    const spent = best.allocation.acquisition + best.allocation.retention + best.allocation.promotions
    expect(spent).toBeLessThanOrEqual(budget + 1e-6)
    const eq = simulate({ acquisition: budget / 3, retention: budget / 3, promotions: budget / 3 }, a)
    expect(best.net_profit).toBeGreaterThanOrEqual(eq.net_profit)
  })
  it('retention objective respects the profit floor', () => {
    const best = optimizeGrid(a, 'retention', 0)
    if (best) expect(best.net_profit).toBeGreaterThanOrEqual(0)
  })
})
