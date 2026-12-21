import type { PhaseView } from '../game/index.js'
import { TurnTimer } from './TurnTimer.tsx'

// Over your hand while you have a card to play, in place of the header's turn line and timer.
export function TurnPill({
  text,
  phase,
  now,
}: {
  text: string
  phase: PhaseView
  now: () => number
}) {
  return (
    <p className="turn-pill">
      <span className="turn-pill-text">{text}</span>
      <TurnTimer phase={phase} yourTurn now={now} />
    </p>
  )
}
