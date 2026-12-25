import { cardAt } from './handHover'
import type { RestingCard } from './handHover'

// Cards 60 by 84, 40 apart, each covered by the next one's left edge.
function row(over: Partial<RestingCard> = {}): RestingCard[] {
  return ['a', 'b', 'c'].map((id, i) => ({
    id,
    x: 100 + i * 40,
    y: 500,
    w: 60,
    h: 84,
    turn: 0,
    shiftX: 0,
    shiftY: 0,
    originX: 30,
    originY: 118,
    ...over,
  }))
}

test('the card resting under a point is the top one there', () => {
  expect(cardAt(row(), 120, 580)).toBe('a')
  expect(cardAt(row(), 150, 580)).toBe('b')
  expect(cardAt(row(), 230, 501)).toBe('c')
})

test('a point off every card finds none', () => {
  expect(cardAt(row(), 98, 540)).toBeNull()
  expect(cardAt(row(), 120, 498)).toBeNull()
  expect(cardAt(row(), 120, 586)).toBeNull()
  expect(cardAt([], 120, 540)).toBeNull()
})

test('a card’s edge still counts when its box was rounded to whole pixels', () => {
  expect(cardAt(row(), 99.4, 540)).toBe('a')
  expect(cardAt(row(), 120, 584.6)).toBe('a')
})

test('a card is found where CSS shifts it', () => {
  const shifted = row({ shiftX: 20, shiftY: -10 })
  expect(cardAt(shifted, 110, 540)).toBeNull()
  expect(cardAt(shifted, 130, 492)).toBe('a')
  expect(cardAt(shifted, 130, 580)).toBeNull()
})

test('a turned card is found where it leans, about its own origin', () => {
  // A quarter turn about its top left corner lays the card out to the left of it.
  const [card] = row({ turn: 90, originX: 0, originY: 0 })
  expect(cardAt([card], 60, 530)).toBe('a')
  expect(cardAt([card], 110, 530)).toBeNull()
})

test('a page that has not laid its cards out finds none', () => {
  expect(cardAt(row({ x: 0, y: 0, w: 0, h: 0 }), 0, 0)).toBeNull()
})
