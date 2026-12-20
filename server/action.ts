import { RARITIES } from '../src/game/index.js'
import type { Rarity } from '../src/game/index.js'
import type { ClientAction } from '../src/live/protocol.js'
import { ApiError } from './errors.js'

export type PlayerAction = ClientAction

export const MAX_ID_LENGTH = 64
export const MAX_PICKS = 16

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
      const ids = raw.cardIds
      if (!Array.isArray(ids) || ids.length > MAX_PICKS) throw badRequest()
      return { type: 'choose', cardIds: ids.map(id) }
    }
    default:
      throw badRequest()
  }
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
