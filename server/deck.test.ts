import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { DECK_FILE } from './deck.js'

test('the server reads the deck config/deck.json holds', () => {
  const file: unknown = JSON.parse(
    readFileSync(new URL('../config/deck.json', import.meta.url), 'utf8'),
  )
  expect(DECK_FILE).toEqual(file)
})
