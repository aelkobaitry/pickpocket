import { StrictMode } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './table/table.css'
import './join/join.css'
import './join/rooms.css'
import './dialog/dialog.css'
import './lobby/lobby.css'
import './play/play.css'
import './motion/motion.css'
import './rules/rules.css'
// Last, since its rules sit on top of the others.
import './look.css'
import { feelPresses } from './motion/index.ts'
import { loadCardPictures } from './table/cardPictures.ts'

// Shared by the game and the test-only previews page, so both load the look the same way.
export function boot(screen: ReactNode) {
  createRoot(document.getElementById('root')!).render(<StrictMode>{screen}</StrictMode>)
  loadCardPictures()
  feelPresses(document)
}
