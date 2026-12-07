type N = number | null | undefined

const isNum = (v: N): v is number => typeof v === 'number' && Number.isFinite(v)

export const fmt = {
  usd(v: N, digits = 0) {
    if (!isNum(v)) return '—'
    return v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: digits, minimumFractionDigits: digits })
  },
  gbp(v: N, digits = 0) {
    if (!isNum(v)) return '—'
    return v.toLocaleString('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: digits, minimumFractionDigits: digits })
  },
  compactUsd(v: N) {
    if (!isNum(v)) return '—'
    const a = Math.abs(v)
    const sign = v < 0 ? '-' : ''
    if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(2)}M`
    if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(1)}k`
    return `${sign}$${a.toFixed(0)}`
  },
  compactGbp(v: N) {
    if (!isNum(v)) return '—'
    const a = Math.abs(v)
    const sign = v < 0 ? '-' : ''
    if (a >= 1e6) return `${sign}£${(a / 1e6).toFixed(2)}M`
    if (a >= 1e3) return `${sign}£${(a / 1e3).toFixed(0)}k`
    return `${sign}£${a.toFixed(0)}`
  },
  pct(v: N, digits = 1) {
    if (!isNum(v)) return '—'
    return `${(v * 100).toFixed(digits)}%`
  },
  signedPct(v: N, digits = 1) {
    if (!isNum(v)) return '—'
    return `${v >= 0 ? '+' : ''}${(v * 100).toFixed(digits)}%`
  },
  num(v: N, digits = 0) {
    if (!isNum(v)) return '—'
    return v.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits })
  },
  dec(v: N, digits = 2) {
    if (!isNum(v)) return '—'
    return v.toFixed(digits)
  },
}

export function dayLabel(d: number) {
  return `Day ${d + 1}`
}
