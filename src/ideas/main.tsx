import type { ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import '../table/table.css'
import '../join/join.css'
import '../join/rooms.css'
import '../dialog/dialog.css'
import '../lobby/lobby.css'
import '../play/play.css'
import '../motion/motion.css'
import '../rules/rules.css'
import '../look.css'
import './ideas.css'
import { loadCardPictures } from '../table/cardPictures.ts'
import { FastDemo, LinesDemo, OpenDemo, SendDemo } from './chatDemos.tsx'
import { CopyDemo, DealDemo, PressDemo, SitDemo } from './lobbyDemos.tsx'
import { AimDemo, CancelDemo, LegendDemo, PlayDemo, WinDemo } from './table.tsx'
import { params } from './tools.ts'

const DEMOS: Record<string, ComponentType> = {
  play: PlayDemo,
  aim: AimDemo,
  deal: DealDemo,
  win: WinDemo,
  cancel: CancelDemo,
  legend: LegendDemo,
  send: SendDemo,
  open: OpenDemo,
  lines: LinesDemo,
  fast: FastDemo,
  press: PressDemo,
  sit: SitDemo,
  copy: CopyDemo,
}
const Demo = DEMOS[params.get('d') ?? 'play']
loadCardPictures()
createRoot(document.getElementById('root')!).render(<Demo />)
