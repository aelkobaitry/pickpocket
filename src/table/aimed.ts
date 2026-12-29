import { hitSeatsAmong } from '../game/index.js'
import type { PlayerView } from '../game/index.js'
import { UNCONFIRMED_AT } from '../motion/index.ts'

// Whoever the card in play is aimed at now, once any answer has turned or cancelled it. A card that
// hits everyone is aimed at no one.
export function aimedSeats(game: PlayerView): string[] {
  const { phase, seats } = game
  if (phase.kind === 'choice') return phase.strike.target ? [phase.strike.target] : []
  if (phase.kind === 'window') {
    const hit = hitSeatsAmong(seats, phase.played, phase.alibis)
    return phase.played.target || phase.alibis.length > 0 ? hit : []
  }
  // Your own play, before the server has opened its window.
  const last = game.log.at(-1)
  return phase.kind === 'play' && last?.type === 'play' && last.at === UNCONFIRMED_AT && last.target
    ? hitSeatsAmong(seats, last, [])
    : []
}
