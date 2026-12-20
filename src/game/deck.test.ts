import deckFile from '../../config/deck.json'
import { CARD_DEFS, RARITIES, cardDef, isCancelCard } from './cards'
import type { DeckList } from './deck'
import { DeckError, MAX_COPIES, checkDeal, dealGame, deckTotal, parseDeck } from './deck'
import { seedFrom } from './rng'

const SEED = seedFrom([1, 2, 3, 4])
// Off until the owner switches them on in deck_cards.
const DEPRECATED = [
  'recycle',
  'rapid-strikes',
  'wildfire',
  'blazing-uppercut',
  'switcheroo',
  'full-combo',
]

test('every card kind is unique and has a name, text and rarity', () => {
  const kinds = CARD_DEFS.map((d) => d.kind)
  expect(new Set(kinds).size).toBe(kinds.length)
  for (const def of CARD_DEFS) {
    expect(def.name.length).toBeGreaterThan(0)
    expect(def.text.length).toBeGreaterThan(0)
    expect(RARITIES).toContain(def.rarity)
  }
  expect(() => cardDef('nope')).toThrow()
  expect(CARD_DEFS.filter((d) => isCancelCard(d.kind))).toHaveLength(1)
  expect(CARD_DEFS.filter((d) => d.effect.type === 'reflect')).toHaveLength(1)
  expect(CARD_DEFS.filter((d) => d.effect.type === 'double')).toHaveLength(1)
})

describe('config/deck.json', () => {
  test.each([2, 3, 4, 5, 6])('deals a %i-player game', (players) => {
    const deck = parseDeck(deckFile)
    expect(() => checkDeal(deck, players)).not.toThrow()
    const [deal] = dealGame(players, deck, SEED)
    expect(deal.hands.every((hand) => hand.length === 7)).toBe(true)
    expect(deal.drawPile).toHaveLength(Math.min(12, deckTotal(deck) - players * 7))
  })

  test('lists the cards with the template counts, the deprecated ones at 0', () => {
    const deck = parseDeck(deckFile)
    expect(deckTotal(deck)).toBe(7 * 4 + 6 * 3 + 5 * 2)
    expect(Object.keys(deck).sort()).toEqual(CARD_DEFS.map((d) => d.kind).sort())
    for (const [kind, copies] of Object.entries(deck)) {
      const template = { common: 4, rare: 3, legendary: 2 }[cardDef(kind).rarity]
      expect(copies).toBe(DEPRECATED.includes(kind) ? 0 : template)
    }
  })
})

describe('parseDeck', () => {
  const refusal = (value: unknown) => {
    try {
      parseDeck(value)
    } catch (error) {
      if (error instanceof DeckError) return error.message
      throw error
    }
    return null
  }

  test('keeps each card and its copies, 0 included', () => {
    expect(parseDeck({ cards: { burgle: 3, burn: 0 } })).toEqual({ burgle: 3, burn: 0 })
  })

  test('refuses a file of the wrong shape', () => {
    for (const bad of [null, 'cards', [], 3]) {
      expect(refusal(bad)).toBe('The deck file must be a JSON object with a "cards" list.')
    }
    for (const bad of [{}, { cards: [] }, { cards: 'burgle' }, { cards: null }]) {
      expect(refusal(bad)).toBe('"cards" must be an object of card ids and copy counts.')
    }
  })

  test('names an unknown card id and lists the known ones', () => {
    const message = refusal({ cards: { burgle: 2, rummage: 3 } })!
    expect(message).toMatch(/^"rummage" is not a card id\. Card ids are: pickpocket, burgle, /)
    for (const def of CARD_DEFS) expect(message).toContain(def.kind)
  })

  test('refuses counts that are not whole numbers from 0 to the most', () => {
    for (const bad of [-1, 1.5, '3', null, true]) {
      expect(refusal({ cards: { burgle: bad } })).toBe(
        '"burgle" needs a whole number of copies, 0 or more.',
      )
    }
    expect(refusal({ cards: { burgle: MAX_COPIES + 1 } })).toBe(
      `"burgle" has ${MAX_COPIES + 1} copies; the most is ${MAX_COPIES}.`,
    )
    expect(refusal({ cards: { burgle: MAX_COPIES } })).toBeNull()
  })

  test('refuses an empty deck', () => {
    expect(refusal({ cards: {} })).toBe('The deck has no cards in it.')
    expect(refusal({ cards: { burgle: 0 } })).toBe('The deck has no cards in it.')
  })
})

describe('dealGame', () => {
  const deck: DeckList = { pickpocket: 10, burgle: 10, burn: 10, 'city-tax': 10, scavenge: 6 }

  test('deals 7 each, then 12 to the pile, and sets the rest aside', () => {
    const [deal] = dealGame(3, deck, SEED)
    expect(deal.hands.map((h) => h.length)).toEqual([7, 7, 7])
    expect(deal.drawPile).toHaveLength(12)
    const ids = [...deal.hands.flat(), ...deal.drawPile].map((c) => c.id)
    expect(new Set(ids).size).toBe(33)
  })

  test('the pile gets what is left of a smaller deck', () => {
    const [deal] = dealGame(6, deck, SEED)
    expect(deal.drawPile).toHaveLength(46 - 42)
  })

  test('refuses a deck too small to deal, and player counts outside 2 to 6', () => {
    expect(() => dealGame(6, { burgle: 20, burn: 20 }, SEED)).toThrow(DeckError)
    expect(() => dealGame(1, deck, SEED)).toThrow(RangeError)
    expect(() => dealGame(7, deck, SEED)).toThrow(RangeError)
  })

  test('different seeds give different deals', () => {
    const [a] = dealGame(3, deck, seedFrom([1, 1, 1, 1]))
    const [b] = dealGame(3, deck, seedFrom([2, 2, 2, 2]))
    expect(a.hands).not.toEqual(b.hands)
  })

  test('is repeatable from the seed', () => {
    expect(dealGame(4, deck, SEED)).toEqual(dealGame(4, deck, SEED))
  })

  test('gives the full-art picture to as many copies as the card says', () => {
    const [deal] = dealGame(3, { 'giant-shield': 4, burgle: 20 }, SEED)
    const dealt = [...deal.hands.flat(), ...deal.drawPile]
    expect(dealt).toHaveLength(24)
    const full = dealt.filter((card) => card.art === 'full')
    expect(full).toHaveLength(cardDef('giant-shield').fullArt!)
    expect(full.every((card) => card.kind === 'giant-shield')).toBe(true)
    expect(dealt.filter((card) => 'art' in card)).toEqual(full)
  })

  test('never gives more full-art copies than the deck holds', () => {
    const [deal] = dealGame(3, { 'giant-shield': 1, burgle: 23 }, SEED)
    const dealt = [...deal.hands.flat(), ...deal.drawPile]
    expect(dealt.filter((card) => card.art === 'full')).toHaveLength(1)
  })
})

test('full art goes on half the copies the owner chose', () => {
  const fullArt = CARD_DEFS.filter((def) => def.fullArt).map((def) => [def.kind, def.fullArt])
  expect(Object.fromEntries(fullArt)).toEqual({
    'giant-shield': 2,
    'adrenaline-rush': 1,
    'dual-wield': 1,
  })
})
