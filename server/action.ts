import { RARITIES } from '../src/game/index.js'
import type { Rarity } from '../src/game/index.js'
import type { ClientAction } from '../src/live/protocol.js'
import { ApiError } from './errors.js'

export type PlayerAction = ClientAction

export const MAX_ID_LENGTH = 64
export const MAX_PICKS = 16
// Well above the hands one face-down pick can reach (a Corpse Explosion round: every other seat).
export const MAX_PICK_HANDS = 8
// Well above the most cards one hand can hold: every card dealt to a full table.
export const MAX_HAND = 128

export function parsePlayerAction(value: unknown): PlayerAction {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw badRequest()
  const raw = value as Record<string, unknown>
  switch (raw.type) {
    case 'play': {
      return {
        type: 'play',
        cardId: id(raw.cardId),
        ...(raw.target === undefined ? {} : { target: id(raw.target) }),
        ...(raw.secondTarget === undefined ? {} : { secondTarget: id(raw.secondTarget) }),
        ...(raw.with === undefined ? {} : { with: id(raw.with) }),
      }
    }
    case 'endTurn':
      return { type: 'endTurn' }
    case 'alibi':
      return { type: 'alibi', cardId: id(raw.cardId) }
    case 'counter':
      return { type: 'counter', cardId: id(raw.cardId) }
    case 'pickRarity': {
      if (!RARITIES.includes(raw.rarity as Rarity)) throw badRequest()
      return { type: 'pickRarity', rarity: raw.rarity as Rarity }
    }
    case 'choose': {
      if (raw.spots !== undefined) {
        if (raw.cardIds !== undefined) throw badRequest()
        return { type: 'choose', spots: spots(raw.spots) }
      }
      const ids = raw.cardIds
      if (!Array.isArray(ids) || ids.length > MAX_PICKS) throw badRequest()
      return { type: 'choose', cardIds: ids.map(id) }
    }
    case 'arrange': {
      const order = raw.order
      if (!Array.isArray(order) || order.length > MAX_HAND) throw badRequest()
      return { type: 'arrange', order: order.map(id) }
    }
    default:
      throw badRequest()
  }
}

// One list of places per hand picked from; the engine checks them against the hands.
function spots(value: unknown): number[][] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_PICK_HANDS)
    throw badRequest()
  return value.map((row: unknown) => {
    if (!Array.isArray(row) || row.length > MAX_PICKS) throw badRequest()
    return row.map((spot: unknown) => {
      if (!Number.isInteger(spot) || (spot as number) < 0 || (spot as number) >= MAX_HAND) {
        throw badRequest()
      }
      return spot as number
    })
  })
}

function id(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_ID_LENGTH) {
    throw badRequest()
  }
  return value
}

function badRequest(): ApiError {
  return new ApiError(400, 'bad-request')
}
