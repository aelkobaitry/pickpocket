import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './table/table.css'
import './join/join.css'
import './lobby/lobby.css'
import './play/play.css'
import './motion/motion.css'
import './rules/rules.css'
import App from './App.tsx'

const root = createRoot(document.getElementById('root')!)
// ?preview shows the table with made-up data, for screenshots; it never talks to the server.
const preview = new URLSearchParams(window.location.search).get('preview')

if (preview === null) {
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
} else {
  void import('./preview/Preview.tsx').then(({ default: Preview }) =>
    root.render(
      <StrictMode>
        <Preview mode={preview} />
      </StrictMode>,
    ),
  )
}
