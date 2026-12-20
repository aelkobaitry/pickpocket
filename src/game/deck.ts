import { CARD_DEFS, isCardKind } from './cards.js'
import type { RngState } from './rng.js'
import { shuffle } from './rng.js'

export interface Card {
  id: string
  kind: string
  art?: 'full'
}

// Ids are shuffled labels, so this order shows nothing; a hand's own order shows what arrived when.
export function inIdOrder(cards: readonly Card[]): Card[] {
  return cards
    .slice()
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)) || a.id.localeCompare(b.id))
}

export interface DeckConfig {
  handSize: number
  pileSize: number
  minPlayers: number
  maxPlayers: number
}

export const DEFAULT_DECK_CONFIG: DeckConfig = {
  handSize: 7,
  pileSize: 12,
  minPlayers: 2,
  maxPlayers: 6,
}

export type DeckList = Readonly<Record<string, number>>

export const MAX_COPIES = 20

// Its message is shown to whoever edits the card pool, so it says what to fix.
export class DeckError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DeckError'
  }
}

export function parseDeck(value: unknown): DeckList {
  const file = value as { cards?: unknown } | null
  if (typeof file !== 'object' || file === null || Array.isArray(file)) {
    throw new DeckError('The deck file must be a JSON object with a "cards" list.')
  }
  const cards = file.cards
  if (typeof cards !== 'object' || cards === null || Array.isArray(cards)) {
    throw new DeckError('"cards" must be an object of card ids and copy counts.')
  }
  const deck: Record<string, number> = {}
  for (const [kind, copies] of Object.entries(cards)) {
    if (!isCardKind(kind)) {
      const known = CARD_DEFS.map((def) => def.kind).join(', ')
      throw new DeckError(`"${kind}" is not a card id. Card ids are: ${known}.`)
    }
    if (typeof copies !== 'number' || !Number.isInteger(copies) || copies < 0) {
      throw new DeckError(`"${kind}" needs a whole number of copies, 0 or more.`)
    }
    if (copies > MAX_COPIES) {
      throw new DeckError(`"${kind}" has ${copies} copies; the most is ${MAX_COPIES}.`)
    }
    deck[kind] = copies
  }
  if (deckTotal(deck) === 0) throw new DeckError('The deck has no cards in it.')
  return deck
}

export function deckTotal(deck: DeckList): number {
  return Object.values(deck).reduce((sum, copies) => sum + copies, 0)
}

export function checkDeal(
  deck: DeckList,
  players: number,
  config: DeckConfig = DEFAULT_DECK_CONFIG,
): void {
  if (!Number.isInteger(players) || players < config.minPlayers || players > config.maxPlayers) {
    throw new RangeError(`players must be ${config.minPlayers} to ${config.maxPlayers}`)
  }
  const total = deckTotal(deck)
  const needed = players * config.handSize
  if (total < needed) {
    throw new DeckError(
      `The deck has ${total} cards, but dealing ${config.handSize} to ${players} players needs ${needed}.`,
    )
  }
}

export interface Deal {
  hands: Card[][]
  drawPile: Card[]
}

export function dealGame(
  players: number,
  deck: DeckList,
  rng: RngState,
  config: DeckConfig = DEFAULT_DECK_CONFIG,
): [Deal, RngState] {
  checkDeal(deck, players, config)
  const faces: Omit<Card, 'id'>[] = []
  for (const def of CARD_DEFS) {
    for (let i = 0; i < (deck[def.kind] ?? 0); i++) {
      faces.push(i < (def.fullArt ?? 0) ? { kind: def.kind, art: 'full' } : { kind: def.kind })
    }
  }
  const [mixed, afterKinds] = shuffle(faces, rng)
  // Ids come from their own shuffle so a face-up card's id reveals neither its kind nor where it was dealt.
  const [labels, after] = shuffle(
    mixed.map((_, i) => `c${i + 1}`),
    afterKinds,
  )
  const shuffled: Card[] = mixed.map((face, i) => ({ id: labels[i], ...face }))
  const hands = Array.from({ length: players }, (_, seat) =>
    shuffled.slice(seat * config.handSize, (seat + 1) * config.handSize),
  )
  const dealt = players * config.handSize
  return [{ hands, drawPile: shuffled.slice(dealt, dealt + config.pileSize) }, after]
}
