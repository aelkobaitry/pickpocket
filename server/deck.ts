import deckFile from '../config/deck.json' with { type: 'json' }
import { DeckError, parseDeck } from '../src/game/index.js'
import type { DeckList } from '../src/game/index.js'
import { ApiError } from './errors.js'

// Read at deploy time; checked on every start so a bad edit refuses the game instead of crashing it.
export const DECK_FILE: unknown = deckFile

export function deckFrom(file: unknown): DeckList {
  try {
    return parseDeck(file)
  } catch (error) {
    throw deckError(error)
  }
}

export function deckError(error: unknown): unknown {
  if (!(error instanceof DeckError)) return error
  console.error(`config/deck.json: ${error.message}`)
  return new ApiError(500, 'bad-deck', error.message)
}
