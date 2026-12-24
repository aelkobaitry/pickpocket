import type { ReactNode } from 'react'
import type { PhaseView } from '../game/index.js'
import { TurnTimer } from '../play/TurnTimer.tsx'

const LONG_TITLE = 18

// One large line for what is happening, with the time left and what to do about it under it.
export function StatusTitle({ id, children }: { id?: string; children: string }) {
  return (
    <h2 id={id} className="status-title" data-long={children.length > LONG_TITLE || undefined}>
      {children}
    </h2>
  )
}

export function TurnStatus({
  title,
  phase,
  yourTurn,
  now,
  children,
}: {
  title: string
  phase: PhaseView
  yourTurn: boolean
  now: () => number
  children: ReactNode
}) {
  return (
    <>
      <StatusTitle>{title}</StatusTitle>
      <div className="status-line">
        <TurnTimer phase={phase} yourTurn={yourTurn} now={now} />
        {children}
      </div>
    </>
  )
}
