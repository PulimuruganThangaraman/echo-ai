import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { bootstrap } from './api/session'
import './style.css'

function render() {
  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
}

// Finds out whether the backend runs in multi-tenant mode and, if so, restores
// the session from the refresh cookie before the first screen is drawn.
bootstrap().catch(() => {}).finally(render)
