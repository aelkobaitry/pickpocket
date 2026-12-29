import { hitSeatsAmong, windowOutcome } from '../game/index.js'
import type { PlayerView } from '../game/index.js'
import { UNCONFIRMED_AT } from '../motion/index.ts'

// Whoever the card in play is aimed at now, once any answer has turned or cancelled it. A card that
// hits everyone is aimed at no one.
export function aimedSeats(game: PlayerView): string[] {
  const { phase, seats } = game
  if (phase.kind === 'choice') {
    const { target } = phase.strike
    if (!target) return []
    // A card at two players picks from one, then the other.
    const from = phase.choices.flatMap((c) => (c.from && !c.answered ? [c.from] : []))
    return from.length > 0 ? from : [target]
  }
  if (phase.kind === 'window') {
    const { turned } = windowOutcome(phase.played, phase.alibis)
    return phase.played.target || turned ? hitSeatsAmong(seats, phase.played, phase.alibis) : []
  }
  // Your own play, before the server has opened its window.
  const last = game.log.at(-1)
  return phase.kind === 'play' && last?.type === 'play' && last.at === UNCONFIRMED_AT && last.target
    ? hitSeatsAmong(seats, last, [])
    : []
}
