import { readdirSync, readFileSync } from 'node:fs'
import type { Sql } from 'postgres'
import { expect, test, vi } from 'vitest'
import { DECK_FILE, deckFrom, FILE_DECK, readDeck, tableDeck } from './deck.js'
import { ApiError } from './errors.js'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('the server reads the deck config/deck.json holds', () => {
  expect(DECK_FILE).toEqual(JSON.parse(read('../config/deck.json')))
})

// Later migrations may set enabled too, as in ('id', 2, false).
const SEED_ROW = /\('([^']+)',\s*(\d+)(?:,\s*(\w+))?\)/g

test('a seed row matches with or without its enabled value', () => {
  const rows = [..."('burgle', 4), ('burn', 2, false)".matchAll(SEED_ROW)]
  expect(rows.map(([, id, copies, enabled]) => [id, copies, enabled])).toEqual([
    ['burgle', '4', undefined],
    ['burn', '2', 'false'],
  ])
})

// config/deck.json is the deck the seed deals, so a row seeded switched off is 0 copies there.
test('the migrations seed deck_cards with the deck config/deck.json holds', () => {
  const seeded: Record<string, number> = {}
  for (const file of readdirSync(new URL('../supabase/migrations', import.meta.url)).sort()) {
    const text = read(`../supabase/migrations/${file}`)
    for (const insert of text.matchAll(/insert into public\.deck_cards[^;]*;/g)) {
      for (const [, id, copies, enabled] of insert[0].matchAll(SEED_ROW)) {
        seeded[id] = enabled === 'false' ? 0 : Number(copies)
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

const failing = (error: unknown) => (async () => Promise.reject(error)) as unknown as Sql
const returning = (rows: unknown[]) => (async () => rows) as unknown as Sql

test('a missing or empty table falls back to config/deck.json', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const missing = Object.assign(new Error('relation "deck_cards" does not exist'), {
    code: '42P01',
  })
  expect(await readDeck(failing(missing))).toBe(FILE_DECK)
  expect(await readDeck(returning([]))).toBe(FILE_DECK)
  expect(warn).toHaveBeenCalledTimes(2)
  warn.mockRestore()
})

test('any other read error refuses the start and says why', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const renamed = Object.assign(new Error('column "copies" does not exist'), { code: '42703' })
  const refused = await readDeck(failing(renamed)).catch((error: unknown) => error)
  expect(refused).toBeInstanceOf(ApiError)
  expect(refused).toMatchObject({
    status: 500,
    code: 'bad-deck',
    detail: 'deck_cards table can\'t be read: column "copies" does not exist',
  })
  expect(logged).toHaveBeenCalledWith(
    'deck_cards table can\'t be read: column "copies" does not exist',
  )
  logged.mockRestore()
})
