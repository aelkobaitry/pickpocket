import type { CardDef } from './cards'
import { CARD_DEFS } from './cards'
import type { RngState } from './rng'
import { shuffle } from './rng'

export interface Card {
  id: string
  kind: string
}

export interface DeckConfig {
  handSize: number
  pilePerPlayer: number
  minPlayers: number
  maxPlayers: number
}

export const DEFAULT_DECK_CONFIG: DeckConfig = {
  handSize: 7,
  pilePerPlayer: 6,
  minPlayers: 3,
  maxPlayers: 8,
}

export function deckSize(players: number, config: DeckConfig = DEFAULT_DECK_CONFIG): number {
  return players * (config.handSize + config.pilePerPlayer)
}

// Largest-remainder split so the counts always add up to exactly `total`.
export function cardCounts(
  total: number,
  defs: readonly CardDef[] = CARD_DEFS,
): Map<string, number> {
  const weighted = defs.filter((def) => def.weight > 0)
  const weightSum = weighted.reduce((sum, def) => sum + def.weight, 0)
  if (weightSum <= 0) throw new Error('At least one card needs a positive weight')
  const exact = weighted.map((def) => (total * def.weight) / weightSum)
  const counts = exact.map(Math.floor)
  let left = total - counts.reduce((a, b) => a + b, 0)
  const order = exact
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index)
  for (const { index } of order) {
    if (left === 0) break
    counts[index]++
    left--
  }
  return new Map(weighted.map((def, i) => [def.kind, counts[i]]))
}

export interface Deal {
  hands: Card[][]
  drawPile: Card[]
}

export function dealGame(
  players: number,
  rng: RngState,
  config: DeckConfig = DEFAULT_DECK_CONFIG,
  defs: readonly CardDef[] = CARD_DEFS,
): [Deal, RngState] {
  if (!Number.isInteger(players) || players < config.minPlayers || players > config.maxPlayers) {
    throw new RangeError(`players must be ${config.minPlayers} to ${config.maxPlayers}`)
  }
  const counts = cardCounts(deckSize(players, config), defs)
  const kinds: string[] = []
  for (const [kind, count] of counts) {
    for (let i = 0; i < count; i++) kinds.push(kind)
  }
  const [mixed, afterKinds] = shuffle(kinds, rng)
  // Ids come from their own shuffle so a face-up card's id reveals neither its kind nor where it was dealt.
  const [labels, after] = shuffle(
    mixed.map((_, i) => `c${i + 1}`),
    afterKinds,
  )
  const shuffled: Card[] = mixed.map((kind, i) => ({ id: labels[i], kind }))
  const hands = Array.from({ length: players }, (_, seat) =>
    shuffled.slice(seat * config.handSize, (seat + 1) * config.handSize),
  )
  return [{ hands, drawPile: shuffled.slice(players * config.handSize) }, after]
}
