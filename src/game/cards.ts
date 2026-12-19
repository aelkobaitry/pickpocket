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
  | { type: 'take-skip'; count: number }
  | { type: 'reflect' }
  | { type: 'no-retreat'; plays: number }
  | { type: 'double' }
  | { type: 'extra-turn' }

export interface CardDef {
  kind: string
  name: string
  text: string
  rarity: Rarity
  targeting: Targeting
  effect: Effect
  // Optional extra plays this turn once the card resolves.
  mayPlay?: number
  // Copies of a deal that get the full-art picture. Looks only: no rule reads it.
  fullArt?: number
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
    fullArt: 2,
  },
  {
    kind: 'adrenaline-rush',
    name: 'Adrenaline Rush',
    text: 'Steal 1 random card from another player. You may play another card this turn.',
    rarity: 'rare',
    targeting: 'player',
    effect: { type: 'take-random', count: 1 },
    mayPlay: 1,
    fullArt: 1,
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
    kind: 'apprehend',
    name: 'Apprehend',
    text: 'Steal 1 random card from another player, then skip their next turn.',
    rarity: 'rare',
    targeting: 'player',
    effect: { type: 'take-skip', count: 1 },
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
  {
    kind: 'counterattack',
    name: 'Counterattack',
    text: "Play this when targeted by another player's card. That player becomes the target of their card as if you played it.",
    rarity: 'legendary',
    targeting: 'card',
    effect: { type: 'reflect' },
  },
  {
    kind: 'no-retreat',
    name: 'No Retreat',
    text: 'For the rest of game, you cannot draw cards from the draw or discard pile, but you can play two cards a turn (including this one).',
    rarity: 'legendary',
    targeting: 'self',
    effect: { type: 'no-retreat', plays: 2 },
  },
  {
    kind: 'dual-wield',
    name: 'Dual Wield',
    text: "Play this with another card to trigger that card's effect twice (target the same player if possible).",
    rarity: 'legendary',
    targeting: 'self',
    effect: { type: 'double' },
    fullArt: 1,
  },
  {
    kind: 'tactical-planning',
    name: 'Tactical Planning',
    text: 'Next turn, take an extra turn.',
    rarity: 'legendary',
    targeting: 'self',
    effect: { type: 'extra-turn' },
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

export function isCounterCard(kind: string): boolean {
  return cardDef(kind).effect.type === 'reflect'
}

export function isDoubleCard(kind: string): boolean {
  return cardDef(kind).effect.type === 'double'
}

// A card that only answers a window, or another Dual Wield, would do nothing twice.
export function canDouble(kind: string): boolean {
  const type = effectTypeOf(kind)
  return type !== undefined && type !== 'cancel' && type !== 'reflect' && type !== 'double'
}

// Undefined for a kind this build doesn't know, so code the browser also runs never throws on it.
export function effectTypeOf(kind: string): Effect['type'] | undefined {
  return BY_KIND.get(kind)?.effect.type
}

export function targetingOf(kind: string): Targeting | undefined {
  return BY_KIND.get(kind)?.targeting
}

// Browser only: false for a kind this build doesn't know, so an older build never throws on it.
// The engine stays strict and throws through cardDef.
export function needsTarget(kind: string): boolean {
  return BY_KIND.get(kind)?.targeting === 'player'
}
