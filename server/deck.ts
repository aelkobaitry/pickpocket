import { createRequire } from 'node:module'
import type { Sql } from 'postgres'
import { DeckError, parseDeck } from '../src/game/index.js'
import type { DeckList } from '../src/game/index.js'
import { ApiError } from './errors.js'

// A plain require, not an import attribute, so Vercel's function build traces and loads the JSON.
export const DECK_FILE: unknown = createRequire(import.meta.url)('../config/deck.json')

// Named in the bad-deck sentence so the owner knows where to fix the pool.
export interface DeckSource {
  name: string
  file: unknown
}

export const FILE_DECK: DeckSource = { name: 'config/deck.json', file: DECK_FILE }

export interface DeckRow {
  card_id: string
  copies: number
  enabled: boolean
}

// Read before the start's transaction, since a failed query would abort it.
export async function readDeck(sql: Sql): Promise<DeckSource> {
  let rows: DeckRow[]
  try {
    rows = await sql<DeckRow[]>`select card_id, copies, enabled from deck_cards`
  } catch (error) {
    // 42P01: the table's migration hasn't reached this database yet.
    if (codeOf(error) === '42P01') {
      console.warn('deck_cards does not exist; using config/deck.json')
      return FILE_DECK
    }
    const detail = `deck_cards table can't be read: ${messageOf(error)}`
    console.error(detail)
    throw new ApiError(500, 'bad-deck', detail)
  }
  if (rows.length > 0) return tableDeck(rows)
  console.warn('deck_cards is empty; using config/deck.json')
  return FILE_DECK
}

export function tableDeck(rows: readonly DeckRow[]): DeckSource {
  const cards: Record<string, unknown> = {}
  for (const row of rows) if (row.enabled) cards[row.card_id] = row.copies
  return { name: 'deck_cards table', file: { cards } }
}

export function deckFrom(source: DeckSource): DeckList {
  try {
    return parseDeck(source.file)
  } catch (error) {
    throw deckError(error, source)
  }
}

export function deckError(error: unknown, source: DeckSource): unknown {
  if (!(error instanceof DeckError)) return error
  const detail = `${source.name}: ${error.message}`
  console.error(detail)
  return new ApiError(500, 'bad-deck', detail)
}

function codeOf(error: unknown): unknown {
  return typeof error === 'object' && error !== null
    ? (error as { code?: unknown }).code
    : undefined
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
