import { CARD_DEFS } from '../game/index.js'
import type { Effect, Rarity } from '../game/index.js'

export type CardSize = 'small' | 'normal' | 'large'

export interface CardLook {
  name: string
  text: string
  effect: Effect['type'] | 'unknown'
  rarity: Rarity | null
  glyph: string
}

// Keyed by effect rather than card name, since names change often. U+FE0E keeps the suit
// symbols from turning into emoji on phones.
const GLYPHS: Record<Effect['type'], string> = {
  'take-chosen': '\u2666\uFE0E',
  'take-random': '\u2663\uFE0E',
  collect: '\u2660\uFE0E',
  'discard-random': '\u2665\uFE0E',
  'rough-up': '\u2726\uFE0E',
  loot: '\u2756\uFE0E',
  explode: '\u2739\uFE0E',
  'draw-discard': '\u21BB\uFE0E',
  shield: '\u2605\uFE0E',
  cancel: '\u2715\uFE0E',
  'take-skip': '\u29D7\uFE0E',
  reflect: '\u21C4\uFE0E',
  'no-retreat': '\u2691\uFE0E',
  double: '\u2694\uFE0E',
  'extra-turn': '\u00BB',
  'all-discard': '\u267B\uFE0E',
  'copy-chain': '\u21AF\uFE0E',
  swap: '\u2194\uFE0E',
  combo: '\u2737\uFE0E',
}

export const RARITY_NAMES: Record<Rarity, string> = {
  common: 'Common',
  rare: 'Rare',
  legendary: 'Legendary',
}

export function cardLook(kind: string): CardLook {
  const def = CARD_DEFS.find((d) => d.kind === kind)
  if (!def) return { name: kind, text: '', effect: 'unknown', rarity: null, glyph: '?' }
  return {
    name: def.name,
    text: def.text,
    effect: def.effect.type,
    rarity: def.rarity,
    glyph: GLYPHS[def.effect.type],
  }
}

// The name of the first card with this effect, so markers follow card renames.
export function effectName(effect: Effect['type']): string | null {
  return CARD_DEFS.find((d) => d.effect.type === effect)?.name ?? null
}

export function cardLabel(kind: string): string {
  const { name, text, rarity } = cardLook(kind)
  const label = rarity ? `${name}, ${RARITY_NAMES[rarity].toLowerCase()}` : name
  return text ? `${label}: ${text}` : label
}

export const plural = (count: number) => `${count} card${count === 1 ? '' : 's'}`
