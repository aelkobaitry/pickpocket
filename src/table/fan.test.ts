import { CARD_RATIO, fanShape } from './fan'

const corners = [
  [-0.5, -CARD_RATIO],
  [0.5, -CARD_RATIO],
  [-0.5, 0],
  [0.5, 0],
]

test('one card stands straight in the middle, and no cards leave room for one', () => {
  expect(fanShape(1)).toEqual({
    cards: [{ t: 0.5, angle: 0, drop: 0 }],
    pad: 0.5,
    top: CARD_RATIO,
    bottom: 0,
  })
  expect(fanShape(0)).toEqual({ cards: [], pad: 0.5, top: CARD_RATIO, bottom: 0 })
})

test('the arc is the same on both sides, with the end cards lowest', () => {
  for (const count of [2, 3, 7, 12]) {
    const { cards } = fanShape(count)
    expect(cards).toHaveLength(count)
    for (const [i, card] of cards.entries()) {
      const mirror = cards[count - 1 - i]
      expect(card.angle).toBeCloseTo(-mirror.angle, 3)
      expect(card.drop).toBeCloseTo(mirror.drop, 3)
      expect(card.t).toBeCloseTo(1 - mirror.t, 3)
      if (i > 0) expect(card.angle).toBeGreaterThan(cards[i - 1].angle)
    }
    expect(cards[0].drop).toBeGreaterThan(0)
  }
})

test('a few cards spread a little, a big hand no wider than seven', () => {
  expect(fanShape(2).cards.map((c) => c.angle)).toEqual([-3.5, 3.5])
  expect(fanShape(7).cards.at(-1)!.angle).toBe(16)
  expect(fanShape(30).cards.at(-1)!.angle).toBe(16)
  expect(fanShape(30).pad).toBe(fanShape(7).pad)
})

test('every corner of every card stays inside the fan, however much it is squeezed', () => {
  for (const count of [1, 2, 5, 7, 16, 30]) {
    const shape = fanShape(count)
    for (const length of [2 * shape.pad, 2 * shape.pad + 1, 2 * shape.pad + (count - 1) * 0.4]) {
      for (const card of shape.cards) {
        const a = (card.angle * Math.PI) / 180
        const x0 = shape.pad + card.t * (length - 2 * shape.pad)
        for (const [x, y] of corners) {
          const across = x0 + x * Math.cos(a) - y * Math.sin(a)
          const down = x * Math.sin(a) + y * Math.cos(a) + card.drop
          expect(across).toBeGreaterThanOrEqual(-0.001)
          expect(across).toBeLessThanOrEqual(length + 0.001)
          expect(down).toBeGreaterThanOrEqual(-shape.top - 0.001)
          expect(down).toBeLessThanOrEqual(shape.bottom + 0.001)
        }
      }
    }
  }
})
