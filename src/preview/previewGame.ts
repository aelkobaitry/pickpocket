import { CARD_DEFS } from '../game/index.js'
import type { Card, PlayerView } from '../game/index.js'

export const PREVIEW_NAMES = ['Wren', 'Magpie', 'Fox', 'Raven', 'Otter', 'Badger', 'Heron', 'Lynx']
const COUNTS = [7, 5, 8, 3, 6, 7, 0]
const KINDS = CARD_DEFS.map((def) => def.kind)

export interface PreviewGame {
  game: PlayerView
  names: Record<string, string>
  hostId: string
}

// Made-up table: seat p1 has the turn, p2 hosts, p3 is shielded, p5 is away and p7 is out.
export function previewGame(players: number, { handSize = KINDS.length, watching = false } = {}) {
  const ids = Array.from({ length: players }, (_, i) => `p${i}`)
  const hand: Card[] = Array.from({ length: handSize }, (_, i) => ({
    id: `c${i + 1}`,
    kind: KINDS[i % KINDS.length],
  }))
  const game: PlayerView = {
    you: watching ? null : 'p0',
    hand: watching ? null : hand,
    seats: ids.map((id, i) => ({
      id,
      cardCount: i === 0 ? hand.length : COUNTS[i - 1],
      out: i === 7,
      shielded: i === 3,
      away: i === 5,
      extraPlays: 0,
    })),
    discard: [
      { id: 'c90', kind: 'torch' },
      { id: 'c91', kind: 'snatch' },
    ],
    drawCount: 23,
    turn: { seat: 'p1', playsLeft: 1 },
    finishOrder: [],
    phase: { kind: 'play', deadline: 0 },
    log: [],
    config: { turnMs: 60_000, windowMs: 7_000, choiceMs: 15_000, botDelayMs: 1_500 },
  }
  const names = Object.fromEntries(ids.map((id, i) => [id, PREVIEW_NAMES[i]]))
  return { game, names, hostId: 'p2' } satisfies PreviewGame
}
