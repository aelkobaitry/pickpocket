import { describe, expect, it } from 'vitest'
import { MAX_ID_LENGTH, MAX_PICKS, parsePlayerAction } from './action.js'
import { ApiError } from './errors.js'

function refusal(value: unknown): string | undefined {
  try {
    parsePlayerAction(value)
  } catch (error) {
    if (error instanceof ApiError) return `${error.status} ${error.code}`
    throw error
  }
  return undefined
}

describe('parsePlayerAction', () => {
  it('keeps only the fields of each action, dropping seat', () => {
    expect(parsePlayerAction({ type: 'play', cardId: 'c1', seat: 'someone', extra: 1 })).toEqual({
      type: 'play',
      cardId: 'c1',
    })
    expect(parsePlayerAction({ type: 'play', cardId: 'c1', target: 's2' })).toEqual({
      type: 'play',
      cardId: 'c1',
      target: 's2',
    })
    expect(parsePlayerAction({ type: 'alibi', cardId: 'c9', target: 's2', seat: 'x' })).toEqual({
      type: 'alibi',
      cardId: 'c9',
    })
    expect(parsePlayerAction({ type: 'choose', cardIds: ['a', 'b'], seat: 'x' })).toEqual({
      type: 'choose',
      cardIds: ['a', 'b'],
    })
    expect(parsePlayerAction({ type: 'choose', cardIds: [] })).toEqual({
      type: 'choose',
      cardIds: [],
    })
    expect(parsePlayerAction({ type: 'endTurn', seat: 'x', cardId: 'c1' })).toEqual({
      type: 'endTurn',
    })
    expect(parsePlayerAction({ type: 'pickRarity', rarity: 'rare', seat: 'x' })).toEqual({
      type: 'pickRarity',
      rarity: 'rare',
    })
  })

  it('refuses anything else as a bad request', () => {
    const long = 'x'.repeat(MAX_ID_LENGTH + 1)
    const bad = [
      undefined,
      null,
      'play',
      [],
      {},
      { type: 'setAway', away: true },
      { type: 'unknown' },
      { type: 'play' },
      { type: 'play', cardId: '' },
      { type: 'play', cardId: 7 },
      { type: 'play', cardId: long },
      { type: 'play', cardId: 'c1', target: null },
      { type: 'play', cardId: 'c1', target: '' },
      { type: 'alibi', cardId: ['c1'] },
      { type: 'choose', cardIds: 'c1' },
      { type: 'pickRarity' },
      { type: 'pickRarity', rarity: 'epic' },
      { type: 'pickRarity', rarity: ['rare'] },
      { type: 'choose', cardIds: ['c1', 2] },
      { type: 'choose', cardIds: Array.from({ length: MAX_PICKS + 1 }, (_, i) => `c${i}`) },
    ]
    for (const value of bad) expect(refusal(value), JSON.stringify(value)).toBe('400 bad-request')
  })
})
