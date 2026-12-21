import { applyAction } from '../game/engine.js'
import type { BlindChoice, GameState } from '../game/types.js'

// Answers every open face-down pick with its leftmost places, so a test that isn't about the
// pick sees the card run straight through without the timer.
export function pickLeftmost(state: GameState, now: number): GameState {
  let s = state
  while (s.phase.kind === 'choice') {
    const open = s.phase.choices.filter(
      (c): c is BlindChoice => c.kind === 'blind' && c.picked === undefined,
    )
    if (open.length === 0) return s
    const seat = open[0].seat
    const spots = open
      .filter((c) => c.seat === seat)
      .map((c) => Array.from({ length: c.count }, (_, i) => i))
    const result = applyAction(s, { type: 'choose', seat, spots }, now)
    if (!result.ok) throw new Error(`Expected ok, got ${result.error}`)
    s = result.state
  }
  return s
}

// The open face-down picks, as the engine holds them.
export function blindChoices(state: GameState): BlindChoice[] {
  if (state.phase.kind !== 'choice') return []
  return state.phase.choices.filter((c): c is BlindChoice => c.kind === 'blind' && !c.picked)
}
