/**
 * API client.
 *
 * Live mode: requests go to VITE_API_URL (or the same origin / Vite proxy).
 * Snapshot mode: if the API is unreachable (e.g. a free-tier backend is asleep),
 * GET requests for default views fall back to a precomputed JSON snapshot
 * bundled with the frontend (public/snapshot). The UI shows a banner and
 * disables controls that need live queries.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''
const TIMEOUT_MS = 25_000

type Params = Record<string, string | number | null | undefined>

// ---- snapshot-mode store -----------------------------------------------------
let snapshotMode = false
const listeners = new Set<() => void>()
function setSnapshotMode(v: boolean) {
  if (snapshotMode !== v) {
    snapshotMode = v
    listeners.forEach((l) => l())
  }
}
export function useSnapshotMode() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => snapshotMode,
  )
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export function buildQuery(params?: Params) {
  const q = new URLSearchParams()
  Object.entries(params ?? {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') q.set(k, String(v))
  })
  const s = q.toString()
  return s ? `?${s}` : ''
}

export function snapshotKey(path: string) {
  return path.replace(/^\/api\//, '').replace(/[^a-z0-9]+/gi, '_')
}

async function fetchWithTimeout(url: string, init?: RequestInit) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    return await fetch(url, { ...init, signal: ctrl.signal })
  } finally {
    clearTimeout(t)
  }
}

async function loadSnapshot<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(`/snapshot/${snapshotKey(path)}.json`)
    if (!r.ok) return null
    return (await r.json()) as T
  } catch {
    return null
  }
}

export async function apiGet<T>(path: string, params?: Params): Promise<T> {
  const query = buildQuery(params)
  try {
    const r = await fetchWithTimeout(`${API_BASE}${path}${query}`)
    if (r.ok) {
      setSnapshotMode(false)
      return (await r.json()) as T
    }
    if (r.status < 500) {
      const body = await r.json().catch(() => ({}))
      throw new ApiError(typeof body.detail === 'string' ? body.detail : `Request failed (${r.status})`, r.status)
    }
    throw new ApiError(`Server error (${r.status})`, r.status)
  } catch (err) {
    if (err instanceof ApiError && err.status < 500) throw err
    // Network failure, timeout or 5xx: try the bundled snapshot for unfiltered views.
    if (!query) {
      const snap = await loadSnapshot<T>(path)
      if (snap) {
        setSnapshotMode(true)
        return snap
      }
    }
    if (snapshotMode) throw new ApiError('This view needs the live API, which is currently unavailable. Clear the filters to see the snapshot.', 503)
    throw err instanceof Error ? err : new Error('Network error')
  }
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const r = await fetchWithTimeout(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!r.ok) {
    const b = await r.json().catch(() => ({}))
    const detail = Array.isArray(b.detail) ? b.detail.map((d: { msg: string }) => d.msg).join('; ') : b.detail
    throw new ApiError(detail || `Request failed (${r.status})`, r.status)
  }
  setSnapshotMode(false)
  return (await r.json()) as T
}

export function exportUrl(name: string, params?: Params) {
  return `${API_BASE}/api/export/${name}.csv${buildQuery(params)}`
}

export const REPORT_URL = `${API_BASE}/api/report/executive.pdf`
export const STATIC_REPORT_URL = '/executive_report.pdf'

export function useApi<T>(path: string | null, params?: Params) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState<boolean>(!!path)
  const key = path ? path + buildQuery(params) : null
  const reqId = useRef(0)

  const load = useCallback(() => {
    if (!path) return
    const id = ++reqId.current
    setLoading(true)
    setError(null)
    apiGet<T>(path, params)
      .then((d) => id === reqId.current && setData(d))
      .catch((e: Error) => id === reqId.current && setError(e.message))
      .finally(() => id === reqId.current && setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(load, [load])
  return { data, error, loading, reload: load }
}

/** Download a CSV from the API; falls back to a client-side CSV when rows are provided. */
export async function downloadCsv(name: string, params?: Params, fallbackRows?: Record<string, unknown>[]) {
  try {
    const r = await fetchWithTimeout(exportUrl(name, params))
    if (!r.ok) throw new Error(String(r.status))
    saveBlob(await r.blob(), `${name}.csv`)
  } catch (e) {
    if (!fallbackRows?.length) throw e
    saveBlob(new Blob([toCsv(fallbackRows)], { type: 'text/csv' }), `${name}.csv`)
  }
}

export function toCsv(rows: Record<string, unknown>[]) {
  const cols = Object.keys(rows[0] ?? {})
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n')
}

export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
