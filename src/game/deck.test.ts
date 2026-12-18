import type { CardDef } from './cards'
import { CARD_DEFS, cardDef, isCancelCard } from './cards'
import { cardCounts, dealGame, deckSize } from './deck'
import { seedFrom } from './rng'

test('every card kind is unique and has text', () => {
  const kinds = CARD_DEFS.map((d) => d.kind)
  expect(new Set(kinds).size).toBe(kinds.length)
  for (const def of CARD_DEFS) {
    expect(def.name.length).toBeGreaterThan(0)
    expect(def.text.length).toBeGreaterThan(0)
  }
  expect(() => cardDef('nope')).toThrow()
  expect(isCancelCard('alibi')).toBe(true)
  expect(isCancelCard('snatch')).toBe(false)
})

test.each([3, 4, 5, 6, 7, 8])('deck for %i players adds up and has few Alibis', (players) => {
  const total = deckSize(players)
  expect(total).toBe(players * 13)
  const counts = cardCounts(total)
  expect([...counts.values()].reduce((a, b) => a + b, 0)).toBe(total)
  const alibis = counts.get('alibi')!
  const others = [...counts.entries()].filter(([k]) => k !== 'alibi').map(([, n]) => n)
  expect(alibis).toBeGreaterThan(0)
  expect(alibis).toBeLessThan(Math.min(...others))
  expect(Math.max(...others) - Math.min(...others)).toBeLessThanOrEqual(1)
})

test('cards with no weight are left out', () => {
  const defs: CardDef[] = [
    { ...CARD_DEFS[0], weight: 1 },
    { ...CARD_DEFS[1], weight: 0 },
  ]
  expect(cardCounts(10, defs)).toEqual(new Map([[CARD_DEFS[0].kind, 10]]))
  expect(() => cardCounts(10, [{ ...CARD_DEFS[0], weight: 0 }])).toThrow()
})

test('a deal gives 7 each and 6 per player in the pile, with unique ids', () => {
  const [deal] = dealGame(5, seedFrom(11))
  expect(deal.hands).toHaveLength(5)
  for (const hand of deal.hands) expect(hand).toHaveLength(7)
  expect(deal.drawPile).toHaveLength(30)
  const ids = [...deal.hands.flat(), ...deal.drawPile].map((c) => c.id)
  expect(new Set(ids).size).toBe(65)
})

test('deals are repeatable from the seed and differ between seeds', () => {
  const [a] = dealGame(4, seedFrom(5))
  const [b] = dealGame(4, seedFrom(5))
  const [c] = dealGame(4, seedFrom(6))
  expect(a).toEqual(b)
  expect(a).not.toEqual(c)
})

test('card ids do not follow card kinds', () => {
  const [deal] = dealGame(8, seedFrom(2))
  const all = [...deal.hands.flat(), ...deal.drawPile].sort(
    (x, y) => Number(x.id.slice(1)) - Number(y.id.slice(1)),
  )
  const firstTen = new Set(all.slice(0, 10).map((c) => c.kind))
  expect(firstTen.size).toBeGreaterThan(1)
})
