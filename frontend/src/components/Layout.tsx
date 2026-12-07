import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  BarChart3, BookOpen, Brain, CircleDollarSign, FileDown, LayoutDashboard, Lightbulb, Menu, Moon, Sun, Tags, TrendingUp, Users, X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { STATIC_REPORT_URL, useSnapshotMode } from '@/lib/api'
import { Button } from './ui/button'

const NAV = [
  { to: '/', label: 'Executive Overview', icon: LayoutDashboard },
  { to: '/customers', label: 'Customer Intelligence', icon: Users },
  { to: '/predictive', label: 'Predictive Analytics', icon: Brain },
  { to: '/forecast', label: 'Revenue Forecasting', icon: TrendingUp },
  { to: '/budget', label: 'Budget Optimization', icon: CircleDollarSign },
  { to: '/promotions', label: 'Promotion Intelligence', icon: Tags },
  { to: '/recommendations', label: 'Strategic Recommendations', icon: Lightbulb },
  { to: '/methodology', label: 'Methodology', icon: BookOpen },
]

function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    try {
      localStorage.setItem('cip-theme', dark ? 'dark' : 'light')
    } catch {
      /* storage unavailable */
    }
  }, [dark])
  return [dark, setDark] as const
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-4 pb-5 pt-5">
        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <BarChart3 className="h-4 w-4" />
        </div>
        <div className="leading-tight">
          <div className="text-[13px] font-semibold">Customer Intelligence</div>
          <div className="text-2xs text-muted-foreground">Revenue growth platform</div>
        </div>
      </div>
      <ul className="flex-1 space-y-0.5 px-2">
        {NAV.map(({ to, label, icon: Icon }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={to === '/'}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] transition-colors',
                  isActive ? 'bg-primary-soft font-medium text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </NavLink>
          </li>
        ))}
      </ul>
      <div className="space-y-2 border-t px-4 py-4 text-2xs leading-4 text-muted-foreground">
        <p>
          Independent case study using public, <strong className="font-medium text-foreground">simulated</strong> Starbucks rewards data.
          Not affiliated with or endorsed by Starbucks Corporation.
        </p>
      </div>
    </nav>
  )
}

export function Layout() {
  const [dark, setDark] = useTheme()
  const [open, setOpen] = useState(false)
  const snapshot = useSnapshotMode()
  const location = useLocation()
  const current = NAV.find((n) => (n.to === '/' ? location.pathname === '/' : location.pathname.startsWith(n.to)))

  useEffect(() => {
    document.title = current ? `${current.label} · Customer Intelligence Platform` : 'Customer Intelligence Platform'
    window.scrollTo(0, 0)
  }, [current])

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm">
        Skip to content
      </a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r bg-surface lg:block">
        <Sidebar />
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-black/30" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 border-r bg-surface">
            <button className="absolute right-3 top-5 rounded p-1 text-muted-foreground hover:bg-accent" onClick={() => setOpen(false)} aria-label="Close navigation">
              <X className="h-4 w-4" />
            </button>
            <Sidebar onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}
      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex h-12 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur lg:px-8">
          <button className="rounded p-1.5 text-muted-foreground hover:bg-accent lg:hidden" onClick={() => setOpen(true)} aria-label="Open navigation">
            <Menu className="h-4 w-4" />
          </button>
          <div className="min-w-0 truncate text-[13px] text-muted-foreground">
            <span className="hidden sm:inline">Starbucks rewards case study · </span>
            <span className="font-medium text-foreground">{current?.label}</span>
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <Button variant="ghost" size="sm" asChild>
              <a href={STATIC_REPORT_URL} download>
                <FileDown /> <span className="hidden sm:inline">Executive report</span>
              </a>
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setDark(!dark)} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}>
              {dark ? <Sun /> : <Moon />}
            </Button>
          </div>
        </header>
        {snapshot && (
          <div role="status" className="border-b border-warning/30 bg-warning-soft px-4 py-2 text-[12px] lg:px-8">
            <strong className="font-medium">Snapshot mode.</strong> The live API is unreachable (free hosting may be waking up), so you are viewing
            precomputed results. Filters that need live queries are limited; the budget simulator still runs in your browser.
          </div>
        )}
        <main id="main" className="mx-auto max-w-[1400px] px-4 py-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
