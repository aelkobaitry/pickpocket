export type Targeting = 'player' | 'everyone-else' | 'self' | 'card'

export type Rarity = 'common' | 'rare' | 'legendary'

export const RARITIES: readonly Rarity[] = ['common', 'rare', 'legendary']

export type Effect =
  | { type: 'take-chosen'; count: number }
  | { type: 'take-random'; count: number }
  | { type: 'collect'; each: number }
  | { type: 'discard-random'; count: number; floor?: number }
  | { type: 'rough-up'; discard: number; steal: number }
  | { type: 'loot'; count: number }
  | { type: 'explode'; each: number }
  | { type: 'draw-discard'; count: number; dropHand?: boolean }
  | { type: 'shield' }
  | { type: 'cancel' }

export interface CardDef {
  kind: string
  name: string
  text: string
  rarity: Rarity
  targeting: Targeting
  effect: Effect
  // Optional extra plays this turn once the card resolves.
  mayPlay?: number
}

// Names and texts as the owner wrote them on the card templates.
export const CARD_DEFS: readonly CardDef[] = [
  {
    kind: 'pickpocket',
    name: 'Pickpocket',
    text: "Look at another player's hand and steal 1 card.",
    rarity: 'common',
    targeting: 'player',
    effect: { type: 'take-chosen', count: 1 },
  },
  {
    kind: 'burgle',
    name: 'Burgle',
    text: 'Steal 2 random cards from another player.',
    rarity: 'common',
    targeting: 'player',
    effect: { type: 'take-random', count: 2 },
  },
  {
    kind: 'burn',
    name: 'Burn',
    text: 'Take 3 random cards from another player and discard them.',
    rarity: 'common',
    targeting: 'player',
    effect: { type: 'discard-random', count: 3 },
  },
  {
    kind: 'city-tax',
    name: 'City Tax',
    text: 'Every other player must give you 1 card of their choice.',
    rarity: 'common',
    targeting: 'everyone-else',
    effect: { type: 'collect', each: 1 },
  },
  {
    kind: 'scavenge',
    name: 'Scavenge',
    text: 'Discard this card, then shuffle the discard pile and draw 2 cards from it.',
    rarity: 'common',
    targeting: 'self',
    effect: { type: 'draw-discard', count: 2 },
  },
  {
    kind: 'decoy-trap',
    name: 'Decoy Trap',
    text: 'Play at any time to counter the effect of another card (including all modifying cards with it).',
    rarity: 'common',
    targeting: 'card',
    effect: { type: 'cancel' },
  },
  {
    kind: 'giant-shield',
    name: 'Giant Shield',
    text: "You are immune to other player's card effects until your next turn.",
    rarity: 'common',
    targeting: 'self',
    effect: { type: 'shield' },
  },
  {
    kind: 'adrenaline-rush',
    name: 'Adrenaline Rush',
    text: 'Steal 1 random card from another player. You may play another card this turn.',
    rarity: 'rare',
    targeting: 'player',
    effect: { type: 'take-random', count: 1 },
    mayPlay: 1,
  },
  {
    kind: 'looting-spree',
    name: 'Looting Spree',
    text: 'Choose a card rarity, then steal 1 random card from another player. If it matches, repeat this effect on the same player.',
    rarity: 'rare',
    targeting: 'player',
    effect: { type: 'loot', count: 1 },
  },
  {
    kind: 'rough-em-up',
    name: 'Rough ’Em Up',
    text: 'Take 2 random cards from another player and discard them. If they still have more cards than you, steal 1 random card from them.',
    rarity: 'rare',
    targeting: 'player',
    effect: { type: 'rough-up', discard: 2, steal: 1 },
  },
  {
    kind: 'purify',
    name: 'Purify',
    text: 'Take up to 4 random cards from another player and discard them. This cannot reduce their hand below 3 cards.',
    rarity: 'rare',
    targeting: 'player',
    effect: { type: 'discard-random', count: 4, floor: 3 },
  },
  {
    kind: 'corpse-explosion',
    name: 'Corpse Explosion',
    text: 'Take 1 random card from every other player and discard them. If this eliminates a player, repeat this effect.',
    rarity: 'rare',
    targeting: 'everyone-else',
    effect: { type: 'explode', each: 1 },
  },
  {
    kind: 'raise-dead',
    name: 'Raise Dead',
    text: 'Discard your hand, then shuffle the discard pile and draw 6 cards.',
    rarity: 'legendary',
    targeting: 'self',
    effect: { type: 'draw-discard', count: 6, dropHand: true },
  },
]

const BY_KIND = new Map(CARD_DEFS.map((def) => [def.kind, def]))

export function cardDef(kind: string): CardDef {
  const def = BY_KIND.get(kind)
  if (!def) throw new Error(`Unknown card kind: ${kind}`)
  return def
}

export function isCardKind(kind: unknown): kind is string {
  return typeof kind === 'string' && BY_KIND.has(kind)
}

export function isCancelCard(kind: string): boolean {
  return cardDef(kind).effect.type === 'cancel'
}

// Browser only: false for a kind this build doesn't know, so an older build never throws on it.
// The engine stays strict and throws through cardDef.
export function needsTarget(kind: string): boolean {
  return BY_KIND.get(kind)?.targeting === 'player'
}
