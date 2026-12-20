import { describe, expect, it } from 'vitest'
import { MAX_HAND, MAX_ID_LENGTH, MAX_PICKS, MAX_PICK_HANDS, parsePlayerAction } from './action.js'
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
    expect(parsePlayerAction({ type: 'play', cardId: 'c1', target: 's2', with: 'c4' })).toEqual({
      type: 'play',
      cardId: 'c1',
      target: 's2',
      with: 'c4',
    })
    expect(
      parsePlayerAction({ type: 'play', cardId: 'c1', target: 's2', secondTarget: 's3' }),
    ).toEqual({ type: 'play', cardId: 'c1', target: 's2', secondTarget: 's3' })
    expect(parsePlayerAction({ type: 'counter', cardId: 'c9', target: 's2', seat: 'x' })).toEqual({
      type: 'counter',
      cardId: 'c9',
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
    expect(parsePlayerAction({ type: 'choose', spots: [[0, 3]], seat: 'x' })).toEqual({
      type: 'choose',
      spots: [[0, 3]],
    })
    expect(parsePlayerAction({ type: 'choose', spots: [[1], [MAX_HAND - 1]] })).toEqual({
      type: 'choose',
      spots: [[1], [MAX_HAND - 1]],
    })
    expect(parsePlayerAction({ type: 'endTurn', seat: 'x', cardId: 'c1' })).toEqual({
      type: 'endTurn',
    })
    expect(parsePlayerAction({ type: 'pickRarity', rarity: 'rare', seat: 'x' })).toEqual({
      type: 'pickRarity',
      rarity: 'rare',
    })
    expect(parsePlayerAction({ type: 'arrange', order: ['c2', 'c1'], seat: 'x' })).toEqual({
      type: 'arrange',
      order: ['c2', 'c1'],
    })
    expect(parsePlayerAction({ type: 'arrange', order: [] })).toEqual({
      type: 'arrange',
      order: [],
    })
    const most = Array.from({ length: MAX_HAND }, (_, i) => `c${i}`)
    expect(parsePlayerAction({ type: 'arrange', order: most })).toEqual({
      type: 'arrange',
      order: most,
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
      { type: 'counter' },
      { type: 'counter', cardId: 3 },
      { type: 'play', cardId: 'c1', with: '' },
      { type: 'play', cardId: 'c1', with: ['c2'] },
      { type: 'play', cardId: 'c1', with: long },
      { type: 'play', cardId: 'c1', target: 's2', secondTarget: '' },
      { type: 'play', cardId: 'c1', target: 's2', secondTarget: ['s3'] },
      { type: 'choose', cardIds: 'c1' },
      { type: 'pickRarity' },
      { type: 'pickRarity', rarity: 'epic' },
      { type: 'pickRarity', rarity: ['rare'] },
      { type: 'choose', cardIds: ['c1', 2] },
      { type: 'choose', cardIds: Array.from({ length: MAX_PICKS + 1 }, (_, i) => `c${i}`) },
      { type: 'choose', spots: [] },
      { type: 'choose', spots: [0, 1] },
      { type: 'choose', spots: [[0]], cardIds: ['c1'] },
      { type: 'choose', spots: [[-1]] },
      { type: 'choose', spots: [[1.5]] },
      { type: 'choose', spots: [['0']] },
      { type: 'choose', spots: [[MAX_HAND]] },
      { type: 'choose', spots: [Array.from({ length: MAX_PICKS + 1 }, (_, i) => i)] },
      { type: 'choose', spots: Array.from({ length: MAX_PICK_HANDS + 1 }, () => [0]) },
      { type: 'choose', spots: 'all' },
      { type: 'arrange' },
      { type: 'arrange', order: 'c1' },
      { type: 'arrange', order: ['c1', 2] },
      { type: 'arrange', order: ['c1', ''] },
      { type: 'arrange', order: [long] },
      { type: 'arrange', order: Array.from({ length: MAX_HAND + 1 }, (_, i) => `c${i}`) },
    ]
    for (const value of bad) expect(refusal(value), JSON.stringify(value)).toBe('400 bad-request')
  })
})
