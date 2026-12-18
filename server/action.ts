import { ApiError } from './errors.js'

export type PlayerAction =
  | { type: 'play'; cardId: string; target?: string }
  | { type: 'alibi'; cardId: string }
  | { type: 'choose'; cardIds: string[] }

export const MAX_ID_LENGTH = 64
export const MAX_PICKS = 16

export function parsePlayerAction(value: unknown): PlayerAction {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw badRequest()
  const raw = value as Record<string, unknown>
  switch (raw.type) {
    case 'play': {
      const cardId = id(raw.cardId)
      if (raw.target === undefined) return { type: 'play', cardId }
      return { type: 'play', cardId, target: id(raw.target) }
    }
    case 'alibi':
      return { type: 'alibi', cardId: id(raw.cardId) }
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
