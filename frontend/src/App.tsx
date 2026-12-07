import { lazy, Suspense, type ComponentType } from 'react'
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { TooltipProvider } from './components/ui/tooltip'
import { PageSkeleton } from './components/ui/states'

const Overview = lazy(() => import('./pages/Overview'))
const Customers = lazy(() => import('./pages/Customers'))
const Predictive = lazy(() => import('./pages/Predictive'))
const Forecast = lazy(() => import('./pages/Forecast'))
const Budget = lazy(() => import('./pages/Budget'))
const Promotions = lazy(() => import('./pages/Promotions'))
const Recommendations = lazy(() => import('./pages/Recommendations'))
const Methodology = lazy(() => import('./pages/Methodology'))

function NotFound() {
  return (
    <div className="py-20 text-center">
      <p className="text-sm font-medium">Page not found</p>
      <Link to="/" className="mt-2 inline-block text-[13px] text-primary underline-offset-4 hover:underline">Back to the executive overview</Link>
    </div>
  )
}

export default function App() {
  return (
    <TooltipProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            {[
              ['/', Overview], ['/customers', Customers], ['/predictive', Predictive], ['/forecast', Forecast],
              ['/budget', Budget], ['/promotions', Promotions], ['/recommendations', Recommendations], ['/methodology', Methodology],
            ].map(([path, C]) => {
              const Comp = C as ComponentType
              return <Route key={path as string} path={path as string} element={<Suspense fallback={<PageSkeleton />}><Comp /></Suspense>} />
            })}
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  )
}
