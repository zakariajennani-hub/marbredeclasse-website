import { StrictMode, createElement, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
const isOffer = /^\/offers\/14\/?$/.test(location.pathname)
const page = lazy(() => isOffer ? import('./pages/Offer14.jsx') : import('./App.jsx'))

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Suspense fallback={null}>{createElement(page)}</Suspense>
  </StrictMode>,
)
