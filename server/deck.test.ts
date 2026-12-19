import { readdirSync, readFileSync } from 'node:fs'
import { expect, test, vi } from 'vitest'
import { DECK_FILE, deckFrom, tableDeck } from './deck.js'
import { ApiError } from './errors.js'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('the server reads the deck config/deck.json holds', () => {
  expect(DECK_FILE).toEqual(JSON.parse(read('../config/deck.json')))
})

test('the migrations seed deck_cards with the copies config/deck.json holds', () => {
  const seeded: Record<string, number> = {}
  for (const file of readdirSync(new URL('../supabase/migrations', import.meta.url)).sort()) {
    const text = read(`../supabase/migrations/${file}`)
    for (const insert of text.matchAll(/insert into public\.deck_cards[^;]*;/g)) {
      for (const [, id, copies] of insert[0].matchAll(/\('([^']+)',\s*(\d+)\)/g)) {
        seeded[id] = Number(copies)
      }
    }
  }
  expect(seeded).toEqual(JSON.parse(read('../config/deck.json')).cards)
})

test('the table deck leaves out disabled rows and names the row a mistake is in', () => {
  const deck = tableDeck([
    { card_id: 'burgle', copies: 20, enabled: true },
    { card_id: 'burn', copies: 0, enabled: true },
    { card_id: 'rummage', copies: 4, enabled: false },
    { card_id: 'pickpocket', copies: 3, enabled: false },
  ])
  expect(deckFrom(deck)).toEqual({ burgle: 20, burn: 0 })

  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  const bad = tableDeck([{ card_id: 'rummage', copies: 4, enabled: true }])
  expect(() => deckFrom(bad)).toThrow(ApiError)
  try {
    deckFrom(bad)
  } catch (error) {
    expect((error as ApiError).detail).toMatch(/^deck_cards table: "rummage" is not a card id\./)
  }
  quiet.mockRestore()
})
