import deckFile from '../../config/deck.json' with { type: 'json' }
import { CARD_DEFS, RARITIES } from '../game/index.js'
import type { CardDef, Rarity } from '../game/index.js'

export interface DeckEntry {
  def: CardDef
  copies: number
}

export interface RarityGroup {
  rarity: Rarity
  cards: DeckEntry[]
}

// The browser never sees the live deck_cards table, so it shows the deck the table was seeded with.
const COPIES: Readonly<Record<string, number>> = deckFile.cards

export const STANDARD_DECK: readonly DeckEntry[] = CARD_DEFS.filter(
  (def) => (COPIES[def.kind] ?? 0) > 0,
).map((def) => ({ def, copies: COPIES[def.kind] }))

// Switched off in the standard deck, but still cards the game knows.
export const SWITCHED_OFF: readonly CardDef[] = CARD_DEFS.filter(
  (def) => (COPIES[def.kind] ?? 0) === 0,
)

export const DECK_BY_RARITY: readonly RarityGroup[] = RARITIES.map((rarity) => ({
  rarity,
  cards: STANDARD_DECK.filter((entry) => entry.def.rarity === rarity),
})).filter((group) => group.cards.length > 0)

export const copiesText = (copies: number) =>
  `${copies} ${copies === 1 ? 'copy' : 'copies'} in the standard deck`
