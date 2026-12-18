export type Targeting = 'player' | 'everyone-else' | 'self' | 'card'

export type Effect =
  | { type: 'take-chosen'; count: number }
  | { type: 'take-random'; count: number }
  | { type: 'collect'; each: number }
  | { type: 'burn-chosen'; count: number }
  | { type: 'shield' }
  | { type: 'extra-plays'; plays: number }
  | { type: 'cancel' }

export interface CardDef {
  kind: string
  name: string
  text: string
  weight: number
  targeting: Targeting
  effect: Effect
}

export const CARD_DEFS: readonly CardDef[] = [
  {
    kind: 'rummage',
    name: 'Rummage',
    text: "Look at a player's hand and take one card of your choice.",
    weight: 3,
    targeting: 'player',
    effect: { type: 'take-chosen', count: 1 },
  },
  {
    kind: 'snatch',
    name: 'Snatch',
    text: "Take two cards at random from a player's hand.",
    weight: 3,
    targeting: 'player',
    effect: { type: 'take-random', count: 2 },
  },
  {
    kind: 'shakedown',
    name: 'Shakedown',
    text: 'Every other player gives you one card of their choice.',
    weight: 3,
    targeting: 'everyone-else',
    effect: { type: 'collect', each: 1 },
  },
  {
    kind: 'torch',
    name: 'Torch',
    text: 'A player you choose burns three cards from their hand. They pick which.',
    weight: 3,
    targeting: 'player',
    effect: { type: 'burn-chosen', count: 3 },
  },
  {
    kind: 'watchdog',
    name: 'Watchdog',
    text: 'Until your next turn starts, nobody can target you and nobody can make you give them cards.',
    weight: 3,
    targeting: 'self',
    effect: { type: 'shield' },
  },
  {
    kind: 'lie-low',
    name: 'Lie Low',
    text: 'Nothing happens now. Next turn you play two cards.',
    weight: 3,
    targeting: 'self',
    effect: { type: 'extra-plays', plays: 1 },
  },
  {
    kind: 'alibi',
    name: 'Alibi',
    text: "Play it any time a card's countdown is running to cancel that card, even another Alibi.",
    weight: 1,
    targeting: 'card',
    effect: { type: 'cancel' },
  },
]

const BY_KIND = new Map(CARD_DEFS.map((def) => [def.kind, def]))

export function cardDef(kind: string): CardDef {
  const def = BY_KIND.get(kind)
  if (!def) throw new Error(`Unknown card kind: ${kind}`)
  return def
}

export function isCancelCard(kind: string): boolean {
  return cardDef(kind).effect.type === 'cancel'
}

// Browser only: false for a kind this build doesn't know, so an older build never throws on it.
// The engine stays strict and throws through cardDef.
export function needsTarget(kind: string): boolean {
  return BY_KIND.get(kind)?.targeting === 'player'
}
