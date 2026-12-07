import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Area, Bar, Line, Pie, Scatter } from 'recharts'
import './index.css'
import App from './App'

// Respect the operating system's reduced-motion setting: disable chart animations.
if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
  for (const C of [Area, Bar, Line, Pie, Scatter]) {
    const c = C as unknown as { defaultProps?: Record<string, unknown> }
    c.defaultProps = { ...c.defaultProps, isAnimationActive: false }
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
