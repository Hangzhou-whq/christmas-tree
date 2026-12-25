import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App, { prewarmCameraOnLoad } from './App.tsx'

prewarmCameraOnLoad()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
