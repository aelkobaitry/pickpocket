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
  expect(CARD_DEFS.filter((d) => isCancelCard(d.kind))).toHaveLength(1)
})

test.each([3, 4, 5, 6, 7, 8])('deck for %i players adds up and has few Alibis', (players) => {
  const total = deckSize(players)
  expect(total).toBe(players * 13)
  const counts = cardCounts(total)
  expect([...counts.values()].reduce((a, b) => a + b, 0)).toBe(total)
  const cancelKind = CARD_DEFS.find((d) => isCancelCard(d.kind))!.kind
  const alibis = counts.get(cancelKind)!
  const others = [...counts.entries()].filter(([k]) => k !== cancelKind).map(([, n]) => n)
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
  const [deal] = dealGame(5, seedFrom([11, 0, 0, 0]))
  expect(deal.hands).toHaveLength(5)
  for (const hand of deal.hands) expect(hand).toHaveLength(7)
  expect(deal.drawPile).toHaveLength(30)
  const ids = [...deal.hands.flat(), ...deal.drawPile].map((c) => c.id)
  expect(new Set(ids).size).toBe(65)
})

test.each([3, 8])('a %i-player deal holds exactly the planned card counts', (players) => {
  const [deal] = dealGame(players, seedFrom([players, 1, 2, 3]))
  const dealt = new Map<string, number>()
  for (const card of [...deal.hands.flat(), ...deal.drawPile]) {
    dealt.set(card.kind, (dealt.get(card.kind) ?? 0) + 1)
  }
  expect(dealt).toEqual(cardCounts(deckSize(players)))
})

test('player counts outside 3 to 8 are refused', () => {
  expect(() => dealGame(2, seedFrom([1, 1, 1, 1]))).toThrow(RangeError)
  expect(() => dealGame(9, seedFrom([1, 1, 1, 1]))).toThrow(RangeError)
})

test('deals are repeatable from the seed and differ between seeds', () => {
  const [a] = dealGame(4, seedFrom([5, 0, 0, 0]))
  const [b] = dealGame(4, seedFrom([5, 0, 0, 0]))
  const [c] = dealGame(4, seedFrom([6, 0, 0, 0]))
  expect(a).toEqual(b)
  expect(a).not.toEqual(c)
})

test('card ids follow neither kind nor deal position', () => {
  const [deal] = dealGame(8, seedFrom([2, 0, 0, 0]))
  const byId = [...deal.hands.flat(), ...deal.drawPile].sort(
    (x, y) => Number(x.id.slice(1)) - Number(y.id.slice(1)),
  )
  expect(new Set(byId.slice(0, 10).map((c) => c.kind)).size).toBeGreaterThan(1)
  const firstHandIds = deal.hands[0].map((c) => Number(c.id.slice(1))).sort((a, b) => a - b)
  expect(firstHandIds).not.toEqual([1, 2, 3, 4, 5, 6, 7])
})
