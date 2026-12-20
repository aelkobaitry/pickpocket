import { insertionIndex, moveCard, reconcileOrder, sameOrder, shiftOf, stepOf } from './handOrder'

const IDS = ['a', 'b', 'c', 'd', 'e']

test('moveCard takes a card out and puts it back at the new index', () => {
  expect(moveCard(IDS, 0, 2)).toEqual(['b', 'c', 'a', 'd', 'e'])
  expect(moveCard(IDS, 4, 0)).toEqual(['e', 'a', 'b', 'c', 'd'])
  expect(moveCard(IDS, 2, 2)).toEqual(IDS)
  expect(moveCard(IDS, 1, 99)).toEqual(['a', 'c', 'd', 'e', 'b'])
  expect(moveCard(IDS, 1, -3)).toEqual(['b', 'a', 'c', 'd', 'e'])
  expect(moveCard(IDS, 7, 0)).toEqual(IDS)
  expect(IDS).toEqual(['a', 'b', 'c', 'd', 'e'])
})

test('insertionIndex counts the other cards whose middle the dragged card has passed', () => {
  const centers = [10, 30, 50, 70, 90]
  expect(insertionIndex(centers, 2, 50)).toBe(2)
  expect(insertionIndex(centers, 2, 0)).toBe(0)
  expect(insertionIndex(centers, 2, 29)).toBe(1)
  expect(insertionIndex(centers, 2, 31)).toBe(2)
  expect(insertionIndex(centers, 2, 71)).toBe(3)
  expect(insertionIndex(centers, 2, 500)).toBe(4)
  expect(insertionIndex(centers, 0, 31)).toBe(1)
  expect(insertionIndex(centers, 4, 69)).toBe(3)
  expect(insertionIndex([10], 0, 99)).toBe(0)
})

test('dropping at the insertion index gives the order the gap showed', () => {
  const centers = [10, 30, 50, 70, 90]
  const to = insertionIndex(centers, 1, 75)
  expect(moveCard(IDS, 1, to)).toEqual(['a', 'c', 'd', 'b', 'e'])
  const shifts = IDS.map((_, i) => shiftOf(i, 1, to))
  expect(shifts).toEqual([0, 0, -1, -1, 0])
})

test('shiftOf moves the cards between the old and new places one step toward the old place', () => {
  expect([0, 1, 2, 3, 4].map((i) => shiftOf(i, 3, 0))).toEqual([1, 1, 1, 0, 0])
  expect([0, 1, 2, 3, 4].map((i) => shiftOf(i, 2, 2))).toEqual([0, 0, 0, 0, 0])
})

test('stepOf is the distance from one card to the next', () => {
  expect(stepOf([10, 30, 50])).toBe(20)
  expect(stepOf([10])).toBe(0)
  expect(stepOf([])).toBe(0)
})

test('reconcileOrder keeps your order, drops cards that left and puts new ones at the end', () => {
  expect(reconcileOrder(['c', 'a', 'b'], ['a', 'b', 'c'])).toEqual(['c', 'a', 'b'])
  expect(reconcileOrder(['c', 'a', 'b'], ['a', 'c'])).toEqual(['c', 'a'])
  expect(reconcileOrder(['c', 'a', 'b'], ['a', 'b', 'c', 'x', 'y'])).toEqual([
    'c',
    'a',
    'b',
    'x',
    'y',
  ])
  expect(reconcileOrder(['c', 'a'], ['p', 'q'])).toEqual(['p', 'q'])
})

test('sameOrder', () => {
  expect(sameOrder(['a', 'b'], ['a', 'b'])).toBe(true)
  expect(sameOrder(['a', 'b'], ['b', 'a'])).toBe(false)
  expect(sameOrder(['a'], ['a', 'b'])).toBe(false)
})
