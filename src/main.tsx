import { StrictMode } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './table/table.css'
import './join/join.css'
import './lobby/lobby.css'
import './play/play.css'
import './motion/motion.css'
import './rules/rules.css'
import App from './App.tsx'
import { UiContext, uiVersion } from './v2/version.ts'

const root = createRoot(document.getElementById('root')!)
const ui = uiVersion(window.location.search)
// ?preview shows the table with made-up data, for screenshots; it never talks to the server.
const preview = new URLSearchParams(window.location.search).get('preview')

function show(screen: ReactNode) {
  root.render(
    <StrictMode>
      <UiContext value={ui}>{screen}</UiContext>
    </StrictMode>,
  )
}

function start() {
  if (preview === null) {
    show(<App />)
  } else {
    void import('./preview/Preview.tsx').then(({ default: Preview }) =>
      show(<Preview mode={preview} />),
    )
  }
}

if (ui === 'v2') {
  document.documentElement.dataset.ui = 'v2'
  // Its styles sit on top of the ones above, so without them the current look still works.
  void import('./v2/styles.ts').catch(() => undefined).then(start)
} else {
  start()
}
