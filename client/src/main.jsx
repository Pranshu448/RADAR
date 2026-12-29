import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

const workspace = /^\/(dashboard|brief|login)\/?$/.test(location.pathname)
const { default: Page } = await (workspace
  ? import('./workspace/Workspace.jsx')
  : import('./App.jsx'))
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Page />
  </StrictMode>,
)
