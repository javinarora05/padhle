import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Self-hosted font (no third-party requests: the app is privacy-first).
import '@fontsource-variable/plus-jakarta-sans'
import App from './App'
import './styles/index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
