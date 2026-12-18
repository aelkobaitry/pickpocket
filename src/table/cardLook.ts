import { CARD_DEFS } from '../game/index.js'
import type { Effect } from '../game/index.js'

export type CardSize = 'small' | 'normal' | 'large'

export interface CardLook {
  name: string
  text: string
  effect: Effect['type'] | 'unknown'
  glyph: string
}

// Keyed by effect rather than card name, since names change often. U+FE0E keeps the suit
// symbols from turning into emoji on phones.
const GLYPHS: Record<Effect['type'], string> = {
  'take-chosen': '\u2666\uFE0E',
  'take-random': '\u2663\uFE0E',
  collect: '\u2660\uFE0E',
  'burn-chosen': '\u2665\uFE0E',
  shield: '\u2605\uFE0E',
  'extra-plays': '\u263E\uFE0E',
  cancel: '\u2715\uFE0E',
}

export function cardLook(kind: string): CardLook {
  const def = CARD_DEFS.find((d) => d.kind === kind)
  if (!def) return { name: kind, text: '', effect: 'unknown', glyph: '?' }
  return { name: def.name, text: def.text, effect: def.effect.type, glyph: GLYPHS[def.effect.type] }
}

// The name of the first card with this effect, so markers follow card renames.
export function effectName(effect: Effect['type']): string | null {
  return CARD_DEFS.find((d) => d.effect.type === effect)?.name ?? null
}

export function cardLabel(kind: string): string {
  const { name, text } = cardLook(kind)
  return text ? `${name}: ${text}` : name
}

export const plural = (count: number) => `${count} card${count === 1 ? '' : 's'}`
