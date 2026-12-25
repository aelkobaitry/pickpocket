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
import { UiContext, uiVersion } from './v2/version.ts'

// Shared by the game and the test-only previews page, so both load the look the same way.
export function boot(screen: ReactNode) {
  const root = createRoot(document.getElementById('root')!)
  let ui = uiVersion(window.location.search)

  function show() {
    root.render(
      <StrictMode>
        <UiContext value={ui}>{screen}</UiContext>
      </StrictMode>,
    )
  }

  if (ui === 'v2') {
    document.documentElement.dataset.ui = 'v2'
    void import('./v2/styles.ts')
      .catch(() => {
        ui = 'v1'
        delete document.documentElement.dataset.ui
      })
      .then(show)
  } else {
    show()
  }
}
