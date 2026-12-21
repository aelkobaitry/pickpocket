import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CARD_DEFS } from '../src/game/index.js'

// The end-to-end specs find a card in a hand by its data-effect or data-kind. An effect that two
// kinds share picks whichever comes first: blind.spec once played an Adrenaline Rush (pick 1)
// where it wanted the Burgle (pick 2) that the rig gave, whenever the hand already held one.
const dir = join(import.meta.dirname, '../e2e')
const specs = readdirSync(dir)
  .filter((file) => file.endsWith('.ts'))
  .map((file) => ({ file, text: readFileSync(join(dir, file), 'utf8') }))

function selected(attribute: string): { file: string; value: string }[] {
  const pattern = new RegExp(`${attribute}="([a-z-]+)"`, 'g')
  return specs.flatMap(({ file, text }) =>
    [...text.matchAll(pattern)].map((match) => ({ file, value: match[1] })),
  )
}

describe('card selectors in the end-to-end specs', () => {
  it('reads the specs', () => {
    expect(specs.some(({ file }) => file === 'blind.spec.ts')).toBe(true)
  })

  it('pick a card by an effect only when one kind has it', () => {
    for (const { file, value } of selected('data-effect')) {
      const kinds = CARD_DEFS.filter((def) => def.effect.type === value).map((def) => def.kind)
      expect(kinds, `${file}: data-effect="${value}"`).toHaveLength(1)
    }
  })

  it('pick a card by a kind that exists', () => {
    const kinds = new Set(CARD_DEFS.map((def) => def.kind))
    for (const { file, value } of selected('data-kind')) {
      expect(kinds.has(value), `${file}: data-kind="${value}"`).toBe(true)
    }
  })
})
